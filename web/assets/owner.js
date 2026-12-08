import {
  app, access, brand, button, bindButtons, catalogLink, checked, dataOf, dialog, disabled, empty,
  esc, field, freshRequest, heading, input, money, productName, saleDate, selected, submitForm,
  timestamp, today, toast,
} from "./ui.js";
import { loadPhotos, paymentCard, showProof } from "./media.js";

const tabs = [["dashboard","◈","Dashboard"],["produk","▦","Produk"],["stok","▤","Stok"],["penjualan","＋","Penjualan"]];
const pageSize = 20;
const previousNext = (page, count, name) => `<div class="actions">
  ${page ? button("Sebelumnya", `data-${name}="${page-1}"`, "ghost") : ""}
  ${count === pageSize ? button("Berikutnya", `data-${name}="${page+1}"`, "ghost") : ""}</div>`;
const link = (href, label, style = "") => `<a class="button ${style}" href="${esc(href)}">${esc(label)}</a>`;
const activePill = (state) =>
  state.kind === "active" ? '<span class="pill ok">Aktif</span>' : state.kind === "grace" ?
    '<span class="pill warn">Tambahan 3 hari</span>' : '<span class="pill bad">Dijeda</span>';

async function listProducts(api) {
  const products = [];
  for (let start = 0; ; start += 300) {
    const next = await dataOf(api.table("products").select("*").order("name").order("id").range(start,start+299));
    products.push(...next);
    if (next.length < 300) return products;
  }
}

export async function renderOwner(context) {
  const { api, store, route, filters, valid } = context;
  const state = access(store.active_until);
  const canWrite = state.kind !== "expired";
  const needsProducts = ["dashboard","produk","stok","penjualan"].includes(route);
  const records = async () => {
    let query = api.table("sales").select("*").order("sold_on",{ascending:false})
      .order("created_at",{ascending:false}).order("id",{ascending:false});
    if (filters.salesDate) query = query.eq("sold_on",filters.salesDate);
    const start = filters.salesPage * pageSize;
    return dataOf(query.range(start,start+pageSize-1));
  };
  const paymentHistory = () => {
    const start=filters.paymentPage*pageSize;
    return dataOf(api.table("payments").select("*").order("created_at",{ascending:false})
      .order("id",{ascending:false}).range(start,start+pageSize-1));
  };
  const view = {
    dashboard: () => api.rpc("dashboard"),
    produk: () => null,
    stok: () => dataOf(api.table("stock").select("*").order("id",{ascending:false}).limit(30)),
    penjualan: records,
    profil: () => null,
    langganan: () => Promise.all([paymentHistory(),api.rpc("payment_info"),
      dataOf(api.table("payments").select("id").eq("status","pending").maybeSingle())]),
  };
  const [products, details] = await Promise.all([needsProducts ? listProducts(api) : [],view[route]()]);
  if (!valid()) return;
  const values = { ...context, products, details, canWrite, state };
  const renderer = { dashboard, produk: productsScreen, stok: stock, penjualan: sales, profil: profile, langganan: subscription };
  const content = renderer[route](values);
  const nav = tabs.map(([key,icon,caption]) => `<a href="#${key}"
    ${route === key ? 'aria-current="page"' : ""}><span class="nav-mark" aria-hidden="true">${icon}</span><span>${caption}</span></a>`).join("");
  const banner = state.kind === "active" ? "" : state.kind === "grace" ?
    `<aside class="banner">Tambah masa langganan sebelum ${timestamp(state.grace)} agar pencatatan dan katalog tetap aktif. <a href="#langganan">Langganan</a></aside>`
    : '<aside class="banner">Pencatatan dan katalog dijeda. Riwayat masih bisa dibuka. <a href="#langganan">Perpanjang langganan</a></aside>';
  app.innerHTML = `<div class="shell">
    <header class="top"><div class="top-inner">${brand(store.name)}
      <div class="header-actions">${context.installButton()}<a class="button" href="#profil">Toko</a></div>
    </div></header>
    <main class="wrap flow">${banner}${content.html}</main>
    <nav class="bottom" aria-label="Menu JajanPintar"><div class="bottom-inner">${nav}</div></nav></div>`;
  bindButtons(app,"data-install",context.install);
  bindButtons(app,"data-logout",context.logout);
  bindButtons(app,"data-catalog",() => showCatalogLink(store,canWrite));
  content.bind?.(app);
}

