/* Cloudflare Pages Function: POST /api/staff-account (cập nhật 30/11 để nạp lại biến môi trường)
   Giám đốc tạo tài khoản đăng nhập cho nhân viên bằng email + MẬT KHẨU TẠM (hoặc đặt lại mật khẩu tạm).
   Cần khoá bí mật Supabase đặt ở Cloudflare → Pages → nexa-commerce → Settings → Variables and Secrets:
     SUPABASE_SERVICE_KEY (loại Secret) = khoá "secret" (sb_secret_…) hoặc "service_role" trong Supabase → Project Settings → API Keys.
   Khoá này CHỈ nằm trên máy chủ Cloudflare, không bao giờ gửi về trình duyệt.
   Chỉ tài khoản giám đốc (role owner) gọi được. Mật khẩu tạm chỉ trả về 1 lần cho giám đốc, không lưu ở đâu.
   Tài khoản giám đốc tạo ở đây được duyệt sẵn (app_metadata.nexa_staff, role staff); tài khoản tự đăng ký phải chờ giám đốc duyệt.
   Nhân viên đăng nhập lần đầu sẽ được yêu cầu đổi mật khẩu (user_metadata.must_change = true). */
const SUPA = "https://hcubziuqxgnfgxxixnam.supabase.co";
const SUPA_KEY = "sb_publishable_-96LA7syIP-8numUZEApVA_22Vv81bi";
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const tempPass = () => { const a = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"; const b = new Uint8Array(8); crypto.getRandomValues(b); return "Nexa-" + [...b].map(x => a[x % a.length]).join(""); };

export async function onRequestPost({ request, env }) {
  try {
    const tok = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!tok) return J({ error: "Chưa đăng nhập" }, 401);
    const h = { apikey: SUPA_KEY, authorization: "Bearer " + tok };
    const u = await fetch(SUPA + "/auth/v1/user", { headers: h });
    if (!u.ok) return J({ error: "Phiên đăng nhập hết hạn" }, 401);
    const me = await u.json();
    const m = await (await fetch(`${SUPA}/rest/v1/app_members?select=role&user_id=eq.${me.id}`, { headers: h })).json();
    if (m?.[0]?.role !== "owner") return J({ error: "Chỉ tài khoản giám đốc" }, 403);
    const SK = env.SUPABASE_SERVICE_KEY;
    if (!SK) return J({ error: "Chưa cài SUPABASE_SERVICE_KEY trên Cloudflare", code: "noenv" }, 500);
    const A = { apikey: SK, "content-type": "application/json", ...(SK.startsWith("eyJ") ? { authorization: "Bearer " + SK } : {}) };

    const body = await request.json().catch(() => ({}));
    const email = String(body.email || "").trim().toLowerCase(), action = body.action === "reset" ? "reset" : "create";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return J({ error: "Email không hợp lệ" }, 400);
    if (email === String(me.email || "").toLowerCase()) return J({ error: "Đây là email của giám đốc" }, 400);

    /* Tìm tài khoản đã có theo email */
    let found = null;
    for (let page = 1; page <= 5 && !found; page++) {
      const r = await fetch(`${SUPA}/auth/v1/admin/users?page=${page}&per_page=200`, { headers: A });
      if (!r.ok) return J({ error: "Supabase từ chối khoá bí mật (" + r.status + ")", code: "key" }, 502);
      const j = await r.json(); const L = j.users || j || [];
      found = L.find(x => String(x.email || "").toLowerCase() === email) || null;
      if (L.length < 200) break;
    }
    const password = tempPass();
    if (found) {
      if (action !== "reset" && found.last_sign_in_at) return J({ error: "Email này đã có tài khoản và đã đăng nhập. Dùng “Đặt lại mật khẩu” nếu nhân viên quên.", code: "exists", uid: found.id }, 409);
      const r = await fetch(`${SUPA}/auth/v1/admin/users/${found.id}`, { method: "PUT", headers: A, body: JSON.stringify({ password, email_confirm: true, app_metadata: { ...(found.app_metadata || {}), nexa_staff: true }, user_metadata: { ...(found.user_metadata || {}), must_change: true } }) });
      if (!r.ok) return J({ error: "Không đặt lại được mật khẩu (" + r.status + ")" }, 502);
      await fetch(`${SUPA}/rest/v1/app_members?user_id=eq.${found.id}&role=neq.owner`, { method: "PATCH", headers: { ...A, authorization: "Bearer " + SK, prefer: "return=minimal" }, body: JSON.stringify({ role: "staff" }) }).catch(() => {});
      return J({ ok: true, uid: found.id, email, password, reset: true });
    }
    if (action === "reset") return J({ error: "Email này chưa có tài khoản – bấm “Tạo tài khoản”." }, 404);
    const r = await fetch(`${SUPA}/auth/v1/admin/users`, { method: "POST", headers: A, body: JSON.stringify({ email, password, email_confirm: true, app_metadata: { nexa_staff: true }, user_metadata: { must_change: true } }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.id) return J({ error: "Không tạo được tài khoản: " + (j.msg || j.message || j.error_description || r.status) }, 502);
    await fetch(`${SUPA}/rest/v1/app_members?user_id=eq.${j.id}&role=neq.owner`, { method: "PATCH", headers: { ...A, authorization: "Bearer " + SK, prefer: "return=minimal" }, body: JSON.stringify({ role: "staff" }) }).catch(() => {});
    return J({ ok: true, uid: j.id, email, password });
  } catch (e) { return J({ error: "Lỗi máy chủ: " + (e.message || e) }, 500); }
}
