import { shopProfile } from "./portal.js";
import {
  app, access, brand, button, bindButtons, catalogLink, checked, dataOf, dialog, empty,
  esc, field, freshRequest, friendlyError, heading, icon, input, money, productName, saleDate, selected,
  skelCards, skelLine, skelList, skelPanel, submitForm, timestamp, today, toast,
} from "./ui.js";
import { loadPhotos, paymentCard, showProof } from "./media.js";

const tabs = [["dashboard", "home", "Beranda"], ["produk", "box", "Produk"], ["stok", "stock", "Stok"], ["penjualan", "receipt", "Penjualan"]];
export const ownerRoutes = ["dashboard", "produk", "stok", "penjualan", "profil", "langganan"];
const pageSize = 20;
const FRESH_MS = 15000; // data yang lebih muda dari ini dipakai tanpa meminta ulang
const previousNext = (page, count, name) => `<div class="actions pager">
  ${page ? button("Sebelumnya", `data-${name}="${page - 1}"`, "ghost") : ""}
  ${count === pageSize ? button("Berikutnya", `data-${name}="${page + 1}"`, "ghost") : ""}</div>`;
const link = (href, label, style = "") => `<a class="button ${style}" href="${esc(href)}">${esc(label)}</a>`;
async function listProducts(api) {
  const products = [];
  for (let start = 0; ; start += 300) {
    const next = await dataOf(api.table("products").select("*").order("name").order("id").range(start, start + 299));
    products.push(...next);
    if (next.length < 300) return products;
  }
}
const slot = (id, cls = "") => `<div class="block ${cls}" data-block="${id}"></div>`;
const fab = (label, attrs, iconName = "plus") => `<button type="button" class="fab" ${attrs}>${icon(iconName)}<span>${esc(label)}</span></button>`;

/**
 * Cangkang halaman pemilik. Header dan menu bawah dibuat satu kali; berpindah menu hanya
 * mengganti isi halaman. Data dipakai ulang dari cache, diperbarui di latar, dan setiap blok
 * halaman hanya menampilkan indikator muat bila datanya sendiri belum ada.
 */
