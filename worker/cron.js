/* Worker "app" – phục vụ web tĩnh (thư mục web/) + VIỆC TỰ CHẠY THEO GIỜ trên máy chủ Cloudflare (không cần máy tính hay điện thoại bật).
   Lịch (crons trong wrangler.jsonc, giờ UTC): 00:40, 12:40 UTC = 07:40 sáng và 19:40 tối giờ VN (2 lần/ngày).
   Việc: lấy đơn Cotik POD (giá bán từng đơn) → settings/podRev; lấy đơn Cotik DROP (chỉ lần 07:40 sáng, 1 lần/ngày) → settings/dropRev (đối chiếu bảng nhân viên). Đơn của shop die không còn trên Cotik GIỮ số liệu ngày cuối.
   Khoá đặt ở Cloudflare → Workers & Pages → app → Settings → Variables and Secrets (loại Secret, giám đốc tự dán):
     COTIK_TOKEN, COTIK_DROP_TOKEN, SUPABASE_SERVICE_KEY. Khoá không nằm trong mã và không gửi về trình duyệt. */
const SUPA = "https://hcubziuqxgnfgxxixnam.supabase.co";
const ST = { COMPLETED: "C", DELIVERED: "D", IN_TRANSIT: "T", AWAITING_SHIPMENT: "S", AWAITING_COLLECTION: "L", CANCELLED: "X", CANCEL: "X", UNPAID: "U", ON_HOLD: "H" };

async function getDoc(env, path) {
  const SK = env.SUPABASE_SERVICE_KEY, A = { apikey: SK, ...(SK.startsWith("eyJ") ? { authorization: "Bearer " + SK } : {}) };
  const r = await fetch(`${SUPA}/rest/v1/app_docs?select=data&path=eq.${encodeURIComponent(path)}`, { headers: A });
  if (!r.ok) throw new Error("Supabase đọc lỗi " + r.status);
  return (await r.json())?.[0]?.data || null;
}
async function setDoc(env, path, data) {
  const SK = env.SUPABASE_SERVICE_KEY, A = { apikey: SK, "content-type": "application/json", prefer: "resolution=merge-duplicates,return=minimal", ...(SK.startsWith("eyJ") ? { authorization: "Bearer " + SK } : {}) };
  const r = await fetch(`${SUPA}/rest/v1/app_docs?on_conflict=path`, { method: "POST", headers: A, body: JSON.stringify({ path, data, updated_at: new Date().toISOString() }) });
  if (!r.ok) throw new Error("Supabase ghi lỗi " + r.status + " " + (await r.text()).slice(0, 120));
}

async function cotikRows(token) {
  const H = { "al-token": token, accept: "application/json, text/plain, */*", "user-agent": "Mozilla/5.0 NexaCommerce" };
  const rows = []; let total = 0;
  for (let p = 1; p <= 20; p++) {
    const j = await (await fetch(`https://cotik.app/api/order/list?page=${p}&sizeperpage=300`, { headers: H })).json().catch(() => null);
    if (!j || j.status !== 200) throw new Error("Cotik từ chối: " + (j?.message || "không có dữ liệu"));
    const L = j.data?.listorders || []; total = j.data?.totalsize || total;
    for (const o of L) { const sh = Array.isArray(o.shops) ? o.shops[0] : o.shops; rows.push([o.apiOrderId, +o.est_amount || 0, o.status, o.create_time, (sh && (sh.name || sh.shop_name)) || "", String(o.line_items?.[0]?.product_name || "").slice(0, 140)]) }
    if (!L.length || rows.length >= total) break;
  }
  return rows;
}