function showCatalogLink(store, canWrite) {
  if (!canWrite) { toast("Katalog dijeda sampai langganan diperpanjang.", true); return; }
  if (!store.whatsapp) { location.hash = "profil"; toast("Isi nomor WhatsApp toko dulu.", true); return; }
  const url = catalogLink(store.slug);
  const modal = dialog("Bagikan katalog", `<p>Bagikan tautan ini supaya pembeli bisa melihat produk yang ditampilkan.</p>
    ${field("Tautan katalog", "catalog-url", input("catalog-url", `readonly value="${esc(url)}"`))}
    <div class="actions">${button("Salin tautan","data-copy")}<a class="button ghost" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Buka katalog</a>${button("Tutup","data-close","ghost")}</div>`);
  bindButtons(modal,"data-copy",async () => {
    try { await navigator.clipboard.writeText(url); toast("Tautan disalin."); }
    catch { modal.querySelector("#catalog-url").select(); toast("Tautan dipilih. Salin dari kolom ini."); }
  });
}

function dashboard({details,products,canWrite,state,filters}) {
  const current = products.filter((p) => !p.archived);
  const sold = details.sold;
  return { html: `${heading("Dashboard",saleDate(details.today) + " · WIB",
      (canWrite ? button("Catat penjualan","data-new-sale","") : "") + button("Bagikan katalog","data-catalog"))}
    <div class="summary">
      <div class="metric"><span class="caption">Omzet hari ini</span><p class="metric-value">${money(details.revenue)}</p></div>
      <div class="metric"><span class="caption">Catatan hari ini</span><p class="metric-value">${esc(details.transactions)}</p></div>
      <div class="metric"><span class="caption">Status langganan</span><p class="space mb0">${activePill(state)}</p><a class="hint" href="#langganan">Lihat langganan</a></div>
    </div>
    <div class="columns">
      <section class="panel"><h2>Terjual hari ini</h2>
        ${sold.length ? `<ul class="list">${sold.map((p)=>`<li><span>${esc(p.name)}</span><span><strong>${esc(p.quantity)}</strong> ${esc(p.unit)}</span></li>`).join("")}</ul>` : empty("Belum ada penjualan hari ini.")}</section>
      <section class="panel"><h2>Sisa stok</h2>
        ${current.length ? `<ul class="list">${current.slice(0,8).map((p)=>`<li><span>${esc(productName(p))}</span><span>${p.balance ? `<strong>${p.balance}</strong> ${esc(p.unit)}` : '<span class="pill warn">Habis</span>'}</span></li>`).join("")}</ul>` : empty("Tambahkan produk agar bisa mencatat stok.")}
        ${link(current.length ? "#stok" : "#produk", current.length ? "Lihat semua stok" : "Buka Produk", "ghost small space")}
      </section>
    </div>`,
    bind(node) {
      bindButtons(node,"data-new-sale",() => {
        filters.sale = { mode:"create" };
        location.hash = "penjualan";
      });
    },
  };
}