export function mountOwner(context) {
  const { api, user, filters } = context;
  let store = context.store;
  let alive = true;
  let view = null;
  let gen = 0;
  const cache = new Map();
  const inflight = new Map();
  const memo = {};
  const stateOf = () => access(store.active_until);
  const canWrite = () => stateOf().kind !== "expired";

  /* ——— Lapisan data ——— */
  const records = () => {
    let query = api.table("sales").select("*").order("sold_on", { ascending: false })
      .order("created_at", { ascending: false }).order("id", { ascending: false });
    if (filters.salesDate) query = query.eq("sold_on", filters.salesDate);
    const start = filters.salesPage * pageSize;
    return dataOf(query.range(start, start + pageSize - 1));
  };
  const sets = {
    products: { key: () => "products", load: () => listProducts(api) },
    dashboard: { key: () => "dashboard", load: () => api.rpc("dashboard") },
    stock: { key: () => "stock", load: () => dataOf(api.table("stock").select("*").order("id", { ascending: false }).limit(30)) },
    sales: { key: () => `sales|${filters.salesDate}|${filters.salesPage}`, load: records },
    payments: {
      key: () => `payments|${filters.paymentPage}`,
      load: () => {
        const start = filters.paymentPage * pageSize;
        return dataOf(api.table("payments").select("*").order("created_at", { ascending: false })
          .order("id", { ascending: false }).range(start, start + pageSize - 1));
      },
    },
    payinfo: { key: () => "payinfo", load: () => api.rpc("payment_info") },
    paystate: {
      key: () => "paystate",
      load: () => Promise.all([
        dataOf(api.table("payments").select("id").eq("status", "pending").maybeSingle()),
        dataOf(api.table("payments").select("id").eq("status", "approved").limit(1)),
      ]),
    },
  };
  function fetchSet(name) {
    const key = sets[name].key();
    if (inflight.has(key)) return inflight.get(key);
    const startedAt = gen;
    const promise = sets[name].load().then((value) => {
      if (startedAt !== gen) { inflight.delete(key); return fetchSet(name); } // ada perubahan data saat menunggu
      cache.set(key, { value, at: Date.now(), outdated: false });
      return value;
    }).finally(() => { if (inflight.get(key) === promise) inflight.delete(key); });
    inflight.set(key, promise);
    return promise;
  }
  function invalidate(names) {
    gen++;
    for (const [key, entry] of cache) if (names.some((n) => key === n || key.startsWith(n + "|"))) entry.outdated = true;
  }
  function patchCache(name, change) {
    const entry = cache.get(sets[name].key());
    if (entry) entry.value = change(structuredClone(entry.value));
  }

  /* ——— Tampilan ——— */
  const nav = tabs.map(([key, ic, caption]) => `<a href="#${key}" data-route="${key}">${icon(ic)}<span>${caption}</span></a>`).join("");
  app.innerHTML = `<div class="shell owner-shell">
    <header class="top"><div class="top-inner"><a class="brand-link" href="#dashboard" aria-label="Beranda toko">${brand(store.name)}</a>
      <div class="header-actions">${context.installButton()}<a class="button" href="#profil">${icon("shop")}<span>Toko</span></a></div>
    </div></header>
    <main class="wrap flow"><div id="banner"></div><div id="view" class="flow" tabindex="-1"></div></main>
    <nav class="bottom" aria-label="Menu JajanPintar"><div class="bottom-inner">${nav}</div></nav>
    <div class="fab-dock block" data-block="fab"></div></div>`;
  const shell = app.querySelector(".owner-shell");
  const viewEl = shell.querySelector("#view");
  const bannerEl = shell.querySelector("#banner");
  const navEl = shell.querySelector(".bottom");
  const brandEl = shell.querySelector(".brand small");
  bindButtons(shell.querySelector(".top"), "data-install", context.install);
  navEl.addEventListener("click", (event) => {
    const a = event.target.closest("a[data-route]");
    if (a) setActive(a.dataset.route); // penanda aktif berubah seketika saat disentuh
  });
  viewEl.addEventListener("input", markDirty);
  viewEl.addEventListener("change", markDirty);
  function markDirty(event) {
    const el = event.target.closest?.("[data-block]");
    if (el && el.dataset.state === "data") el.dataset.dirty = "1";
  }
  function setActive(route) {
    navEl.querySelectorAll("a").forEach((a) => {
      if (a.dataset.route === route) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
  }
  function renderBanner() {
    const state = stateOf();
    bannerEl.innerHTML = state.kind === "active" ? "" : state.kind === "grace"
      ? `<aside class="banner" role="status">Tambah masa langganan sebelum ${timestamp(state.grace)} agar pencatatan dan katalog tetap aktif. <a href="#langganan">Langganan</a></aside>`
      : '<aside class="banner" role="status">Pencatatan dan katalog dijeda. Riwayat masih bisa dibuka. <a href="#langganan">Perpanjang langganan</a></aside>';
  }
  renderBanner();

  const blockHtmlData = (v) => ({ ...v.data, store, canWrite: canWrite(), state: stateOf() });
  function bindCommon(el) {
    bindButtons(el, "data-install", context.install);
    bindButtons(el, "data-logout", context.logout);
    bindButtons(el, "data-catalog", () => showCatalogLink(store, canWrite()));
  }
  function paintBlock(v, id, force = false) {
    if (v !== view) return;
    const block = v.screen.blocks[id];
    const el = id === "fab" ? shell.querySelector(".fab-dock") : viewEl.querySelector(`[data-block="${id}"]`);
    if (!block || !el) return;
    const uses = block.uses || [];
    const missing = uses.filter((n) => v.data[n] === undefined);
    const failed = missing.find((n) => v.errors[n]);
    if (el.dataset.dirty === "1" && el.dataset.state === "data" && !force) return; // jangan hapus isian yang sedang diketik
    let html, state;
    if (missing.length && block.wait !== false) {
      state = failed ? "error" : "loading";
      html = failed
        ? `<div class="block-error" role="alert"><p>${esc(friendlyError(v.errors[failed]))}</p>${button("Coba lagi", "data-retry", "secondary small")}</div>`
        : (block.skeleton ? block.skeleton() : skelPanel());
    } else { html = block.html(blockHtmlData(v)); state = "data"; }
    el.innerHTML = html;
    el.dataset.state = state;
    el.dataset.dirty = "";
    if (state === "error") bindButtons(el, "data-retry", () => { acquire(v, true); });
    else if (state === "data") { bindCommon(el); block.bind?.(el, blockHtmlData(v)); }
    markBusy(v, id);
  }
  function markBusy(v, only) {
    for (const [id, block] of Object.entries(v.screen.blocks)) {
      if (only && id !== only) continue;
      const el = id === "fab" ? shell.querySelector(".fab-dock") : viewEl.querySelector(`[data-block="${id}"]`);
      if (!el) continue;
      const stale = (block.uses || []).some((n) => v.status[n] === "stale");
      el.classList.toggle("is-stale", stale);
      el.setAttribute("aria-busy", stale || el.dataset.state === "loading" ? "true" : "false");
    }
  }
  const paintAll = (v, force = false) => { for (const id of Object.keys(v.screen.blocks)) paintBlock(v, id, force); };
  const paintUsing = (v, name, force = false) => {
    for (const [id, block] of Object.entries(v.screen.blocks)) if ((block.uses || []).includes(name)) paintBlock(v, id, force);
  };

  function acquire(v, force = false) {
    for (const name of v.names) {
      const key = sets[name].key();
      v.keys[name] = key;
      const entry = cache.get(key);
      if (entry) { v.data[name] = entry.value; v.status[name] = entry.outdated ? "stale" : "fresh"; }
      else { delete v.data[name]; delete v.status[name]; }
      delete v.errors[name];
      if (force || !entry || entry.outdated || Date.now() - entry.at > FRESH_MS) request(v, name, key);
    }
    if (force) paintAll(v, true); else markBusy(v);
  }
  function request(v, name, key) {
    fetchSet(name).then((value) => {
      if (v !== view || v.keys[name] !== key) return; // halaman sudah berganti: jawaban lama tidak menimpa
      const previous = v.data[name], was = v.status[name];
      v.data[name] = value; v.status[name] = "fresh"; delete v.errors[name];
      if (previous === undefined || JSON.stringify(previous) !== JSON.stringify(value)) paintUsing(v, name);
      else if (was === "stale") markBusy(v);
    }, (error) => {
      if (v !== view || v.keys[name] !== key) return;
      if (v.data[name] === undefined) { v.errors[name] = error; paintUsing(v, name); }
      else { v.status[name] = "fresh"; markBusy(v); if (!v.warned) { v.warned = true; toast("Data terbaru belum bisa dimuat. Menampilkan data terakhir.", true); } }
    });
  }

  const env = {
    api, user, filters, memo, context,
    patchCache,
    /** Setelah data berubah di server: tandai usang, terapkan perubahan lokal, muat ulang bagian yang terdampak. */
    mutated(names, { patch } = {}) {
      patch?.();
      invalidate(names);
      if (view) { acquire(view); paintAll(view, true); }
    },
    repaint(ids) { if (!view) return; (ids || Object.keys(view.screen.blocks)).forEach((id) => paintBlock(view, id, true)); },
    refresh() { if (view) { acquire(view); paintAll(view, true); } },
    async profileSaved() {
      const next = await context.reloadStore();
      setStore(next, true);
    },
  };

  function show(route) {
    const screen = screens[route](env);
    const names = [...new Set(Object.values(screen.blocks).flatMap((b) => b.uses || []))];
    view = { route, screen, names, data: {}, status: {}, errors: {}, keys: {}, warned: false };
    setActive(route);
    viewEl.innerHTML = screen.template(slot);
    viewEl.classList.remove("enter"); void viewEl.offsetWidth; viewEl.classList.add("enter");
    window.scrollTo(0, 0);
    acquire(view);
    paintAll(view, true);
  }
  function go(route) {
    if (!alive) return;
    if (!ownerRoutes.includes(route)) route = "dashboard";
    if (view?.route === route) { setActive(route); return; }
    show(route);
    if (route === "dashboard") idlePrefetch();
  }
  function setStore(next, force = false) {
    const before = stateOf().kind;
    const changed = force || next.active_until !== store.active_until || next.whatsapp !== store.whatsapp || next.name !== store.name || next.slug !== store.slug;
    store = next;
    if (brandEl) brandEl.textContent = store.name;
    renderBanner();
    if (view && (changed || before !== stateOf().kind)) paintAll(view, true);
  }
  let prefetched = false;
  function idlePrefetch() {
    if (prefetched || navigator.connection?.saveData) return;
    prefetched = true;
    const run = () => { if (alive) for (const name of ["stock", "sales"]) { const key = sets[name].key(); if (!cache.has(key)) fetchSet(name).catch(() => {}); } };
    (window.requestIdleCallback || ((fn) => setTimeout(fn, 900)))(run, { timeout: 2500 });
  }

  return {
    go,
    setStore,
    revalidate() { if (alive && view) acquire(view); },
    get route() { return view?.route; },
    get userId() { return user.id; },
    get storeId() { return store.id; },
    alive: () => alive && shell.isConnected,
    destroy() { alive = false; view = null; },
  };
}

function showCatalogLink(store, canWrite) {
  if (!canWrite) { toast("Katalog dijeda sampai langganan diperpanjang.", true); return; }
  if (!store.whatsapp) { location.hash = "profil"; toast("Isi nomor WhatsApp toko dulu.", true); return; }
  const url = catalogLink(store.slug);
  const modal = dialog("Bagikan katalog", `<p>Bagikan tautan ini supaya pembeli bisa melihat produk yang ditampilkan.</p>
    ${field("Tautan katalog", "catalog-url", input("catalog-url", `readonly value="${esc(url)}"`))}
    <div class="actions">${button("Salin tautan", "data-copy")}<a class="button ghost" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Buka katalog</a>${button("Tutup", "data-close", "ghost")}</div>`);
  bindButtons(modal, "data-copy", async () => {
    try { await navigator.clipboard.writeText(url); toast("Tautan disalin."); }
    catch { modal.querySelector("#catalog-url").select(); toast("Tautan dipilih. Salin dari kolom ini."); }
  });
}

/* ——— Halaman ——— */
const screens = {
  dashboard(env) {
    const { filters } = env;
    const startSale = () => { filters.sale = { mode: "create" }; location.hash = "penjualan"; };
    return {
      template: (s) => `${s("head")}${s("metrics", "summary")}${s("setup")}<div class="columns">${s("sold")}${s("stock")}</div>`,
      blocks: {
        head: { uses: ["dashboard", "products"], wait: false,
          html: ({ dashboard, products, canWrite }) => {
            const current = products?.filter((p) => !p.archived) || [];
            return heading("Jualan hari ini", saleDate(dashboard?.today || today()) + " · WIB",
              (canWrite && current.length ? button("Catat penjualan", "data-new-sale", "twin-fab") : "") + button("Bagikan katalog", "data-catalog"));
          },
          bind: (el) => bindButtons(el, "data-new-sale", startSale) },
        metrics: { uses: ["dashboard", "products"], wait: false,
          html: ({ dashboard, products }) => {
            const current = products?.filter((p) => !p.archived);
            const value = (v) => v === undefined ? skelLine(70) : v;
            return `<div class="metric metric-main"><span class="caption">Omzet hari ini</span><p class="metric-value">${value(dashboard && money(dashboard.revenue))}</p></div>
              <div class="metric"><span class="caption">Catatan hari ini</span><p class="metric-value">${value(dashboard && esc(dashboard.transactions))}</p></div>
              <div class="metric"><span class="caption">Produk aktif</span><p class="metric-value">${value(current && current.length)}</p></div>`;
          } },
        setup: { uses: ["products"], wait: false,
          html: ({ products, canWrite }) => {
            const current = products?.filter((p) => !p.archived);
            if (!current || !canWrite || (current.length && current.some((p) => p.balance > 0))) return "";
            return `<section class="panel callout"><h2>${current.length ? "Isi stok produk" : "Siapkan lapakmu"}</h2><p>${current.length ? "Masukkan stok awal agar produk siap dijual." : "Tambahkan produk pertama beserta harga dan satuannya."}</p>${link(current.length ? "#stok" : "#produk", current.length ? "Isi stok" : "Tambah produk")}</section>`;
          } },
        sold: { uses: ["dashboard"], skeleton: () => `<section class="panel"><h2>Terjual hari ini</h2>${skelList(3)}</section>`,
          html: ({ dashboard }) => `<section class="panel"><h2>Terjual hari ini</h2>
            ${dashboard.sold.length ? `<ul class="list">${dashboard.sold.map((p) => `<li><span>${esc(p.name)}</span><span><strong>${esc(p.quantity)}</strong> ${esc(p.unit)}</span></li>`).join("")}</ul>` : empty("Belum ada penjualan hari ini.")}</section>` },
        stock: { uses: ["products"], skeleton: () => `<section class="panel"><h2>Sisa stok</h2>${skelList(4)}</section>`,
          html: ({ products }) => {
            const current = products.filter((p) => !p.archived);
            return `<section class="panel"><h2>Sisa stok</h2>
              ${current.length ? `<ul class="list">${current.slice(0, 8).map((p) => `<li><span>${esc(productName(p))}</span><span>${p.balance ? `<strong>${p.balance}</strong> ${esc(p.unit)}` : '<span class="pill warn">Habis</span>'}</span></li>`).join("")}</ul>` : empty("Tambahkan produk agar bisa mencatat stok.")}
              ${link(current.length ? "#stok" : "#produk", current.length ? "Lihat semua stok" : "Buka Produk", "ghost small space")}
            </section>`;
          } },
        fab: { uses: ["products"], wait: false,
          html: ({ products, canWrite }) => canWrite && products?.some((p) => !p.archived) ? fab("Catat penjualan", "data-new-sale") : "",
          bind: (el) => bindButtons(el, "data-new-sale", startSale) },
      },
    };
  },

  produk(env) {
    const { api, user, filters } = env;
    const openDialog = (products, id) => productDialog(api, user, products.find((p) => p.id === id), (info) => {
      filters.archived = false;
      env.mutated(["products", "dashboard", "stock"], {
        patch: info.id ? () => env.patchCache("products", (list) => list.map((p) => p.id === info.id ? { ...p, ...info.fields } : p)) : null,
      });
    });
    return {
      template: (s) => `${s("head")}${s("toggle", "actions")}${s("list")}`,
      blocks: {
        head: { uses: ["products"], wait: false,
          html: ({ canWrite }) => heading("Produk", "Atur produk yang dijual dan ditampilkan di katalog.", canWrite ? button("Tambah produk", "data-product=new", "twin-fab") : ""),
          bind: (el, d) => bindButtons(el, "data-product", () => openDialog(d.products || [], "new")) },
        toggle: { uses: [], wait: false,
          html: () => button("Aktif", 'data-archived="false" aria-pressed="' + !filters.archived + '"', filters.archived ? "ghost" : "secondary") +
            button("Arsip", 'data-archived="true" aria-pressed="' + filters.archived + '"', filters.archived ? "secondary" : "ghost"),
          bind: (el) => bindButtons(el, "data-archived", (value) => { filters.archived = value === "true"; env.repaint(["toggle", "list"]); }) },
        list: { uses: ["products"], skeleton: () => skelCards(3),
          html: ({ products, canWrite }) => {
            const visible = products.filter((p) => p.archived === filters.archived);
            return `<div class="cards">${visible.map((p) => `<article class="product-card">
              <div class="product-media"><b aria-hidden="true">${esc(Array.from(p.name.trim())[0] || "J")}</b>${p.photo_path ? `<img class="tile-image" alt="Foto ${esc(productName(p))}" data-photo="${esc(p.photo_path)}" hidden loading="lazy">` : ""}</div>
              <div class="product-body">
              <span class="pill ${p.listed ? "ok" : ""}">${p.archived ? "Diarsipkan" : p.listed ? "Tampil di katalog" : "Disembunyikan"}</span>
              <h2>${esc(productName(p))}</h2>
              <div class="product-stats"><strong class="price">${money(p.price)} / ${esc(p.unit)}</strong><span class="stock-count${p.balance ? "" : " out"}">${p.balance} ${esc(p.unit)}</span></div>
              ${canWrite && !p.archived ? `<div class="actions">${button("Edit", `data-product="${p.id}"`, "secondary small")}${button("Arsipkan", `data-archive="${p.id}"`, "ghost small")}</div>` : ""}
              </div></article>`).join("") || empty(filters.archived ? "Belum ada produk diarsipkan." : "Belum ada produk. Tambahkan produk pertama.")}</div>`;
          },
          bind: (el, d) => {
            bindButtons(el, "data-product", (id) => openDialog(d.products, id));
            bindButtons(el, "data-archive", (id) => {
              const p = d.products.find((item) => item.id === id);
              if (!p) return;
              dialog("Arsipkan produk", `<p>${esc(productName(p))} akan hilang dari pilihan penjualan dan katalog. Riwayat tetap tersimpan.${p.balance ? " Produk ini masih memiliki " + p.balance + " " + esc(p.unit) + "." : ""}</p>
                <form><div class="actions"><button type="submit" class="button danger" data-busy="Mengarsipkan…">Arsipkan</button>${button("Kembali", "data-close", "ghost")}</div></form>`,
              async (_form, modal) => {
                await api.rpc("archive_product", { p_id: id });
                modal.close(); toast("Produk diarsipkan.");
                env.mutated(["products", "dashboard", "stock"], {
                  patch: () => env.patchCache("products", (list) => list.map((x) => x.id === id ? { ...x, archived: true } : x)),
                });
              });
            });
            loadPhotos(api, el.querySelectorAll("[data-photo]"), (img) => img.dataset.photo);
          } },
        fab: { uses: [], wait: false,
          html: ({ canWrite }) => canWrite ? fab("Tambah produk", "data-product=new") : "",
          bind: (el) => bindButtons(el, "data-product", () => openDialog([], "new")) },
      },
    };
  },

  stok(env) {
    const { api, filters, memo } = env;
    const reasons = { in: "Stok masuk", damaged: "Barang rusak", discarded: "Barang dibuang", "correct-up": "Koreksi tambah", "correct-down": "Koreksi kurang" };
    return {
      template: (s) => `${s("head")}<div class="columns stock-columns">${s("inventory")}${s("form", "form-first")}</div>${s("history")}`,
      blocks: {
        head: { uses: [], wait: false, html: () => heading("Stok", "Kelola persediaan dan lihat 30 perubahan terakhir.") },
        inventory: { uses: ["products"], skeleton: () => `<section class="panel"><h2>Persediaan</h2>${skelList(4)}</section>`,
          html: ({ products }) => {
            const current = products.filter((p) => !p.archived);
            return `<section class="panel"><h2>Persediaan</h2>
              ${current.length ? `<ul class="list">${current.map((p) => `<li><span>${esc(productName(p))}</span><span>${p.balance ? `<strong>${p.balance}</strong> ${esc(p.unit)}` : `<span class="pill warn">Habis</span>`}</span></li>`).join("")}</ul>` : empty("Tambahkan produk sebelum mengatur stok.")}</section>`;
          } },
        form: { uses: ["products"], skeleton: () => `<section class="panel"><h2>Ubah stok</h2>${skelPanel(4)}</section>`,
          html: ({ products, canWrite }) => {
            const current = products.filter((p) => !p.archived);
            const chosen = current.find((p) => p.id === filters.stockProduct);
            return `<section class="panel" id="stock-panel"><h2>Ubah stok</h2>
              ${current.length && canWrite ? `<form id="stock-form" class="form-stack">
                ${field("Produk", "stock-product", `<select name="stock-product" id="stock-product" required><option value="">Pilih produk</option>${current.map((p) =>
                  `<option value="${p.id}" ${selected(p.id === chosen?.id)}>${esc(productName(p))} · ${p.balance} ${esc(p.unit)}</option>`).join("")}</select>`)}
                ${field("Jenis perubahan", "stock-change", `<select name="stock-change" id="stock-change">
                  <option value="in">Stok masuk</option><option value="damaged">Barang rusak</option><option value="discarded">Barang dibuang</option>
                  <option value="correct-up">Koreksi tambah</option><option value="correct-down">Koreksi kurang</option></select>`)}
                ${field("Jumlah", "stock-quantity", input("stock-quantity", 'type="number" inputmode="numeric" min="1" max="10000000" step="1" required'))}
                ${field("Catatan (wajib untuk koreksi)", "stock-note", input("stock-note", 'maxlength="140" placeholder="Misalnya: selisih hitung fisik"'))}
                <div class="form-actions"><button type="submit" class="button" data-busy="Menyimpan…">Simpan perubahan</button></div>
              </form>` : empty(canWrite ? "Belum ada produk aktif." : "Perpanjang langganan untuk mengubah stok.")}</section>`;
          },
          bind: (el, d) => {
            const form = el.querySelector("#stock-form");
            if (!form) return;
            submitForm(form, async (data) => {
              const kind = data.get("stock-change");
              const note = String(data.get("stock-note")).trim();
              const add = kind === "in" || kind === "correct-up";
              if (kind.startsWith("correct-") && note.length < 2) throw new Error("Isi alasan koreksi stok.");
              memo.stockRequest ??= freshRequest();
              const productId = data.get("stock-product");
              const delta = (add ? 1 : -1) * Number(data.get("stock-quantity"));
              const reason = reasons[kind] + (note ? " · " + note : "");
              await api.rpc("adjust_stock", { p_request: memo.stockRequest, p_id: productId, p_delta: delta, p_reason: reason });
              memo.stockRequest = null;
              filters.stockProduct = productId;
              toast("Stok diperbarui.");
              env.mutated(["products", "dashboard", "stock"], { patch: () => {
                env.patchCache("products", (list) => list.map((p) => p.id === productId ? { ...p, balance: p.balance + delta } : p));
                env.patchCache("stock", (list) => [{ id: "baru-" + Date.now(), product_id: productId, delta, reason, created_at: new Date().toISOString() }, ...list].slice(0, 30));
              } });
            });
          } },
        history: { uses: ["stock", "products"], skeleton: () => `<section class="panel"><h2>Riwayat stok</h2>${skelList(4)}</section>`,
          html: ({ stock, products }) => {
            const productMap = new Map(products.map((p) => [p.id, p]));
            return `<section class="panel"><h2>Riwayat stok</h2>
              ${stock.length ? `<ul class="list">${stock.map((m) => {
                const p = productMap.get(m.product_id);
                return `<li><span><strong>${p ? esc(productName(p)) : "Produk"}</strong><br><small class="hint">${esc(m.reason)} · ${timestamp(m.created_at)}</small></span><span class="delta ${m.delta > 0 ? "up" : "down"}">${m.delta > 0 ? "+" : ""}${m.delta} ${esc(p?.unit)}</span></li>`;
              }).join("")}</ul>` : empty("Belum ada perubahan stok.")}</section>`;
          } },
        fab: { uses: ["products"], wait: false,
          html: ({ products, canWrite }) => canWrite && products?.some((p) => !p.archived) ? fab("Ubah stok", "data-jump-stock", "stock") : "",
          bind: (el) => {
            bindButtons(el, "data-jump-stock", () => {
              const target = document.querySelector("#stock-product");
              document.querySelector("#stock-panel")?.scrollIntoView({ block: "start", behavior: "smooth" });
              setTimeout(() => target?.focus({ preventScroll: true }), 250);
            });
            // Tombol hanya perlu muncul saat formulir ubah stok sedang tidak terlihat.
            const panel = document.querySelector("#stock-panel"), button = el.querySelector(".fab");
            if (panel && button && "IntersectionObserver" in window) {
              const seen = new IntersectionObserver(([entry]) => { button.hidden = entry.intersectionRatio > 0.35; }, { threshold: [0, .35, 1] });
              seen.observe(panel);
            }
          } },
      },
    };
  },

  penjualan(env) {
    const { api, filters } = env;
    const start = () => { filters.sale = { mode: "create" }; env.repaint(["head", "editor", "fab"]); document.querySelector("#sale-form")?.scrollIntoView({ block: "start" }); };
    return {
      template: (s) => `${s("head")}${s("editor")}<section class="panel flow"><div class="heading"><h2>Riwayat penjualan</h2>${s("filter")}</div>${s("list")}</section>`,
      blocks: {
        head: { uses: ["products"], wait: false,
          html: ({ products, canWrite }) => {
            const canAdd = products?.some((p) => !p.archived) && canWrite;
            return heading("Penjualan", "Catat transaksi dan periksa riwayat penjualan.", canAdd && !(canWrite && filters.sale) ? button("Catat penjualan", "data-new", "twin-fab") : "");
          },
          bind: (el) => bindButtons(el, "data-new", start) },
        editor: { uses: ["products"], wait: false,
          html: ({ products, canWrite }) => {
            const draft = canWrite ? filters.sale : null;
            if (draft && products) return saleEditor(draft);
            if (draft) return `<section class="panel">${skelPanel(4)}</section>`;
            return products && !products.some((p) => !p.archived) && canWrite ? `<section class="panel">${empty("Tambahkan produk sebelum mencatat penjualan.")}${link("#produk", "Buka Produk", "ghost small")}</section>` : "";
          },
          bind: (el, d) => {
            bindButtons(el, "data-close-sale", () => { filters.sale = null; env.repaint(["head", "editor", "fab"]); });
            const draft = d.canWrite ? filters.sale : null;
            if (draft && d.products) bindSaleEditor(el, api, draft, d.products, filters, env);
          } },
        filter: { uses: [], wait: false,
          html: () => `<form id="sales-filter" class="actions">
            <label class="hint" for="sales-date">Tanggal</label><input id="sales-date" name="sales-date" type="date" value="${esc(filters.salesDate)}" max="${today()}">
            <button type="submit" class="button secondary small" data-busy="Menerapkan…">Terapkan</button>${filters.salesDate ? button("Semua tanggal", "data-clear", "ghost small") : ""}
          </form>`,
          bind: (el) => {
            bindButtons(el, "data-clear", () => { filters.salesDate = ""; filters.salesPage = 0; filters.sale = null; env.refresh(); });
            submitForm(el.querySelector("#sales-filter"), (form) => {
              filters.salesDate = form.get("sales-date"); filters.salesPage = 0; filters.sale = null; env.refresh();
            });
          } },
        list: { uses: ["sales", "products"], skeleton: () => skelCards(3),
          html: ({ sales }) => `<div class="cards">${sales.map((s) => `<article class="sale-card">
            <span class="pill ${s.status === "canceled" ? "bad" : "ok"}">${s.status === "canceled" ? "Dibatalkan" : s.kind === "recap" ? "Rekap" : "Transaksi langsung"}</span>
            <h3 class="space">${money(s.total)}</h3><p class="hint">${saleDate(s.sold_on)} · #${s.id.slice(0, 8)}</p>
            <div class="actions">${button("Lihat detail", `data-sale="${s.id}" data-busy="Membuka…"`, "ghost small")}</div>
          </article>`).join("") || empty("Tidak ada penjualan pada pilihan tanggal ini.")}</div>
          ${previousNext(filters.salesPage, sales.length, "sales-page")}`,
          bind: (el, d) => {
            bindButtons(el, "data-sales-page", (page) => { filters.salesPage = Number(page); filters.sale = null; env.refresh(); });
            bindButtons(el, "data-sale", async (id) => {
              const saved = d.sales.find((s) => s.id === id);
              if (!saved) return;
              const [lines, audit] = await Promise.all([
                dataOf(api.table("sale_lines").select("*").eq("sale_id", id).order("id")),
                dataOf(api.table("sale_audit").select("*").eq("sale_id", id).order("id", { ascending: false }).limit(30)),
              ]);
              showSaleDetails({ api, saved, lines, audit, filters, canWrite: d.canWrite, env });
            });
          } },
        fab: { uses: ["products"], wait: false,
          html: ({ products, canWrite }) => products?.some((p) => !p.archived) && canWrite && !filters.sale ? fab("Catat penjualan", "data-new") : "",
          bind: (el) => bindButtons(el, "data-new", start) },
      },
    };
  },

  profil(env) {
    let last;
    return {
      template: (s) => s("main"),
      blocks: { main: { uses: [], wait: false,
        html: ({ store, canWrite }) => {
          last = shopProfile({ api: env.api, user: env.user, store, canWrite, installButton: env.context.installButton, render: () => env.profileSaved() });
          return last.html;
        },
        bind: (el) => last.bind?.(el) } },
    };
  },

  langganan(env) {
    const { api, user, filters } = env;
    let uploaded;
    return {
      template: (s) => `${s("head")}<div class="columns">${s("access")}${s("pay")}</div><section class="panel flow"><h2>Riwayat pengajuan</h2>${s("history")}</section>`,
      blocks: {
        head: { uses: [], wait: false, html: () => heading("Langganan", "Satu paket Rp25.000 untuk 30 hari.", link("#profil", "Profil toko", "ghost")) },
        access: { uses: ["payinfo", "paystate"], wait: false,
          html: ({ payinfo, paystate, store, state }) => {
            const approved = paystate?.[1];
            const label = state.kind === "active" ? (approved ? (approved.length ? "Langganan aktif" : "Uji coba") : "…") : state.kind === "grace" ? "Masa tambahan" : "Dijeda";
            return `<section class="panel"><h2>Masa aktif</h2><p><span class="pill">${label}</span></p><p>Aktif sampai <strong>${timestamp(store.active_until)}</strong></p>
              <p class="hint">Batas tambahan 3 hari sampai ${timestamp(state.grace)}.</p>
              <h3>Petunjuk pembayaran</h3>
              ${payinfo === undefined ? skelPanel(3) : `<p class="payment-note">${esc(payinfo?.instructions || "Petunjuk pembayaran belum diisi oleh tim JajanPintar.")}</p>
              ${payinfo?.qris_path ? button("Lihat QRIS", "data-qris", "secondary small") : ""}`}
              <p class="hint mb0 space">Pembayaran yang disetujui menambah masa aktif 30 hari.</p></section>`;
          },
          bind: (el, d) => bindButtons(el, "data-qris", async () => {
            const url = await api.signed("jp-qris", d.payinfo.qris_path);
            dialog("QRIS JajanPintar", `<img class="qris-image" src="${esc(url)}" alt="Pindai kode QRIS JajanPintar">
              <p class="hint">Pastikan nominal pembayaran Rp25.000 dan unggah bukti setelah membayar.</p>
              <div class="actions"><a class="button ghost" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Buka gambar</a>${button("Tutup", "data-close")}</div>`);
          }) },
        pay: { uses: ["paystate"], skeleton: () => `<section class="panel"><h2>Ajukan pembayaran</h2>${skelPanel(4)}</section>`,
          html: ({ paystate }) => `<section class="panel"><h2>Ajukan pembayaran</h2>
            ${paystate[0] ? empty("Sudah ada pengajuan yang menunggu verifikasi.") : `<form id="payment-form" class="form-stack">
              ${field("Metode pembayaran", "method", '<select name="method" id="method"><option value="transfer">Transfer</option><option value="qris">QRIS</option></select>')}
              ${field("Referensi (opsional)", "reference", input("reference", 'maxlength="100" placeholder="Nomor transaksi atau nama pengirim"'))}
              ${field("Bukti pembayaran", "proof", input("proof", 'type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required'), false, "JPG, PNG, WebP, atau PDF. Maksimal 5 MB.")}
              <div class="form-actions"><button type="submit" class="button" data-busy="Mengirim…">Kirim bukti bayar</button></div>
            </form>`}</section>`,
          bind: (el) => {
            const form = el.querySelector("#payment-form");
            if (!form) return;
            submitForm(form, async (data) => {
              const file = data.get("proof");
              const identity = file.name + "|" + file.size + "|" + file.lastModified;
              if (uploaded?.identity !== identity) uploaded = { identity, path: await api.upload("jp-proofs", user.id, file) };
              await api.rpc("submit_payment", { p_proof: uploaded.path, p_method: data.get("method"), p_reference: data.get("reference") });
              filters.paymentPage = 0;
              toast("Bukti diterima untuk diverifikasi.");
              env.mutated(["payments", "paystate"]);
            });
          } },
        history: { uses: ["payments"], skeleton: () => skelCards(2),
          html: ({ payments }) => `<div class="cards">${payments.map((p) => paymentCard(p)).join("") || empty("Belum ada pengajuan.")}</div>
            ${previousNext(filters.paymentPage, payments.length, "payment-page")}`,
          bind: (el) => {
            bindButtons(el, "data-proof", (path) => showProof(api, path));
            bindButtons(el, "data-payment-page", (page) => { filters.paymentPage = Number(page); env.refresh(); });
          } },
      },
    };
  },
};

/* ——— Formulir dan dialog ——— */
function productDialog(api, user, p, onSaved) {
  let upload;
  const isNew = !p;
  dialog(p ? "Edit produk" : "Tambah produk", `<form class="form-grid">
    ${field("Nama produk", "product-name", input("product-name", `required maxlength="100" value="${esc(p?.name)}" autocomplete="off"`))}
    ${field("Varian (opsional)", "variant", input("variant", `maxlength="80" value="${esc(p?.variant)}" autocomplete="off"`))}
    ${field("Satuan", "unit", input("unit", `required maxlength="24" placeholder="paket atau buah" value="${esc(p?.unit)}" autocomplete="off"`))}
    ${field("Harga standar (Rp)", "price", input("price", `type="number" inputmode="numeric" min="0" max="100000000" step="1" required value="${esc(p?.price)}"`))}
    ${field(p?.photo_path ? "Ganti foto (opsional)" : "Foto (opsional)", "photo", input("photo", 'type="file" accept="image/jpeg,image/png,image/webp"'), true, "JPG, PNG, atau WebP. Maksimal 3 MB.")}
    <div class="inline-field full"><input type="checkbox" id="listed" name="listed" ${checked(p?.listed)}><label for="listed">Tampilkan di katalog</label></div>
    ${p?.photo_path ? '<div class="inline-field full"><input type="checkbox" id="remove-photo" name="remove-photo"><label for="remove-photo">Hapus foto saat ini</label></div>' : ""}
    <div class="actions full dialog-actions"><button type="submit" class="button" data-busy="Menyimpan…">Simpan produk</button>${button("Batal", "data-close", "ghost")}</div>
  </form>`, async (form, modal) => {
    const file = form.get("photo");
    let photo = form.has("remove-photo") ? null : p?.photo_path ?? null;
    if (file?.size) {
      const identity = file.name + "|" + file.size + "|" + file.lastModified;
      if (upload?.identity !== identity) upload = { identity, path: await api.upload("jp-photos", user.id, file) };
      photo = upload.path;
    }
    const fields = { name: form.get("product-name"), variant: form.get("variant"), unit: form.get("unit"), price: Number(form.get("price")), listed: form.has("listed"), photo_path: photo };
    await api.rpc("save_product", {
      p_id: p?.id ?? null, p_name: fields.name, p_variant: fields.variant,
      p_unit: fields.unit, p_price: fields.price, p_listed: fields.listed, p_photo: fields.photo_path,
    });
    modal.close(); toast("Produk disimpan.");
    onSaved({ id: isNew ? null : p.id, fields });
  });
}

function saleEditor(draft) {
  const editing = draft.mode === "edit";
  const title = editing ? "Koreksi penjualan" : "Catat penjualan";
  return `<section class="panel"><h2>${title}</h2>
    <form id="sale-form" class="form-stack">
      <div class="form-grid">
        <fieldset class="mode-choice"><legend>Cara mencatat</legend>
          <label><input type="radio" name="kind" value="direct" ${checked(draft.sale?.kind !== "recap")}> Transaksi</label>
          <label><input type="radio" name="kind" value="recap" ${checked(draft.sale?.kind === "recap")}> Rekap</label>
        </fieldset>
        ${field("Tanggal jual (WIB)", "sold-on", input("sold-on", `type="date" min="2000-01-01" max="${today()}" value="${esc(draft.sale?.sold_on || today())}" required`))}
      </div>
      <p class="hint mb0" id="recap-copy" hidden>Masukkan hanya penjualan yang belum dicatat. Jika harga berbeda, buat baris terpisah.</p>
      <div id="sale-lines" class="form-stack"></div>
      <div>${button("Tambah baris produk", "data-add-line", "ghost small")}</div>
      <div id="sale-check" class="hint sale-warning" aria-live="polite"></div>
      <div class="sale-total"><span>Total penjualan</span><span id="sale-total">${money(0)}</span></div>
      ${editing ? field("Alasan koreksi", "sale-reason", input("sale-reason", 'required minlength="2" maxlength="200"')) : ""}
      <div class="actions sale-actions"><button type="submit" class="button" data-busy="Menyimpan…">${editing ? "Simpan koreksi" : "Simpan penjualan"}</button>
        ${button("Batal", "data-close-sale", "ghost")}</div>
    </form></section>`;
}

function bindSaleEditor(node, api, draft, products, filters, env) {
  const form = node.querySelector("#sale-form");
  const container = form.querySelector("#sale-lines");
  draft.request ??= draft.sale?.id ?? freshRequest(); // sama saat dicoba ulang setelah gagal
  const productMap = new Map(products.map((p) => [p.id, p]));
  const original = new Map();
  for (const l of draft.lines || []) original.set(l.product_id, (original.get(l.product_id) || 0) + l.quantity);
  let ordinal = 0;
  const current = () => Array.from(container.querySelectorAll(".sale-line"));
  const read = () => current().map((r) => ({
    product_id: r.querySelector("select").value,
    quantity: Number(r.querySelector("[data-quantity]").value),
    price: Number(r.querySelector("[data-price]").value),
  }));
  function update() {
    const lines = read();
    const requested = new Map();
    let total = 0;
    for (const l of lines) {
      total += l.quantity * l.price;
      if (l.product_id) requested.set(l.product_id, (requested.get(l.product_id) || 0) + l.quantity);
    }
    const issues = [];
    for (const [id, units] of requested) {
      const p = productMap.get(id);
      if (!p) continue;
      const available = p.balance + (original.get(id) || 0);
      if (units > available || (p.archived && units > (original.get(id) || 0))) issues.push(productName(p) + " tersisa " + available + " " + p.unit);
    }
    form.querySelector("#sale-total").textContent = money(total);
    form.querySelector("#recap-copy").hidden = form.elements.kind.value !== "recap";
    form.querySelector("#sale-check").textContent = issues.length ? issues.join(". ") + "." : "";
    current().forEach((r) => { r.querySelector("[data-remove]").disabled = lines.length === 1; });
    form.querySelector("[data-add-line]").disabled = lines.length >= 100;
  }
  function addLine(line = {}) {
    const id = ++ordinal;
    const choices = products.filter((p) => !p.archived || p.id === line.product_id);
    const row = document.createElement("div");
    row.className = "sale-line";
    row.innerHTML = `<label class="field pick" for="product-${id}"><span>Produk</span><select id="product-${id}" required>
      <option value="">Pilih produk</option>${choices.map((p) => `<option value="${p.id}" ${selected(p.id === line.product_id)}>${esc(productName(p))} · ${p.balance} ${esc(p.unit)}${p.archived ? " (arsip)" : ""}</option>`).join("")}</select></label>
      <label class="field" for="quantity-${id}"><span>Jumlah</span><input id="quantity-${id}" data-quantity type="number" min="1" max="10000" step="1" inputmode="numeric" value="${esc(line.quantity ?? 1)}" required></label>
      <label class="field" for="price-${id}"><span>Harga per unit</span><input id="price-${id}" data-price type="number" min="0" max="100000000" step="1" inputmode="numeric" value="${esc(line.price ?? "")}" required></label>
      <button type="button" class="button danger small remove" data-remove>Hapus</button>`;
    row.querySelector("select").addEventListener("change", (event) => {
      row.querySelector("[data-price]").value = productMap.get(event.target.value)?.price ?? "";
      update();
    });
    row.querySelector("[data-remove]").addEventListener("click", () => { if (current().length > 1) row.remove(); update(); });
    container.append(row);
    update();
    return row;
  }
  for (const line of draft.lines?.length ? draft.lines : [{}]) addLine(line);
  form.querySelector("[data-add-line]").addEventListener("click", () => addLine().querySelector("select").focus());
  form.addEventListener("input", update);
  submitForm(form, async (data) => {
    const lines = read();
    await api.rpc("write_sale", {
      p_id: draft.request, p_mode: draft.mode, p_date: data.get("sold-on"), p_kind: data.get("kind"), p_lines: lines,
      p_reason: data.get("sale-reason") ?? "", p_version: draft.sale?.version ?? null,
    });
    const created = draft.mode === "create";
    filters.sale = null;
    filters.salesDate = data.get("sold-on");
    filters.salesPage = 0;
    toast(draft.mode === "edit" ? "Koreksi tersimpan." : "Penjualan tersimpan.");
    env.mutated(["products", "dashboard", "stock", "sales"], {
      patch: created ? () => env.patchCache("products", (list) => list.map((p) => {
        const sold = lines.filter((l) => l.product_id === p.id).reduce((sum, l) => sum + l.quantity, 0);
        return sold ? { ...p, balance: p.balance - sold } : p;
      })) : null,
    });
  });
}

function showSaleDetails({ api, saved, lines, audit, filters, canWrite, env }) {
  const canChange = canWrite && saved.status === "recorded";
  const modal = dialog("Detail penjualan", `<p>${saleDate(saved.sold_on)} · #${saved.id.slice(0, 8)} · ${saved.status === "canceled" ? "Dibatalkan" : saved.kind === "recap" ? "Rekap" : "Langsung"}</p>
    <ul class="list">${lines.map((l) => `<li><span>${esc(l.product_name)}<br><small>${l.quantity} ${esc(l.unit)} × ${money(l.price)}</small></span><strong>${money(l.quantity * l.price)}</strong></li>`).join("")}</ul>
    <p class="sale-total"><span>Total tercatat</span><span>${money(saved.total)}</span></p>
    ${audit.length ? `<details><summary>Riwayat koreksi</summary><ul class="list">${audit.map((a) => `<li><div>
      <strong>${a.action === "cancel" ? "Pembatalan" : "Koreksi"}</strong> · <small>${timestamp(a.created_at)}</small><br>
      ${esc(a.reason)}<br><small>Tanggal lama ${saleDate(a.previous.sale.sold_on)} · Total lama ${money(a.previous.sale.total)}</small>
      <ul>${a.previous.lines.map((p) => `<li>${esc(p.product_name)} · ${p.quantity} ${esc(p.unit)} × ${money(p.price)}</li>`).join("")}</ul>
    </div></li>`).join("")}</ul></details>` : ""}
    <div class="actions dialog-actions">${canChange ? button("Koreksi", "data-edit") + button("Batalkan transaksi", "data-cancel", "danger") : ""}${button("Tutup", "data-close", "ghost")}</div>`);
  bindButtons(modal, "data-edit", () => {
    filters.sale = { mode: "edit", sale: saved, lines };
    modal.close(); env.repaint(["head", "editor", "fab"]);
    document.querySelector("#sale-form")?.scrollIntoView({ block: "start" });
  });
  bindButtons(modal, "data-cancel", () => {
    modal.close();
    dialog("Batalkan penjualan", `<p>Stok dikembalikan dan nilai penjualan dikeluarkan dari omzet.</p>
      <form class="form-stack">${field("Alasan pembatalan", "cancel-reason", input("cancel-reason", 'required minlength="2" maxlength="200"'))}
      <div class="actions dialog-actions"><button type="submit" class="button danger" data-busy="Membatalkan…">Batalkan transaksi</button>${button("Kembali", "data-close", "ghost")}</div></form>`,
    async (form, d) => {
      await api.rpc("write_sale", { p_id: saved.id, p_mode: "cancel", p_date: null, p_kind: null, p_lines: [],
        p_reason: form.get("cancel-reason"), p_version: saved.version });
      d.close(); toast("Penjualan dibatalkan.");
      env.mutated(["products", "dashboard", "stock", "sales"]);
    });
  });
}
