/* Cloudflare Pages Function: GET /api/cotik  (?acct=drop → tài khoản Cotik Drop, khoá COTIK_DROP_TOKEN)
   Lấy đơn POD từ Cotik (tài khoản POD) để có giá bán (est_amount) từng đơn – chạy trên máy chủ, KHÔNG cần máy giám đốc bật.
   Khoá Cotik KHÔNG nằm trong mã: giám đốc tự đặt ở Cloudflare → Workers & Pages → app → Settings → Variables and Secrets:
     COTIK_TOKEN (loại Secret) = giá trị "token" của Cotik (hạn tới 12/2027).
   Chỉ trả: mã đơn, est_amount, trạng thái, thời điểm tạo, tên shop, tên SP. Không trả thông tin khách. Chỉ tài khoản giám đốc gọi được. */
const SUPA = "https://hcubziuqxgnfgxxixnam.supabase.co";
const SUPA_KEY = "sb_publishable_-96LA7syIP-8numUZEApVA_22Vv81bi"; // khoá công khai (publishable)
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export async function onRequestGet({ request, env }) {
  try {
    const tok = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!tok) return J({ error: "Chưa đăng nhập" }, 401);
    const h = { apikey: SUPA_KEY, authorization: "Bearer " + tok };
    const u = await fetch(SUPA + "/auth/v1/user", { headers: h });
    if (!u.ok) return J({ error: "Phiên đăng nhập hết hạn" }, 401);
    const uid = (await u.json()).id;
    const m = await (await fetch(`${SUPA}/rest/v1/app_members?select=role&user_id=eq.${uid}`, { headers: h })).json();
    if (m?.[0]?.role !== "owner") return J({ error: "Chỉ tài khoản giám đốc" }, 403);
    const drop = new URL(request.url).searchParams.get("acct") === "drop";
    const KEY = drop ? env.COTIK_DROP_TOKEN : env.COTIK_TOKEN;
    if (!KEY) return J({ error: `Chưa cài ${drop ? "COTIK_DROP_TOKEN" : "COTIK_TOKEN"} trên Cloudflare`, code: "noenv" }, 500);

    const H = { "al-token": KEY, accept: "application/json, text/plain, */*", "user-agent": "Mozilla/5.0 NexaCommerce" };
    const rows = []; let total = 0;
    for (let p = 1; p <= 20; p++) {
      const r = await fetch(`https://cotik.app/api/order/list?page=${p}&sizeperpage=300`, { headers: H });
      const j = await r.json().catch(() => null);
      if (!j) return J({ error: "Cotik không trả dữ liệu (có thể chặn máy chủ): HTTP " + r.status, code: "block" }, 502);
      if (j.status !== 200) return J({ error: "Cotik từ chối: " + String(j.message || j.status).slice(0, 120), code: "auth" }, 502);
      const L = j.data?.listorders || []; total = j.data?.totalsize || total;
      for (const o of L) { const sh = Array.isArray(o.shops) ? o.shops[0] : o.shops; rows.push([o.apiOrderId, +o.est_amount || 0, o.status, o.create_time, (sh && (sh.name || sh.shop_name)) || "", String(o.line_items?.[0]?.product_name || "").slice(0, 140)]) }
      if (!L.length || rows.length >= total) break;
    }
    return J({ rows, n: rows.length, total, at: Date.now() });
  } catch (e) { return J({ error: "Lỗi máy chủ: " + e.message }, 500) }
}