function productsScreen({api,user,products,canWrite,filters,render}) {
  const visible = products.filter((p)=>p.archived===filters.archived);
  return { html: `${heading("Produk","Atur produk yang dijual dan ditampilkan di katalog.",
      canWrite ? button("Tambah produk","data-product=new","") : "")}
    <div class="actions">${button("Aktif",'data-archived="false" aria-pressed="'+!filters.archived+'"',filters.archived?"ghost":"secondary")}
    ${button("Arsip",'data-archived="true" aria-pressed="'+filters.archived+'"',filters.archived?"secondary":"ghost")}</div>
    <div class="cards">${visible.map((p)=>`<article class="product-card">
      ${p.photo_path ? `<img class="tile-image" alt="Foto ${esc(productName(p))}" data-photo="${esc(p.photo_path)}" hidden loading="lazy">` : ""}
      <span class="pill ${p.listed ? "ok" : ""}">${p.archived ? "Diarsipkan" : p.listed ? "Tampil di katalog" : "Disembunyikan"}</span>
      <h2 class="space">${esc(productName(p))}</h2>
      <div class="product-stats"><strong>${money(p.price)} / ${esc(p.unit)}</strong><span>${p.balance} ${esc(p.unit)}</span></div>
      ${canWrite && !p.archived ? `<div class="actions">${button("Edit",`data-product="${p.id}"`,"secondary small")}${button("Arsipkan",`data-archive="${p.id}"`,"ghost small")}</div>` : ""}
      </article>`).join("") || empty(filters.archived ? "Belum ada produk diarsipkan." : "Belum ada produk. Tambahkan produk pertama.")}</div>`,
    bind(node) {
      bindButtons(node,"data-archived",(value)=>{ filters.archived=value==="true"; return render(); });
      bindButtons(node,"data-product",(id)=> productDialog(api,user,products.find((p)=>p.id===id),()=>{filters.archived=false;return render();}));
      bindButtons(node,"data-archive",(id)=>{
        const p = products.find((item)=>item.id===id);
        if (!p) return;
        dialog("Arsipkan produk", `<p>${esc(productName(p))} akan hilang dari pilihan penjualan dan katalog. Riwayat tetap tersimpan.${p.balance ? " Produk ini masih memiliki " + p.balance + " " + esc(p.unit) + "." : ""}</p>
          <form><div class="actions"><button type="submit" class="button danger">Arsipkan</button>${button("Kembali","data-close","ghost")}</div></form>`,
        async (_form,modal)=>{
          await api.rpc("archive_product",{p_id:id});
          modal.close(); toast("Produk diarsipkan."); await render();
        });
      });
      loadPhotos(api,node.querySelectorAll("[data-photo]"),(img)=>img.dataset.photo);
    },
  };
}

function productDialog(api,user,p,render) {
  let upload;
  dialog(p ? "Edit produk" : "Tambah produk", `<form class="form-grid">
    ${field("Nama produk","product-name",input("product-name",`required maxlength="100" value="${esc(p?.name)}"`))}
    ${field("Varian (opsional)","variant",input("variant",`maxlength="80" value="${esc(p?.variant)}"`))}
    ${field("Satuan","unit",input("unit",`required maxlength="24" placeholder="paket atau buah" value="${esc(p?.unit)}"`))}
    ${field("Harga standar (Rp)","price",input("price",`type="number" inputmode="numeric" min="0" max="100000000" step="1" required value="${esc(p?.price)}"`))}
    ${field(p?.photo_path ? "Ganti foto (opsional)" : "Foto (opsional)","photo",input("photo",'type="file" accept="image/jpeg,image/png,image/webp"'),true)}
    <div class="inline-field full"><input type="checkbox" id="listed" name="listed" ${checked(p?.listed)}><label for="listed">Tampilkan di katalog</label></div>
    ${p?.photo_path ? '<div class="inline-field full"><input type="checkbox" id="remove-photo" name="remove-photo"><label for="remove-photo">Hapus foto saat ini</label></div>' : ""}
    <div class="actions full"><button type="submit" class="button">Simpan produk</button>${button("Batal","data-close","ghost")}</div>
  </form>`,async (form,modal)=>{
    const file=form.get("photo");
    let photo = form.has("remove-photo") ? null : p?.photo_path ?? null;
    if (file?.size) {
      const identity = file.name + "|" + file.size + "|" + file.lastModified;
      if (upload?.identity !== identity) upload = { identity, path: await api.upload("jp-photos",user.id,file) };
      photo = upload.path;
    }
    await api.rpc("save_product", {
      p_id:p?.id??null,p_name:form.get("product-name"),p_variant:form.get("variant"),
      p_unit:form.get("unit"),p_price:Number(form.get("price")),p_listed:form.has("listed"),p_photo:photo,
    });
    modal.close(); toast("Produk disimpan."); await render();
  });
}