/* Cotik DROP → settings/dropRev {shops,prods,o:{mãĐơn:"est|trạngThái|yymmdd|shop|sp"}} – web dùng để đối chiếu với bảng nhân viên */
async function syncCotikDrop(env) {
  if (!env.COTIK_DROP_TOKEN || !env.SUPABASE_SERVICE_KEY) return { skip: "thiếu khoá" };
  const rows = await cotikRows(env.COTIK_DROP_TOKEN);
  const R = (await getDoc(env, "settings/dropRev")) || { shops: [], prods: [], o: {} };
  const shops = [...(R.shops || [])], prods = [...(R.prods || [])], o = { ...(R.o || {}) };
  const si = n => { let i = shops.indexOf(n); if (i < 0) { shops.push(n); i = shops.length - 1 } return i }, pi = n => { let i = prods.indexOf(n); if (i < 0) { prods.push(n); i = prods.length - 1 } return i };
  for (const x of rows) { if (!x[0]) continue; const d = new Date(x[3] * 1000 + 7 * 3600e3).toISOString().slice(2, 10).replace(/-/g, ""); o[x[0]] = `${x[1]}|${ST[x[2]] || x[2]}|${d}|${si(x[4])}|${pi(x[5])}` }
  await setDoc(env, "settings/dropRev", { shops, prods, o, at: Date.now(), src: `Cotik Drop tự chạy trên máy chủ (${new Set(rows.map(x => x[4])).size} shop đang có) – shop die giữ số liệu ngày cuối` });
  return { n: rows.length, total: Object.keys(o).length };
}

async function syncCotik(env) {
  if (!env.COTIK_TOKEN || !env.SUPABASE_SERVICE_KEY) return { skip: "thiếu khoá" };
  const rows = await cotikRows(env.COTIK_TOKEN);
  const R = (await getDoc(env, "settings/podRev")) || { shops: [], prods: [], o: {} };
  const map = { ...(R.shopMap || {}) }, M = {};
  for (const x of rows) { const old = R.o?.[x[0]]; if (!old || map[x[4]]) continue; const on = R.shops[+old.split("|")[4]]; (M[x[4]] = M[x[4]] || {})[on] = ((M[x[4]] || {})[on] || 0) + 1 }
  Object.entries(M).forEach(([k, v]) => map[k] = Object.entries(v).sort((a, b) => b[1] - a[1])[0][0]);
  const shops = [...(R.shops || [])], prods = [...(R.prods || [])], o = { ...(R.o || {}) };
  const si = n => { let i = shops.indexOf(n); if (i < 0) { shops.push(n); i = shops.length - 1 } return i }, pi = n => { let i = prods.indexOf(n); if (i < 0) { prods.push(n); i = prods.length - 1 } return i };
  for (const x of rows) { if (!x[0]) continue; const d = new Date(x[3] * 1000 + 7 * 3600e3).toISOString().slice(2, 10).replace(/-/g, ""); o[x[0]] = `${x[1]}|${x[1]}|${ST[x[2]] || x[2]}|${d}|${si(map[x[4]] || x[4])}|${pi(x[5])}` }
  await setDoc(env, "settings/podRev", { ...R, shops, prods, o, shopMap: map, at: Date.now(), src: `Cotik POD tự chạy trên máy chủ (${new Set(rows.map(x => x[4])).size} shop đang có) – shop die giữ số liệu ngày cuối` });
  return { n: rows.length, total: Object.keys(o).length };
}


/* Chạy tay từ web (chỉ tài khoản giám đốc đã đăng nhập): POST /api/run-sync → chạy lấy Cotik POD + Drop ngay, trả kết quả/lỗi (không trả khoá). */
const ORIGIN = "https://nexa-commerce.pages.dev", PUB = "sb_publishable_-96LA7syIP-8numUZEApVA_22Vv81bi";
async function runSync(request, env) {
  const cors = { "access-control-allow-origin": ORIGIN, "access-control-allow-headers": "authorization", "access-control-allow-methods": "POST, OPTIONS", "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const J = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: cors });
  if (request.method !== "POST") return J({ error: "Dùng POST" }, 405);
  const tok = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok) return J({ error: "Chưa đăng nhập" }, 401);
  const h = { apikey: PUB, authorization: "Bearer " + tok };
  const u = await fetch(SUPA + "/auth/v1/user", { headers: h });
  if (!u.ok) return J({ error: "Phiên đăng nhập hết hạn" }, 401);
  const uid = (await u.json()).id;
  const m = await (await fetch(`${SUPA}/rest/v1/app_members?select=role&user_id=eq.${uid}`, { headers: h })).json();
  if (m?.[0]?.role !== "owner") return J({ error: "Chỉ tài khoản giám đốc" }, 403);
  const log = { at: Date.now(), cron: "chạy tay", keys: { COTIK_TOKEN: !!env.COTIK_TOKEN, COTIK_DROP_TOKEN: !!env.COTIK_DROP_TOKEN, SUPABASE_SERVICE_KEY: !!env.SUPABASE_SERVICE_KEY } };
  try { log.cotik = await syncCotik(env) } catch (e) { log.cotikErr = String(e.message || e).slice(0, 200) }
  try { log.cotikDrop = await syncCotikDrop(env) } catch (e) { log.cotikDropErr = String(e.message || e).slice(0, 200) }
  try { if (env.SUPABASE_SERVICE_KEY) await setDoc(env, "settings/serverJobs", log) } catch (e) { log.logErr = String(e.message || e).slice(0, 200) }
  return J(log);
}

