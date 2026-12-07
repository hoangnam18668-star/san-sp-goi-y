/* Nexa – đọc nhanh Etsy cho tab "Săn sản phẩm" (chạy trong Chrome, đang mở 1 trang etsy.com).
   Dùng: đặt window.__Q = ["soda can tumbler 40oz", ...] (lấy từ kiểu × ngách của mẫu win: winGroups() trên web) rồi chạy file này (không await) → kết quả ở window.__ET, tiến độ window.__ETP.
   Mỗi từ khoá: đọc trang tìm kiếm, lấy 12 mẫu đầu, mở từng trang sản phẩm (4 luồng) để lấy: số giỏ hàng, số đánh giá, sao,
   "bán trong 24 giờ", Bestseller, ảnh, giá. Bỏ mẫu có tên hãng/nhân vật. Không đăng nhập, không lưu thông tin người mua. */
(() => {
  const BLOCK = /disney|marvel|pixar|star wars|harry potter|hogwarts|pokemon|nintendo|zelda|mario|sanrio|hello kitty|stanley|yeti|owala|crocs|nike|adidas|coca|coke|pepsi|dr ?pepper|monster energy|alani|celsius|red bull|busch|coors|bud ?light|jeep|nfl|nba|mlb|ncaa|grinch|coraline|jack skellington|nightmare before|oogie|ghostface|scream|michael myers|freddy|chucky|godzilla|gta|grand theft|taylor swift|swiftie|barbie|bluey|stitch|snoopy|peanuts|friends tv|yellowstone|budweiser|starbucks|dunkin|hallmark|thundercats|he-man|care bears|strawberry shortcake|rainbow brite|seinfeld|elf movie|griswold|jason|lucia|vice city|miser brothers|heat miser|snow miser|wednesday addams|beetlejuice|labubu|squid game|stranger things|minecraft|fortnite|roblox|sonic|garfield|scooby|looney|kuromi|joker|batman|spider-?man|deadpool|grogu|yoda|mandalorian|shrek|minion|ninja turtle|spongebob|rick and morty|simpsons|south park|cocomelon|paw patrol|peppa|frozen|mickey|minnie|toy story|lion king|winnie|pooh/i;
  const VND = 26300, sleep = ms => new Promise(r => setTimeout(r, ms));
  const P = window.__ETP = { done: false, q: 0, items: 0, err: "" }, OUT = window.__ET = [], SEEN = new Set(), SHOP = {};  // lọc trùng giữa các từ khoá; mỗi shop tối đa 2 mẫu
  const num = s => { s = String(s || "").replace(/,/g, ""); const m = s.match(/([\d.]+)\s*(k)?/i); return m ? Math.round(parseFloat(m[1]) * (m[2] ? 1000 : 1)) : 0 };
  async function listing(c) {
    try {
      const h = await fetch(c.link).then(r => r.text()), d = new DOMParser().parseFromString(h, "text/html");
      const t = d.body.innerText.replace(/\s+/g, " ");
      let rating = 0, reviews = 0;
      for (const s of d.querySelectorAll('script[type="application/ld+json"]')) { try { const j = JSON.parse(s.textContent); const a = (Array.isArray(j) ? j : [j]).find(x => x && x.aggregateRating); if (a) { rating = +a.aggregateRating.ratingValue || 0; reviews = +a.aggregateRating.reviewCount || 0 } } catch (e) { } }
      c.carts = num((t.match(/In (\d[\d,]*\+?) carts?/i) || [])[1]);
      c.bought24 = num((t.match(/(\d[\d,]*\+?) (?:people )?bought (?:this )?in the (?:past|last) 24 hours/i) || [])[1]);
      c.best = /Bestseller|Popular now/i.test(t); c.rating = rating; c.reviews = reviews;
      c.shopSales = num((t.match(/([\d.,]+k?) sales/i) || [])[1]);
      const og = d.querySelector('meta[property="og:image"]'); if (og) c.img = og.content;
    } catch (e) { c.err = String(e).slice(0, 60) }
    return c
  }
  (async () => {
    try {
      for (const q of window.__Q || []) {
        const h = await fetch("/search?q=" + encodeURIComponent(q) + "&ship_to=US").then(r => r.text());
        const d = new DOMParser().parseFromString(h, "text/html"), seen = new Set(), C = [];
        for (const e of d.querySelectorAll("[data-listing-id]")) {
          const id = e.getAttribute("data-listing-id"), a = e.querySelector('a[href*="/listing/"]'); if (!a || seen.has(id) || SEEN.has(id)) continue; seen.add(id);
          const name = (e.querySelector("h3,h2")?.textContent || a.title || "").replace(/\s+/g, " ").trim(); if (!name || BLOCK.test(name)) continue; const sh = (e.textContent.match(/From shop (\S+)/) || [])[1] || id; if ((SHOP[sh] || 0) >= 2) continue;
          const tx = e.textContent.replace(/\s+/g, " "), pv = tx.match(/([\d,]{5,})\s*₫/), pu = tx.match(/\$\s?([\d.,]+)/);
          C.push({ q, id, name: name.slice(0, 140), link: "https://www.etsy.com/listing/" + id, img: (e.querySelector("img")?.src || ""), price: pu ? +pu[1].replace(/,/g, "") : pv ? Math.round(num(pv[1]) / VND * 100) / 100 : 0, shop: (tx.match(/From shop (\S+)/) || [])[1] || "" });
          if (C.length >= 12) break
        }
        const qq = [...C]; await Promise.all([1, 2, 3, 4].map(async () => { while (qq.length) { await listing(qq.shift()); await sleep(400) } }));
        C.forEach(c => { SEEN.add(c.id); SHOP[c.shop || c.id] = (SHOP[c.shop || c.id] || 0) + 1; c.sig = (c.bought24 * 20) + (c.carts * 3) + Math.min(c.reviews, 3000) / 10 + (c.best ? 30 : 0); OUT.push(c) });
        P.q++; P.items = OUT.length; await sleep(1500)
      }
    } catch (e) { P.err = String(e).slice(0, 120) }
    P.done = true
  })();
  return "started " + (window.__Q || []).length + " queries"
})();