function stock({api,products,details,filters,canWrite,render}) {
  const current = products.filter((p)=>!p.archived);
  const chosen = current.find((p)=>p.id===filters.stockProduct);
  const productMap = new Map(products.map((p)=>[p.id,p]));
  return {html:`${heading("Stok","Kelola persediaan dan lihat 30 perubahan terakhir.")}
    <div class="columns">
      <section class="panel"><h2>Persediaan</h2>
      ${current.length ? `<ul class="list">${current.map((p)=>`<li><span>${esc(productName(p))}</span><span><strong>${p.balance}</strong> ${esc(p.unit)}</span></li>`).join("")}</ul>` : empty("Tambahkan produk sebelum mengatur stok.")}</section>
      <section class="panel"><h2>Ubah stok</h2>
        ${current.length&&canWrite ? `<form id="stock-form" class="form-stack">
          ${field("Produk","stock-product",`<select name="stock-product" id="stock-product" required><option value="">Pilih produk</option>${current.map((p)=>
            `<option value="${p.id}" ${selected(p.id===chosen?.id)}>${esc(productName(p))} · ${p.balance} ${esc(p.unit)}</option>`).join("")}</select>`)}
          ${field("Jenis perubahan","stock-change",`<select name="stock-change" id="stock-change">
            <option value="in">Stok masuk</option><option value="damaged">Barang rusak</option><option value="discarded">Barang dibuang</option>
            <option value="correct-up">Koreksi tambah</option><option value="correct-down">Koreksi kurang</option></select>`)}
          ${field("Jumlah","stock-quantity",input("stock-quantity",'type="number" inputmode="numeric" min="1" max="10000000" step="1" required'))}
          ${field("Catatan (wajib untuk koreksi)","stock-note",input("stock-note",'maxlength="140" placeholder="Misalnya: selisih hitung fisik"'))}
          <div><button type="submit" class="button">Simpan perubahan</button></div>
        </form>` : empty(canWrite ? "Belum ada produk aktif." : "Perpanjang langganan untuk mengubah stok.")}</section>
    </div>
    <section class="panel"><h2>Riwayat stok</h2>
      ${details.length ? `<ul class="list">${details.map((m)=>{
        const p=productMap.get(m.product_id);
        return `<li><span><strong>${p?esc(productName(p)):"Produk"}</strong><br><small class="hint">${esc(m.reason)} · ${timestamp(m.created_at)}</small></span><span>${m.delta>0?"+":""}${m.delta} ${esc(p?.unit)}</span></li>`;
      }).join("")}</ul>` : empty("Belum ada perubahan stok.")}</section>`,
  bind(node) {
    const form=node.querySelector("#stock-form");
    if (!form) return;
    const request = freshRequest();
    const reasons = { in:"Stok masuk", damaged:"Barang rusak", discarded:"Barang dibuang", "correct-up":"Koreksi tambah", "correct-down":"Koreksi kurang" };
    submitForm(form,async (data)=>{
      const kind=data.get("stock-change");
      const note=String(data.get("stock-note")).trim();
      const add=kind==="in"||kind==="correct-up";
      if (kind.startsWith("correct-") && note.length<2) throw new Error("Isi alasan koreksi stok.");
      await api.rpc("adjust_stock",{p_request:request,p_id:data.get("stock-product"),p_delta:(add?1:-1)*Number(data.get("stock-quantity")),
        p_reason:reasons[kind]+(note?" · "+note:"")});
      filters.stockProduct=data.get("stock-product");
      toast("Stok diperbarui."); await render();
    });
  }};
}