/* Lưu ảnh lâu dài (giám đốc 28/12: ảnh EchoTik hết hạn sau ~1 ngày → nhân viên không thấy ảnh).
   POST /api/cache-img {items:[{id,url}]} (chỉ giám đốc) → máy chủ tải ảnh khi link còn hạn, cất vào Supabase Storage (thư mục công khai "img"), trả {map:{id:linkLâuDài}}. */
async function ownerOk(request) {
  const tok = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok) return false;
  const h = { apikey: PUB, authorization: "Bearer " + tok };
  const u = await fetch(SUPA + "/auth/v1/user", { headers: h }); if (!u.ok) return false;
  const uid = (await u.json()).id;
  const m = await (await fetch(`${SUPA}/rest/v1/app_members?select=role&user_id=eq.${uid}`, { headers: h })).json();
  return m?.[0]?.role === "owner";
}
async function cacheImg(request, env) {
  const cors = { "access-control-allow-origin": ORIGIN, "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "POST, OPTIONS", "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const J = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: cors });
  if (request.method !== "POST") return J({ error: "Dùng POST" }, 405);
  if (!(await ownerOk(request))) return J({ error: "Chỉ tài khoản giám đốc" }, 403);
  const SK = env.SUPABASE_SERVICE_KEY; if (!SK) return J({ error: "thiếu khoá" }, 500);
  const A = { apikey: SK, ...(SK.startsWith("eyJ") ? { authorization: "Bearer " + SK } : {}) };
  /* tạo thư mục ảnh công khai nếu chưa có (chỉ chứa ảnh sản phẩm công khai) */
  await fetch(`${SUPA}/storage/v1/bucket`, { method: "POST", headers: { ...A, "content-type": "application/json" }, body: JSON.stringify({ id: "img", name: "img", public: true }) }).catch(() => {});
  const body = await request.json().catch(() => ({}));
  /* gói miễn phí: tối đa 50 lệnh phụ mỗi lần gọi (mỗi ảnh 2 lệnh) */
  const items = (body.items || []).slice(0, 20), map = {}, err = {};
  await Promise.all(items.map(async it => {
    try {
      const id = String(it.id || "").replace(/[^\w.-]/g, "").slice(0, 80); if (!id || !/^https:\/\//.test(it.url || "")) return;
      const r = await fetch(it.url, { headers: { referer: "https://echotik.live/", "user-agent": "Mozilla/5.0" } });
      if (!r.ok) { err[id] = "tải " + r.status; return }
      const buf = await r.arrayBuffer(); if (buf.byteLength > 3e6) { err[id] = "ảnh quá lớn"; return }
      /* nhận dạng ảnh theo byte đầu (CDN hay trả content-type sai, vd octet-stream cho webp) */
      const b = new Uint8Array(buf.slice(0, 12)), hx = [...b].map(x => x.toString(16).padStart(2, "0")).join("");
      const ct = hx.startsWith("ffd8ff") ? "image/jpeg" : hx.startsWith("89504e47") ? "image/png" : (hx.startsWith("52494646") && hx.slice(16, 24) === "57454250") ? "image/webp" : hx.startsWith("47494638") ? "image/gif" : "";
      if (!ct) { err[id] = "không phải ảnh (" + (r.headers.get("content-type") || "?") + ")"; return }
      const path = `et/${id}.${ct.includes("png") ? "png" : ct.includes("jpeg") ? "jpg" : "webp"}`;
      const u = await fetch(`${SUPA}/storage/v1/object/img/${path}`, { method: "POST", headers: { ...A, "content-type": ct, "x-upsert": "true", "cache-control": "max-age=2592000" }, body: buf });
      if (!u.ok) { err[id] = "lưu " + u.status + " " + (await u.text()).slice(0, 80); return }
      map[it.id] = `${SUPA}/storage/v1/object/public/img/${path}`;
    } catch (e) { err[it.id] = String(e.message || e).slice(0, 80) }
  }));
  return J({ map, err, n: Object.keys(map).length });
}

