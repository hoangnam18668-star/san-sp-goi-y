/* Dùng trong Chrome (Claude in Chrome → javascript_tool) trên trang https://us.shein.com/pdsearch/<từ khoá>/?sort=8
   Lấy 6 sản phẩm bán chạy nhất trang, lưu vào localStorage.__dropN[<từ khoá>]. Đặt biến Q = từ khoá trước khi chạy.
   Đánh giá sao: mở https://us.shein.com/item-p-<id>.html rồi đọc document.querySelector('.rate-num').innerText và "(\d+\+?) Reviews".
   Ảnh: https://img.ltwebstatic.com/<img>_thumbnail_405x.avif (img dạng v4/p/ccc/... là huy hiệu → lấy meta og:image trên trang sản phẩm). */
const n=s=>{const m=String(s).match(/([\d.]+)(k?)/);return m?(+m[1])*(m[2]?1000:1):0};
const ex=()=>[...document.querySelectorAll('.bs-product-card')].map(c=>{const a=c.querySelector('a[href*="-p-"]');const t=c.innerText;
  const im=[...c.querySelectorAll('img')].map(i=>i.currentSrc||i.src||i.dataset.src||'').find(s=>/ltwebstatic/.test(s)&&!/svgicons|\.svg/.test(s))||'';
  const id=(a?.href.match(/-p-(\d+)/)||[])[1];const name=(a?.getAttribute('aria-label')||'').trim();
  const pr=(c.querySelector('.bs-product-card__final-price')?.innerText.match(/[\d.]+/)||[''])[0];
  return{id,name:name.slice(0,70),price:pr,sold:(t.match(/([\d.]+k?\+?)\s*sold/i)||[])[1]||'',best:(t.match(/#\d+ Bestseller\s*\n?\s*in [^\n]+/)||[''])[0].replace(/\s+/g,' ').replace(/#(\d+) Bestseller in /,'#$1 '),
    rev:(t.match(/\((\d+\+?)\)/)||[])[1]||'',img:im.split('?')[0].replace('https://img.ltwebstatic.com/','').replace('_thumbnail_405x.avif','')}}).filter(x=>x.id);
const seen=new Set();const r=ex().filter(x=>x.sold||x.best).sort((a,b)=>n(b.sold)-n(a.sold)).filter(x=>!seen.has(x.id)&&seen.add(x.id)).slice(0,6);
const D=JSON.parse(localStorage.__dropN||'{}');D[Q]=r;localStorage.__dropN=JSON.stringify(D);r.length