function sales({api,products,details,filters,canWrite,render}) {
  const draft = canWrite ? filters.sale : null;
  const current = products.filter((p)=>!p.archived);
  const canAdd = current.length>0 && canWrite;
  const draftHtml = draft ? saleEditor(draft) : "";
  const items = details.map((s)=>`<article class="sale-card">
    <span class="pill ${s.status==="canceled"?"bad":"ok"}">${s.status==="canceled"?"Dibatalkan":s.kind==="recap"?"Rekap":"Transaksi langsung"}</span>
    <h3 class="space">${money(s.total)}</h3><p class="hint">${saleDate(s.sold_on)} · #${s.id.slice(0,8)}</p>
    <div class="actions">${button("Lihat detail",`data-sale="${s.id}"`,"ghost small")}</div>
  </article>`).join("");
  return {html:`${heading("Penjualan","Catat transaksi dan periksa riwayat penjualan.",canAdd&&!draft?button("Catat penjualan","data-new",""):"")}
    ${draftHtml || (!current.length && canWrite ? `<section class="panel">${empty("Tambahkan produk sebelum mencatat penjualan.")}${link("#produk","Buka Produk","ghost small")}</section>` : "")}
    <section class="panel flow"><div class="heading"><h2>Riwayat penjualan</h2>
      <form id="sales-filter" class="actions">
        <label class="hint" for="sales-date">Tanggal</label><input id="sales-date" name="sales-date" type="date" value="${esc(filters.salesDate)}" max="${today()}">
        <button type="submit" class="button secondary small">Terapkan</button>${filters.salesDate?button("Semua tanggal","data-clear","ghost small"):""}
      </form></div>
    <div class="cards">${items || empty("Tidak ada penjualan pada pilihan tanggal ini.")}</div>
    ${previousNext(filters.salesPage,details.length,"sales-page")}</section>`,
  bind(node) {
    bindButtons(node,"data-new",()=>{ filters.sale={mode:"create"}; return render(); });
    bindButtons(node,"data-close-sale",()=>{ filters.sale=null; return render(); });
    bindButtons(node,"data-clear",()=>{ filters.salesDate=""; filters.salesPage=0; filters.sale=null; return render(); });
    bindButtons(node,"data-sales-page",(page)=>{ filters.salesPage=Number(page); filters.sale=null; return render(); });
    submitForm(node.querySelector("#sales-filter"),(form)=>{
      filters.salesDate=form.get("sales-date"); filters.salesPage=0; filters.sale=null; return render();
    });
    bindButtons(node,"data-sale",async (id)=>{
      const saved = details.find((s)=>s.id===id);
      if (!saved) return;
      const [lines,audit] = await Promise.all([
        dataOf(api.table("sale_lines").select("*").eq("sale_id",id).order("id")),
        dataOf(api.table("sale_audit").select("*").eq("sale_id",id).order("id",{ascending:false}).limit(30)),
      ]);
      showSaleDetails({api,saved,lines,audit,filters,canWrite,render});
    });
    if (draft) bindSaleEditor(node,api,draft,products,filters,render);
  }};
}

function saleEditor(draft) {
  const editing=draft.mode==="edit";
  const title=editing?"Koreksi penjualan":"Catat penjualan";
  return `<section class="panel"><h2>${title}</h2>
    <form id="sale-form" class="form-stack">
      <div class="form-grid">
        ${field("Cara mencatat","kind",`<select id="kind" name="kind"><option value="direct">Transaksi langsung</option><option value="recap" ${selected(draft.sale?.kind==="recap")}>Rekap</option></select>`)}
        ${field("Tanggal jual (WIB)","sold-on",input("sold-on",`type="date" min="2000-01-01" max="${today()}" value="${esc(draft.sale?.sold_on||today())}" required`))}
      </div>
      <p class="hint mb0" id="recap-copy" hidden>Masukkan hanya penjualan yang belum dicatat. Jika harga berbeda, buat baris terpisah.</p>
      <div id="sale-lines" class="form-stack"></div>
      <div>${button("Tambah baris produk","data-add-line","ghost small")}</div>
      <div id="sale-check" class="hint" aria-live="polite"></div>
      <div class="sale-total"><span>Total penjualan</span><span id="sale-total">${money(0)}</span></div>
      ${editing?field("Alasan koreksi","sale-reason",input("sale-reason",'required minlength="2" maxlength="200"')):""}
      <div class="actions"><button type="submit" class="button">${editing?"Simpan koreksi":"Simpan penjualan"}</button>
        ${button("Batal","data-close-sale","ghost")}</div>
    </form></section>`;
}

