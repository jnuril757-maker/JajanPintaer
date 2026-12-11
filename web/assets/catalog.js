import {app,esc,brand,empty,money,productName,toast,dialog,bindButtons,button,icon,skelCards} from './ui.js';
import {loadPhotos} from './media.js';
import {portrait,avatars,siteRoot} from './portal.js';

const head=()=>`<header class="public-head"><div>${brand()}<a class="head-link" href="${siteRoot}toko">Jelajahi toko</a></div></header>`;

export async function catalog(api,slug){
  const preview=new URLSearchParams(location.search).get('preview')==='1';
  const fetchStore=()=>api.rpc('storefront',{p_slug:slug,p_preview:preview});
  // Kerangka katalog tampil sebelum data toko tiba.
  app.innerHTML=`${head()}<main class="wrap flow"><section class="shop-hero" role="status"><span class="visually-hidden">Memuat katalog…</span><span class="portrait skel"></span><div class="skel-stack" style="flex:1"><i class="skel skel-line" style="width:30%"></i><i class="skel skel-line" style="width:60%;height:1.6rem"></i><i class="skel skel-line" style="width:45%"></i></div></section>${skelCards(4)}</main>`;
  let store=await fetchStore();
  if(!store){
    app.innerHTML=`<main class="welcome">${brand()}<section class="panel flow"><h1>Katalog belum tersedia</h1><p>Periksa tautan atau hubungi pemilik toko.</p><a class="button" href="${siteRoot}">Ke beranda</a></section></main>`;
    return;
  }
  document.title=store.name+' · JajanPintar';
  const key='jp-cart:'+store.id;
  let counts={};
  try{counts=JSON.parse(localStorage.getItem(key))||{};}catch{}
  function normalize(){
    const next={};
    for(const p of store.products){
      const n=Number(counts[p.id]);
      if(Number.isSafeInteger(n)&&n>0&&p.balance>0)next[p.id]=Math.min(n,p.balance);
    }
    counts=next;
  }
  function save(){try{localStorage.setItem(key,JSON.stringify(counts));}catch{}}
  function selection(){return store.products.filter(p=>counts[p.id]>0);}
  function total(){return selection().reduce((sum,p)=>sum+p.price*counts[p.id],0);}
  function change(id,delta){
    const p=store.products.find(p=>p.id===id);
    if(!p)return;
    counts[id]=Math.min(p.balance,Math.max(0,(counts[id]||0)+delta));save();
  }
  const addLabel=p=>counts[p.id]?'Tambah lagi ('+counts[p.id]+')':'+ Tambah';
  const addButton=p=>button(addLabel(p),`data-add="${p.id}" ${p.balance>(counts[p.id]||0)?'':'disabled'}`,'');
  const cardOf=p=>`<article class="product-card catalog-card${p.balance?'':' sold-out'}" data-card="${p.id}">
    <div class="product-media"><b aria-hidden="true">${esc(Array.from(p.name.trim())[0]||'J')}</b>${p.photo_path?`<img hidden loading="lazy" class="tile-image" alt="Foto ${esc(productName(p))}" data-photo="${esc(p.photo_path)}">`:''}</div>
    <div class="product-body"><span class="pill ${p.balance?'ok':'warn'}">${p.balance?'Tersedia':'Habis'}</span>
    <h2>${esc(productName(p))}</h2><p class="price-tag"><b>${money(p.price)}</b> <span>/ ${esc(p.unit)}</span></p>
    <div class="card-action" data-action>${preview?'':addButton(p)}</div></div></article>`;
  const cartBar=()=>{
    const qty=selection().reduce((sum,p)=>sum+counts[p.id],0);
    return qty&&!preview?`<button class="button cart-open" data-cart>${icon('receipt')}<span>Lihat keranjang · ${qty} item · ${money(total())}</span></button>`:'';
  };
  function paintBar(){
    const bar=app.querySelector('#cart-bar');
    if(!bar)return;
    bar.innerHTML=cartBar();
    bar.hidden=!bar.innerHTML;
    bindButtons(bar,'data-cart',openCart);
  }
  function paintCard(id){
    const p=store.products.find(x=>x.id===id),card=app.querySelector(`[data-card="${id}"] [data-action]`);
    if(!p||!card||preview)return;
    card.innerHTML=addButton(p);
  }
  function draw(){
    app.innerHTML=`${head()}
      <main class="wrap flow"><header class="shop-hero">${portrait(store.avatar,store.name)}<div><small>${preview?'Pratinjau katalog':'Katalog toko'}</small><h1>${esc(store.name)}</h1><p>${esc(store.description||'')}</p><small>${[store.area,store.address,store.hours,store.ordering].filter(Boolean).map(esc).join(' · ')}</small></div></header>
      <div class="cards catalog-grid">${store.products.map(cardOf).join('')||empty('Belum ada produk yang ditampilkan.')}</div></main>
      <footer class="cart-bar" id="cart-bar" hidden></footer>`;
    // Satu pendengar untuk semua tombol "Tambah": kartu bisa diperbarui tanpa menggambar ulang halaman.
    app.querySelector('.catalog-grid').addEventListener('click',event=>{
      const b=event.target.closest('[data-add]');
      if(!b||b.disabled)return;
      change(b.dataset.add,1);paintCard(b.dataset.add);paintBar();
    });
    paintBar();
    loadPhotos(api,app.querySelectorAll('[data-photo]'),img=>img.dataset.photo);
    void avatars(api);
  }
  function openCart(){
    const d=dialog('Keranjang · '+store.name,'<div data-content></div>');
    const content=d.querySelector('[data-content]');
    function refresh(){
      content.innerHTML=`<ul class="list cart-list">${selection().map(p=>`<li><span>${esc(productName(p))}<br><small>${money(p.price)} / ${esc(p.unit)}</small></span><div class="stepper">${button('−',`data-less="${p.id}" aria-label="Kurangi ${esc(p.name)}"`,'ghost small')}<span class="qty">${counts[p.id]} ${esc(p.unit)}</span>${button('+',`data-more="${p.id}" aria-label="Tambah ${esc(p.name)}" ${counts[p.id]>=p.balance?'disabled':''}`,'ghost small')}</div></li>`).join('')}</ul><p class="sale-total">Total <b>${money(total())}</b></p><div class="actions dialog-actions">${button('Pesan via WhatsApp','data-order data-busy="Memeriksa stok…"','whatsapp')}${button('Kembali','data-back','ghost')}</div><p class="hint" role="status" data-state></p>`;
      for(const [attr,delta] of [['data-less',-1],['data-more',1]])bindButtons(content,attr,id=>{change(id,delta);paintCard(id);paintBar();if(selection().length)refresh();else d.close();});
      bindButtons(content,'data-back',()=>d.close());
      bindButtons(content,'data-order',async()=>{
        const state=content.querySelector('[data-state]');
        state.textContent='Memeriksa stok…';
        try{
          const fresh=await fetchStore();
          if(!fresh){state.textContent='Katalog sedang tidak tersedia.';return;}
          const snapshot=()=>JSON.stringify(selection().map(p=>[p.id,productName(p),p.unit,p.price,counts[p.id]]));
          const before=snapshot();store=fresh;normalize();save();draw();
          if(!selection().length){d.close();toast('Barang di keranjang sudah habis.',true);return;}
          if(before!==snapshot()){refresh();content.querySelector('[data-state]').textContent='Harga atau stok berubah. Periksa kembali isi keranjang.';return;}
          const lines=selection().map((p,i)=>`${i+1}. ${productName(p)} — ${counts[p.id]} ${p.unit} (${money(p.price*counts[p.id])})`);
          const url=new URL('https://wa.me/'+store.whatsapp);
          url.searchParams.set('text',[`Halo ${store.name}, saya ingin pesan:`,'',...lines,'','Total: '+money(total()),'Apakah pesanannya masih tersedia? Terima kasih!'].join('\n'));
          state.textContent='Membuka WhatsApp…';location.assign(url.href);
        }catch{state.textContent='Stok belum bisa diperiksa. Periksa koneksi lalu coba lagi.';}
      });
    }
    refresh();
  }
  normalize();save();draw();
}
