import {app,brand,esc,heading,field,input,button,bindButtons,submitForm,dataOf,money,toast,dialog,timestamp,empty,skelCards} from './ui.js';

export const siteRoot = new URL('../', import.meta.url);
export const shopUrl = slug => new URL(encodeURIComponent(slug),siteRoot).href;
const root = siteRoot.href;
const link = (href,title,kind='') => `<a class="button ${kind}" href="${esc(href)}">${esc(title)}</a>`;

/* Beranda publik ditulis sekali, di index.html, supaya tampil sebelum JavaScript selesai dimuat.
   Salinan ini dipakai bila pengguna kembali ke beranda dari halaman masuk atau daftar. */
const landingMarkup = document.querySelector('[data-landing]')?.outerHTML || '';
export function landing(){
  document.documentElement.dataset.boot='ready';
  let swapped=false;
  if(!app.querySelector('[data-landing]')){
    app.innerHTML=landingMarkup||`<main class="welcome">${brand()}<section class="panel flow"><h1>JajanPintar</h1><p>Catat jualan, pantau stok, dan bagikan katalog toko.</p>${link('#masuk','Masuk')}${link('#daftar','Daftar gratis','ghost')}</section></main>`;
    swapped=true;
  }
  const anchor=location.hash.length>1?document.getElementById(location.hash.slice(1)):null;
  if(anchor) requestAnimationFrame(()=>anchor.scrollIntoView());
  else if(swapped) window.scrollTo(0,0);
}
export function accountShell(title,html,actions=''){
  app.innerHTML=`<div class="shell account-shell"><header class="top"><div class="top-inner">${brand(title)}<div class="header-actions">${actions}</div></div></header><main class="wrap flow">${html}</main></div>`;
  window.scrollTo(0,0);
}
export async function avatars(api){
  await Promise.all(Array.from(app.querySelectorAll('[data-avatar]'),async img=>{
    try{img.src=await api.signed('jp-avatars',img.dataset.avatar);img.hidden=false;}catch{img.hidden=true;}
  }));
}
export function portrait(path,name){
  return `<span class="portrait"><b>${esc(Array.from(name.trim())[0]||'J')}</b>${path?`<img hidden alt="" data-avatar="${esc(path)}">`:''}</span>`;
}
let directoryRequest=0;
export async function directory(api,admin,logout,query='',page=0,owner=false,filter=''){
  const hash=location.hash;
  const request=++directoryRequest;
  const controls=admin?link('#pembayaran','Pembayaran','ghost'):owner?link(root+'#dashboard','Beranda toko','ghost'):link(root+'#pelanggan','Profil','ghost');
  // Kerangka dan kolom cari tampil seketika; hanya daftar toko yang menunggu.
  accountShell(admin?'Admin':'Pelanggan',`${heading(admin?'Daftar toko':'Jelajahi toko')}
    <form id="search" class="search"><input class="form-control" aria-label="Nama toko" name="q" placeholder="Cari nama toko" value="${esc(query)}" autocomplete="off" enterkeyhint="search">${admin?`<select name="filter" aria-label="Filter status toko"><option value="">Semua status</option>${['Uji coba','Langganan aktif','Masa tambahan','Dijeda','Belum bayar','Menunggu verifikasi','Sudah bayar','Belum perpanjang','Ditolak'].map(k=>`<option ${k===filter?'selected':''}>${k}</option>`).join('')}</select>`:''}<button class="button" data-busy="Mencari…">Cari</button></form>
    <div id="shop-list">${skelCards(3)}</div>`,controls+button('Keluar','data-logout','ghost'));
  submitForm(app.querySelector('#search'),f=>directory(api,admin,logout,String(f.get('q')).trim(),0,owner,String(f.get('filter')||'')));
  bindButtons(app,'data-logout',logout);
  let shops;
  try{shops=await api.rpc('find_shops',{p_search:query,p_page:page,p_admin:admin,p_filter:filter});}
  catch(error){
    if(hash!==location.hash || request!==directoryRequest)return;
    throw error;
  }
  if(hash!==location.hash || request!==directoryRequest)return;
  app.querySelector('#shop-list').innerHTML=`<div class="cards">${shops.map(s=>`<article class="panel flow shop-card"><div class="shop-name">${portrait(s.avatar,s.name)}<div><h2>${esc(s.name)}</h2>${esc(s.area||'')}</div></div><p class="mb0">${s.products} produk di katalog</p>
      ${admin?`<div><span class="pill">${esc(s.access_label)}</span> <span class="pill">${esc(s.payment)}</span></div><small>${s.online?(s.listed?'Tampil di Jelajahi Toko':'Lewat tautan'):'Katalog dijeda / belum tersedia'}</small>`:''}
      <div class="actions">${s.online?link(shopUrl(s.slug),'Lihat katalog'):''}${admin?link(shopUrl(s.slug)+'?preview=1','Pratinjau','ghost'):''}</div></article>`).join('')||empty(query?'Nama toko belum ditemukan.':'Belum ada toko untuk ditampilkan.')}</div>
    <div class="actions pager">${page?button('Sebelumnya','data-page="'+(page-1)+'"'):''}${shops.length===24?button('Berikutnya','data-page="'+(page+1)+'"'):''}</div>`;
  bindButtons(app,'data-page',p=>directory(api,admin,logout,query,Number(p),owner,filter));
  void avatars(api);
}
const textField=(label,key,value,len)=>field(label,key,input(key,`class="form-control" maxlength="${len}" value="${esc(value||'')}"`));
const photoField=()=>field('Foto profil (opsional)','avatar',input('avatar','type="file" accept="image/png,image/jpeg,image/webp"'),false,'JPG, PNG, atau WebP. Maksimal 3 MB.');
async function imagePath(api,user,f,old){
  const file=f.get('avatar');
  return file?.size?api.upload('jp-avatars',user.id,file):old||null;
}
export async function customerProfile(api,user,logout,render){
  accountShell('Pelanggan',`${heading('Profil saya')}<section class="panel flow"><div class="skel-stack" role="status"><span class="visually-hidden">Memuat…</span><i class="skel skel-line" style="width:40%"></i><i class="skel skel-line"></i></div></section>`,link(root+'toko','Jelajahi toko','ghost')+button('Keluar','data-logout','ghost'));
  bindButtons(app,'data-logout',logout);
  const profile=await dataOf(api.table('customer_profiles').select('*').maybeSingle())||{};
  accountShell('Pelanggan',`${heading('Profil saya')}<section class="panel flow profile-head">${portrait(profile.avatar,profile.nickname||user.email)}<p class="mb0">${esc(user.email)}</p></section><section class="panel flow"><form id="customer" class="form-stack">${textField('Nama panggilan','nickname',profile.nickname,80)}${photoField()}<div class="form-actions"><button class="button" data-busy="Menyimpan…">Simpan profil</button></div></form></section><div class="actions"><button class="button ghost" data-pass>Ubah kata sandi</button></div>`,link(root+'toko','Jelajahi toko','ghost')+button('Keluar','data-logout','ghost'));
  submitForm(app.querySelector('#customer'),async f=>{
    await dataOf(api.table('customer_profiles').upsert({user_id:user.id,nickname:String(f.get('nickname')).trim(),avatar:await imagePath(api,user,f,profile.avatar)}));
    toast('Profil tersimpan.');await render();
  });
  bindButtons(app,'data-pass',()=>dialog('Ubah kata sandi',`<form class="form-stack">${field('Kata sandi baru','new-password',input('new-password','type="password" autocomplete="new-password" minlength="8" required'),false,'Minimal 8 karakter.')}<div class="actions dialog-actions"><button class="button" data-busy="Menyimpan…">Simpan</button>${button('Batal','data-close','ghost')}</div></form>`,async(f,d)=>{
    await dataOf(api.client.auth.updateUser({password:f.get('new-password')}));d.close();toast('Kata sandi diperbarui.');
  }));
  bindButtons(app,'data-logout',logout);void avatars(api);
}
export function shopProfile({api,user,store,canWrite,installButton,render}){
  const f=store.profile||{};
  const editable=canWrite?'':'disabled';
  const nextName=f.renamed_at?new Date(new Date(f.renamed_at).getTime()+7*86400000):null;
  return {html:`${heading('Profil toko',store.name,link('#langganan','Langganan','secondary')+installButton())}
    <section class="panel flow"><div class="profile-head">${portrait(f.avatar,store.name)}<div><strong>${esc(store.name)}</strong><br><small class="muted">Tampil di katalog dan halaman Jelajahi Toko</small></div></div><form id="shop-edit"><fieldset ${editable} class="form-stack">
    ${textField('Nama tampilan','name',store.name,80)}${nextName>Date.now()?`<small class="hint">Nama bisa diganti lagi pada ${timestamp(nextName)}.</small>`:''}
    ${photoField()}${textField('Deskripsi','description',f.description,400)}${textField('Kota atau area','area',f.area,100)}${textField('Alamat lengkap (opsional)','address',f.address,200)}${textField('Jam buka','hours',f.hours,100)}${textField('Cara pesan atau ambil','ordering',f.ordering,200)}
    ${field('WhatsApp dengan kode negara','whatsapp',input('whatsapp',`type="tel" inputmode="numeric" pattern="[1-9][0-9]{8,14}" title="Nomor WhatsApp pakai kode negara tanpa tanda +, misalnya 6281234567890." value="${esc(store.whatsapp)}"`))}
    ${field('Alamat katalog kustom','alias',input('alias',`maxlength="63" placeholder="contoh: kue-siak" pattern="[a-z0-9][a-z0-9\\-]{1,61}[a-z0-9]" title="Huruf kecil, angka, dan tanda hubung; 3 sampai 63 karakter." value="${esc(f.alias||'')}"`))}
    <small id="url-sample" class="hint url-sample"></small><div class="inline-field"><input type="checkbox" id="discoverable" name="discoverable" ${f.discoverable?'checked':''}><label for="discoverable">Tampilkan di Jelajahi Toko</label></div>
    <div class="form-actions"><button class="button" data-busy="Menyimpan…">Simpan profil</button></div></fieldset></form></section><div class="actions">${button('Bagikan katalog','data-catalog '+editable)}${button('Keluar','data-logout','ghost')}</div>`,
    bind(node){void avatars(api);const form=node.querySelector('#shop-edit');
      const preview=()=>node.querySelector('#url-sample').textContent=shopUrl(form.elements.alias.value||store.slug);
      preview();form.elements.alias.addEventListener('input',preview);
      submitForm(form,async data=>{const p=Object.fromEntries(data);
        p.avatar=await imagePath(api,user,data,f.avatar);p.discoverable=data.has('discoverable');
        await api.rpc('edit_shop',{p});toast('Profil toko tersimpan.');await render();
      });
    }};
}