function bindSaleEditor(node,api,draft,products,filters,render) {
  const form=node.querySelector("#sale-form");
  const container=form.querySelector("#sale-lines");
  const request=draft.sale?.id ?? freshRequest();
  const productMap=new Map(products.map((p)=>[p.id,p]));
  const original=new Map();
  for (const l of draft.lines || []) original.set(l.product_id,(original.get(l.product_id)||0)+l.quantity);
  let ordinal=0;
  const current=()=>Array.from(container.querySelectorAll(".sale-line"));
  const read=()=>current().map((r)=>({
    product_id:r.querySelector("select").value,
    quantity:Number(r.querySelector("[data-quantity]").value),
    price:Number(r.querySelector("[data-price]").value),
  }));
  function update() {
    const lines=read();
    const requested=new Map();
    let total=0;
    for (const l of lines) {
      total+=l.quantity*l.price;
      if (l.product_id) requested.set(l.product_id,(requested.get(l.product_id)||0)+l.quantity);
    }
    const issues = [];
    for (const [id,units] of requested) {
      const p=productMap.get(id);
      if (!p) continue;
      const available=p.balance+(original.get(id)||0);
      if (units>available || (p.archived && units>(original.get(id)||0))) issues.push(productName(p));
    }
    form.querySelector("#sale-total").textContent=money(total);
    form.querySelector("#recap-copy").hidden=form.elements.kind.value!=="recap";
    form.querySelector("#sale-check").textContent=issues.length?"Periksa stok untuk "+issues.join(", ")+".":"";
    current().forEach((r)=>{r.querySelector("[data-remove]").disabled=lines.length===1;});
    form.querySelector("[data-add-line]").disabled=lines.length>=100;
  }
  function addLine(line={}) {
    const id=++ordinal;
    const choices=products.filter((p)=>!p.archived || p.id===line.product_id);
    const row=document.createElement("div");
    row.className="sale-line";
    row.innerHTML=`<label class="field pick" for="product-${id}"><span>Produk</span><select id="product-${id}" required>
      <option value="">Pilih produk</option>${choices.map((p)=>`<option value="${p.id}" ${selected(p.id===line.product_id)}>${esc(productName(p))} · ${p.balance} ${esc(p.unit)}${p.archived?" (arsip)":""}</option>`).join("")}</select></label>
      <label class="field" for="quantity-${id}"><span>Jumlah</span><input id="quantity-${id}" data-quantity type="number" min="1" max="10000" step="1" inputmode="numeric" value="${esc(line.quantity??1)}" required></label>
      <label class="field" for="price-${id}"><span>Harga per unit</span><input id="price-${id}" data-price type="number" min="0" max="100000000" step="1" inputmode="numeric" value="${esc(line.price??"")}" required></label>
      <button type="button" class="button danger small remove" data-remove>Hapus</button>`;
    row.querySelector("select").addEventListener("change",(event)=>{
      row.querySelector("[data-price]").value=productMap.get(event.target.value)?.price??"";
      update();
    });
    row.querySelector("[data-remove]").addEventListener("click",()=>{if(current().length>1)row.remove();update();});
    container.append(row);
    update();
    return row;
  }
  for (const line of draft.lines?.length?draft.lines:[{}]) addLine(line);
  form.querySelector("[data-add-line]").addEventListener("click",()=>addLine().querySelector("select").focus());
  form.addEventListener("input",update);
  submitForm(form,async (data)=>{
    await api.rpc("write_sale",{
      p_id:request,p_mode:draft.mode,p_date:data.get("sold-on"),p_kind:data.get("kind"),p_lines:read(),
      p_reason:data.get("sale-reason")??"",p_version:draft.sale?.version??null,
    });
    filters.sale=null;
    filters.salesDate=data.get("sold-on");
    filters.salesPage=0;
    toast(draft.mode==="edit"?"Koreksi tersimpan.":"Penjualan tersimpan.");
    await render();
  });
}