/* Thử API EchoTik chính thức (giám đốc 29/12, gói dùng thử 50 lượt). Chỉ giám đốc. Tối đa 3 lượt gọi/lần.
   Khoá: ECHOTIK_API_USER, ECHOTIK_API_PASS (Basic Auth) – không trả khoá ra ngoài. */
async function echotikTest(request, env) {
  const cors = { "access-control-allow-origin": ORIGIN, "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "POST, OPTIONS", "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  if (request.method === "OPTIONS") return new Response(null, { headers: cors });
  const J = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: cors });
  if (!(await ownerOk(request))) return J({ error: "Chỉ tài khoản giám đốc" }, 403);
  if (!env.ECHOTIK_API_USER || !env.ECHOTIK_API_PASS) return J({ error: "thiếu khoá ECHOTIK_API_USER / ECHOTIK_API_PASS" }, 500);
  const body = await request.json().catch(() => ({}));
  const paths = (body.paths || ["product/list?region=US&page_num=1&page_size=10"]).slice(0, 3);
  const H = { authorization: "Basic " + btoa(env.ECHOTIK_API_USER + ":" + env.ECHOTIK_API_PASS), accept: "application/json" };
  const out = [];
  for (const p of paths) {
    try {
      const r = await fetch("https://open.echotik.live/api/v2/" + String(p).replace(/^\/+/, ""), { headers: H });
      const t = await r.text(); let j = null; try { j = JSON.parse(t) } catch (e) {}
      const d = j?.data; const L = Array.isArray(d) ? d : (d?.list || d?.items || d?.data || []);
      const x = Array.isArray(L) ? L[0] : d;
      out.push({ path: p, status: r.status, code: j?.code, msg: String(j?.message || j?.msg || "").slice(0, 120), n: Array.isArray(L) ? L.length : null,
        keys: x && typeof x === "object" ? Object.keys(x).slice(0, 80) : null,
        sample: x && typeof x === "object" ? Object.fromEntries(Object.entries(x).filter(([k]) => /name|title|price|sale|cnt|cover|img|image|id$/i.test(k)).slice(0, 25).map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 160) : v])) : (j ? null : t.slice(0, 200)) });
    } catch (e) { out.push({ path: p, error: String(e.message || e).slice(0, 160) }) }
  }
  return J({ out });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/run-sync") return runSync(request, env);
    if (url.pathname === "/api/cache-img") return cacheImg(request, env);
    if (url.pathname === "/api/echotik-test") return echotikTest(request, env);
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Not found", { status: 404 })
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      const log = { at: Date.now(), cron: event.cron };
      try { log.cotik = await syncCotik(env) } catch (e) { log.cotikErr = String(e.message || e).slice(0, 200) }
      if (event.cron === "40 0 * * *") { try { log.cotikDrop = await syncCotikDrop(env) } catch (e) { log.cotikDropErr = String(e.message || e).slice(0, 200) } } // Drop: 1 lần/ngày lúc 07:40 VN
      try { if (env.SUPABASE_SERVICE_KEY) await setDoc(env, "settings/serverJobs", log) } catch (e) {}
    })());
  }
};
