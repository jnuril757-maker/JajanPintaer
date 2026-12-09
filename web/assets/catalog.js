import {app,esc,brand,empty,money,productName,toast,dialog,bindButtons,button} from './ui.js';
import {loadPhotos} from './media.js';
import {portrait,avatars,siteRoot} from './portal.js';

export async function catalog(api,slug){
  const preview=new URLSearchParams(location.search).get('preview')==='1';
  const fetchStore=()=>api.rpc('storefront',{p_slug:slug,p_preview:preview});
  let store=await fetchStore();
  if(!store){
    app.innerHTML=`<main class="welcome">${brand()}<section class="panel"><h1>Katalog belum tersedia</h1><p>Periksa tautan atau hubungi pemilik toko.</p><a href="${siteRoot}">Ke beranda</a></section></main>`;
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
  function draw(){
    app.innerHTML=`<header class="public-head"><div>${brand()}<a href="${siteRoot}toko">Jelajahi toko</a></div></header>
      <main class="wrap flow catalog-page"><header class="shop-hero">${portrait(store.avatar,store.name)}<div><small>${preview?'Pratinjau katalog':'Katalog toko'}</small><h1>${esc(store.name)}</h1><p>${esc(store.description||'')}</p><small>${[store.area,store.address,store.hours,store.ordering].filter(Boolean).map(esc).join(' · ')}</small></div></header>
      <div class="cards">${store.products.map(p=>`<article class="product-card">${p.photo_path?`<img hidden loading="lazy" class="tile-image" alt="" data-photo="${esc(p.photo_path)}">`:''}<span class="pill ${p.balance?'ok':'warn'}">${p.balance?'Tersedia':'Habis'}</span><h2 class="space">${esc(productName(p))}</h2><p><b>${money(p.price)}</b> / ${esc(p.unit)}</p>${preview?'':button(counts[p.id]?'Tambah lagi ('+counts[p.id]+')':'+ Tambah',`data-add="${p.id}" ${p.balance>(counts[p.id]||0)?'':'disabled'}`,'')}</article>`).join('')||empty('Belum ada produk yang ditampilkan.')}</div></main>
      ${preview?'':'<footer class="cart-bar" hidden><button class="button" data-cart>Lihat keranjang</button></footer>'}`;
    app.querySelectorAll('[data-add]').forEach(control => {
      control.addEventListener('click', () => {change(control.dataset.add,1);updateCart();});
    });
    bindButtons(app,'data-cart',openCart);
    updateCart();
    loadPhotos(api,app.querySelectorAll('[data-photo]'),img=>img.dataset.photo);
    void avatars(api);
  }
  function updateCart(){
    if(preview)return;
    const qty=selection().reduce((sum,p)=>sum+counts[p.id],0);
    const cart=app.querySelector('[data-cart]');
    cart.parentElement.hidden=!qty;
    cart.textContent=`Lihat keranjang · ${qty} item · ${money(total())}`;
    const products=new Map(store.products.map(p=>[p.id,p]));
    app.querySelectorAll('[data-add]').forEach(control=>{
      const product=products.get(control.dataset.add);
      const count=counts[product.id]||0;
      control.textContent=count?`Tambah lagi (${count})`:'+ Tambah';
      control.disabled=count>=product.balance;
    });
  }
  function openCart(){
    const d=dialog('Keranjang · '+store.name,'<div data-content></div>');
    const content=d.querySelector('[data-content]');
    function refresh(){
      content.innerHTML=`<ul class="list">${selection().map(p=>`<li><span>${esc(productName(p))}<br><small>${money(p.price)} / ${esc(p.unit)}</small></span><div class="actions">${button('−',`data-less="${p.id}" aria-label="Kurangi ${esc(p.name)}"`,'ghost small')}${counts[p.id]} ${esc(p.unit)} ${button('+',`data-more="${p.id}" aria-label="Tambah ${esc(p.name)}" ${counts[p.id]>=p.balance?'disabled':''}`,'ghost small')}</div></li>`).join('')}</ul><p class="sale-total">Total <b>${money(total())}</b></p><div class="actions">${button('Pesan via WhatsApp','data-order','whatsapp')}${button('Kembali','data-back','ghost')}</div><p class="hint" role="status" data-state></p>`;
      for(const [attr,delta] of [['data-less',-1],['data-more',1]])bindButtons(content,attr,id=>{change(id,delta);updateCart();if(selection().length)refresh();else d.close();});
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