function showSaleDetails({api,saved,lines,audit,filters,canWrite,render}) {
  const canChange=canWrite&&saved.status==="recorded";
  const modal=dialog("Detail penjualan",`<p>${saleDate(saved.sold_on)} · #${saved.id.slice(0,8)} · ${saved.status==="canceled"?"Dibatalkan":saved.kind==="recap"?"Rekap":"Langsung"}</p>
    <ul class="list">${lines.map((l)=>`<li><span>${esc(l.product_name)}<br><small>${l.quantity} ${esc(l.unit)} × ${money(l.price)}</small></span><strong>${money(l.quantity*l.price)}</strong></li>`).join("")}</ul>
    <p class="sale-total"><span>Total tercatat</span><span>${money(saved.total)}</span></p>
    ${audit.length?`<details><summary>Riwayat koreksi</summary><ul class="list">${audit.map((a)=>`<li><div>
      <strong>${a.action==="cancel"?"Pembatalan":"Koreksi"}</strong> · <small>${timestamp(a.created_at)}</small><br>
      ${esc(a.reason)}<br><small>Tanggal lama ${saleDate(a.previous.sale.sold_on)} · Total lama ${money(a.previous.sale.total)}</small>
      <ul>${a.previous.lines.map((p)=>`<li>${esc(p.product_name)} · ${p.quantity} ${esc(p.unit)} × ${money(p.price)}</li>`).join("")}</ul>
    </div></li>`).join("")}</ul></details>`:""}
    <div class="actions">${canChange?button("Koreksi","data-edit")+button("Batalkan transaksi","data-cancel","danger"):""}${button("Tutup","data-close","ghost")}</div>`);
  bindButtons(modal,"data-edit",()=>{
    filters.sale={mode:"edit",sale:saved,lines};
    modal.close(); return render();
  });
  bindButtons(modal,"data-cancel",()=>{
    modal.close();
    dialog("Batalkan penjualan",`<p>Stok dikembalikan dan nilai penjualan dikeluarkan dari omzet.</p>
      <form class="form-stack">${field("Alasan pembatalan","cancel-reason",input("cancel-reason",'required minlength="2" maxlength="200"'))}
      <div class="actions"><button type="submit" class="button danger">Batalkan transaksi</button>${button("Kembali","data-close","ghost")}</div></form>`,
    async (form,d)=>{
      await api.rpc("write_sale",{p_id:saved.id,p_mode:"cancel",p_date:null,p_kind:null,p_lines:[],
        p_reason:form.get("cancel-reason"),p_version:saved.version});
      d.close(); toast("Penjualan dibatalkan."); await render();
    });
  });
}

function profile({api,store,canWrite,state,installButton,render}) {
  return {html:`${heading("Profil toko",store.name,`${link("#langganan","Langganan","secondary")}${installButton()}`)}
    <div class="columns">
      <section class="panel"><h2>Informasi toko</h2>
        <form id="profile-form" class="form-stack">
          ${field("Nama toko","store-name",input("store-name",`minlength="2" maxlength="80" required value="${esc(store.name)}" ${disabled(!canWrite)}`))}
          ${field("WhatsApp toko","store-whatsapp",input("store-whatsapp",`type="tel" pattern="[1-9][0-9]{8,14}" value="${esc(store.whatsapp)}" placeholder="6281234567890" ${disabled(!canWrite)}`))}
          <small class="hint">Gunakan kode negara, misalnya 62 untuk Indonesia.</small>
          <div><button type="submit" class="button" ${disabled(!canWrite)}>Simpan profil</button></div>
        </form>
      </section>
      <section class="panel"><h2>Katalog dan langganan</h2>
        <p>${activePill(state)} · Aktif sampai ${timestamp(store.active_until)}</p>
        <p class="hint">Produk yang kamu pilih untuk ditayangkan bisa dilihat pembeli lewat link toko.</p>
        <div class="actions">${button("Bagikan katalog","data-catalog " + disabled(!canWrite))}${button("Keluar","data-logout","ghost")}</div>
      </section>
    </div>`,
  bind(node){
    if(!canWrite)return;
    submitForm(node.querySelector("#profile-form"),async(data)=>{
      await api.rpc("save_store",{p_name:data.get("store-name"),p_whatsapp:data.get("store-whatsapp")});
      toast("Profil toko disimpan."); await render();
    });
  }};
}

function subscription({api,user,store,state,details,filters,render}) {
  const [payments,paymentInfo,pending]=details;
  let uploaded;
  return {html:`${heading("Langganan","Satu paket Rp25.000 untuk 30 hari.",link("#profil","Profil toko","ghost"))}
    <div class="columns">
      <section class="panel"><h2>Masa aktif</h2><p>${activePill(state)}</p><p>Aktif sampai <strong>${timestamp(store.active_until)}</strong></p>
        <p class="hint">Batas tambahan 3 hari sampai ${timestamp(state.grace)}.</p>
        <h3>Petunjuk pembayaran</h3>
        <p class="payment-note">${esc(paymentInfo?.instructions||"Petunjuk pembayaran belum diisi oleh tim JajanPintar.")}</p>
        ${paymentInfo?.qris_path?button("Lihat QRIS","data-qris","secondary small"):""}
        <p class="hint mb0 space">Pembayaran yang disetujui menambah masa aktif 30 hari.</p></section>
      <section class="panel"><h2>Ajukan pembayaran</h2>
        ${pending?empty("Sudah ada pengajuan yang menunggu verifikasi."):`<form id="payment-form" class="form-stack">
          ${field("Metode pembayaran","method",'<select name="method" id="method"><option value="transfer">Transfer</option><option value="qris">QRIS</option></select>')}
          ${field("Referensi (opsional)","reference",input("reference",'maxlength="100" placeholder="Nomor transaksi atau nama pengirim"'))}
          ${field("Bukti pembayaran","proof",input("proof",'type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required'))}
          <p class="hint mb0">JPG, PNG, WebP, atau PDF. Maksimal 5 MB.</p>
          <div><button type="submit" class="button">Kirim bukti bayar</button></div>
        </form>`}</section>
    </div>
    <section class="panel flow"><h2>Riwayat pengajuan</h2>
      <div class="cards">${payments.map((p)=>paymentCard(p)).join("")||empty("Belum ada pengajuan.")}</div>
      ${previousNext(filters.paymentPage,payments.length,"payment-page")}</section>`,
  bind(node){
    bindButtons(node,"data-proof",(path)=>showProof(api,path));
    bindButtons(node,"data-qris",async()=>{
      const url=await api.signed("jp-qris",paymentInfo.qris_path);
      dialog("QRIS JajanPintar",`<img class="qris-image" src="${esc(url)}" alt="Pindai kode QRIS JajanPintar">
        <p class="hint">Pastikan nominal pembayaran Rp25.000 dan unggah bukti setelah membayar.</p>
        <div class="actions"><a class="button ghost" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Buka gambar</a>${button("Tutup","data-close")}</div>`);
    });
    bindButtons(node,"data-payment-page",(page)=>{filters.paymentPage=Number(page);return render();});
    const form=node.querySelector("#payment-form");
    if(!form)return;
    submitForm(form,async(data)=>{
      const file=data.get("proof");
      const identity=file.name+"|"+file.size+"|"+file.lastModified;
      if(uploaded?.identity!==identity) uploaded={identity,path:await api.upload("jp-proofs",user.id,file)};
      await api.rpc("submit_payment",{p_proof:uploaded.path,p_method:data.get("method"),p_reference:data.get("reference")});
      filters.paymentPage=0;
      toast("Bukti diterima untuk diverifikasi."); await render();
    });
  }};
}
