import {landing,directory,customerProfile,siteRoot} from "./portal.js";
import {catalog} from "./catalog.js";
import {
  app, esc, brand, toast, heading, dataOf, friendlyError, field, button, input, submitForm,
  bindButtons, productName, money, empty, whatsappUrl, dialog,
} from "./ui.js";
import { renderOwner, showOwnerNavigation } from "./owner.js";
import { loadPhotos, paymentCard, showProof } from "./media.js";

let installPrompt;
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener("appinstalled", () => {
  installPrompt = undefined;
  document.querySelectorAll("[data-install]").forEach((node) => { node.hidden = true; });
});
if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("./sw.js").catch((error) => console.warn("PWA:", error.message));
}

async function install() {
  if (!installPrompt) {
    dialog("Pasang JajanPintar", `<p>Di Chrome Android, buka menu Chrome, pilih <strong>Instal</strong> atau <strong>Instal dan buat pintasan</strong>, lalu ikuti petunjuknya.</p><div class="actions">${button("Tutup", "data-close")}</div>`);
    return;
  }
  const prompt = installPrompt;
  installPrompt = undefined;
  await prompt.prompt();
}
const installButton = () => standalone() ? "" : button("Instal", 'data-install', "secondary install");
const config = window.JAJANPINTAR_CONFIG;
function validConfig(value) {
  if (!value || !/^https?:\/\//.test(value.supabaseUrl) || value.supabaseUrl.includes("PROJECT_REF")) return false;
  if (value.supabaseKey?.startsWith("sb_publishable_")) return !value.supabaseKey.includes("GANTI");
  try {
    const payload = value.supabaseKey.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(payload)).role === "anon";
  } catch { return false; }
}
if (!validConfig(config) || !window.supabase) {
  const fallback = () => {
    if (location.pathname === siteRoot.pathname && !["#masuk","#daftar"].includes(location.hash)) landing();
    else app.innerHTML = `<main class="welcome">${brand()}<section class="panel"><h1>Hubungkan Supabase</h1><p>Isi konfigurasi proyek di web/config.js untuk memakai akun dan katalog.</p><a href="${siteRoot}">Ke beranda</a></section></main>`;
  };
  fallback(); window.addEventListener("hashchange",fallback);
} else {
  start(window.supabase.createClient(config.supabaseUrl, config.supabaseKey)).catch((error) => {
    app.innerHTML = `<main class="welcome">${brand()}<section class="panel"><h1>JajanPintar belum terbuka</h1>
      <p>${esc(friendlyError(error))}</p><a class="button" href="./">Coba lagi</a></section></main>`;
  });
}

async function start(client) {
  const query = new URLSearchParams(location.search);
  const path = location.pathname.slice(siteRoot.pathname.length).replace(/^\/+|\/+$/g,"");
  const browse = path === "toko";
  const slug = query.get("toko") ?? (path && !browse && path !== "index.html" ? path.toLowerCase() : null);
  const api = {
    client,
    rpc: (name, args) => dataOf(client.rpc("jp_" + name, args)),
    table: (name) => client.from("jp_" + name),
    signed: async (bucket, path) => {
      const url = (await dataOf(client.storage.from(bucket).createSignedUrl(path, bucket === "jp-proofs" ? 180 : 300))).signedUrl;
      if (!/^https?:\/\//.test(url)) throw new Error("Tautan berkas tidak valid.");
      return url;
    },
    upload: async (bucket, uid, file, requestId) => {
      const extensions = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf" };
      const proof = bucket === "jp-proofs";
      const limit = proof ? 5 : 3;
      if (!file?.size || !extensions[file.type] || (!proof && file.type === "application/pdf"))
        throw new Error(proof ? "Pilih gambar JPG, PNG, WebP, atau PDF." : "Pilih foto JPG, PNG, atau WebP.");
      if (file.size > limit * 1048576) throw new Error("Ukuran berkas maksimal " + limit + " MB.");
      const path = uid + "/" + (requestId || crypto.randomUUID()) + "." + extensions[file.type];
      await dataOf(client.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false }));
      return path;
    },
  };
  if (slug !== null) {
    app.innerHTML = `<main class="wrap"><p role="status">Memuat katalog…</p></main>`;
    await catalog(api, slug);
    return;
  }
  if (browse || ["#masuk","#daftar","#pulihkan"].includes(location.hash)) {
    app.innerHTML = `<main class="wrap"><p role="status">Menyiapkan halaman…</p></main>`;
  }

  let session;
  let recovery = false;
  let generation = 0;
  let adminOffset = 0;
  let adminFilter = "pending";
  const ownerFilters = { salesDate: "", salesPage: 0, sale: null, stockProduct: "", archived: false, paymentPage: 0 };
  const baseUrl = siteRoot.href;
  const userFromSession = () => session?.user?.id ?? "";

  let accountCache;
  function refresh() {
    accountCache = undefined;
    return render();
  }
  function account(uid) {
    if (accountCache?.uid === uid && Date.now() < accountCache.until) return accountCache.promise;
    const entry = { uid, until: Date.now() + 30000 };
    const promise = Promise.all([dataOf(api.table("stores").select("*").maybeSingle()), api.rpc("is_admin")])
      .then(async ([store, admin]) => {
        if (admin || !store || browse) return {store, admin};
        const profile = await dataOf(api.table("shop_profiles").select("*").eq("store_id",store.id).maybeSingle());
        return {admin, store: {...store, profile, name:profile?.display_name || store.name, slug:profile?.alias || store.slug}};
      });
    entry.promise = promise;
    accountCache = entry;
    void promise.catch(() => { if (accountCache === entry) accountCache = undefined; });
    return promise;
  }

  async function render(navigation = false) {
    const current = ++generation;
    if (navigation && app.querySelector(".shell .bottom")) showOwnerNavigation(location.hash.slice(1));
    try {
      if (recovery) {
        showAuth("newpass"); return;
      }
      if (!session?.user) {
        if (location.hash === "#daftar") showAuth("signup");
        else if (location.hash === "#pulihkan") showAuth("reset");
        else if (location.hash === "#masuk" || browse) showAuth("login");
        else landing();
        return;
      }
      const {store, admin} = await account(userFromSession());
      if (current !== generation) return;
      if (admin) {
        if(location.hash === "#pembayaran") await showAdmin(); else await directory(api,true,logout);
      } else if (location.hash === "#pelanggan" && !store && session.user.user_metadata?.jp_role==="customer") {
        await customerProfile(api,session.user,logout,refresh,() => generation === current);
      } else if ((browse && store) || (!store && session.user.user_metadata?.jp_role==="customer")) {
        await directory(api,false,logout,"",0,!!store);
      } else if (!store) {
        showSetup();
      } else {
        const knownRoutes = ["dashboard", "produk", "stok", "penjualan", "profil", "langganan"];
        const route = location.hash.slice(1);
        await renderOwner({
          api, user: session.user, store, route: knownRoutes.includes(route) ? route : "dashboard",
          filters: ownerFilters, render: refresh, navigation, logout, install, installButton, valid: () => generation === current,
        });
      }
    } catch (error) {
      if (generation !== current) return;
      app.innerHTML = `<main class="welcome">${brand()}<section class="panel"><h1>Data belum termuat</h1>
        <p>${esc(friendlyError(error))}</p><div class="actions">${button("Coba lagi", "data-retry")}${button("Keluar", "data-logout", "ghost")}</div></section></main>`;
      bindButtons(app, "data-retry", refresh);
      bindButtons(app, "data-logout", logout);
    }
  }

  function showAuth(mode) {
    const signup = mode === "signup";
    const reset = mode === "reset";
    const newPass = mode === "newpass";
    const label = signup ? "Buat akun" : reset ? "Atur ulang kata sandi" : newPass ? "Buat kata sandi baru" : "Masuk ke JajanPintar";
    const primary = signup ? "Daftar" : reset ? "Kirim tautan" : newPass ? "Simpan kata sandi" : "Masuk";
    app.innerHTML = `<main class="welcome">${brand()}<section class="panel flow">${heading(label,
      signup ? "Pilih cara kamu memakai JajanPintar." : reset ? "Kami akan mengirim tautan pemulihan lewat email." : "")}
      <form id="auth" class="form-stack">
        ${signup ? field("Daftar sebagai","role",`<select id="role" name="role"><option value="customer">Pelanggan · mencari jajanan</option><option value="owner">Pemilik toko · mengelola jualan</option></select>`) : ""}
        ${newPass ? "" : field("Email", "email", input("email", 'type="email" autocomplete="email" maxlength="254" required'))}
        ${reset ? "" : field("Kata sandi", "password", input("password", 'type="password" required minlength="8" autocomplete="' +
          (signup || newPass ? "new-password" : "current-password") + '"'))}
        <p id="auth-message" class="muted mb0" role="status" hidden></p>
        <button type="submit" class="button">${primary}</button>
      </form>
      <div class="actions">
        ${mode === "login" ? button("Buat akun", 'data-auth="signup"') + button("Lupa kata sandi", 'data-auth="reset"', "ghost")
          : button("Kembali ke masuk", 'data-auth="login"', "ghost")}
        ${installButton()}<a class="hint" href="${baseUrl}">Beranda</a>
      </div></section></main>`;
    bindButtons(app, "data-install", install);
    bindButtons(app, "data-auth", async (next) => {
      if (recovery) { recovery = false; await logout(); }
      history.replaceState({}, "", next==="signup"?"#daftar":next==="reset"?"#pulihkan":"#masuk");
      return render();
    });
    submitForm(app.querySelector("#auth"), async (form) => {
      const email = String(form.get("email") || "").trim();
      const password = String(form.get("password") || "");
      if (newPass) {
        await dataOf(client.auth.updateUser({ password }));
        recovery = false;
        toast("Kata sandi diperbarui.");
        await render();
      } else if (reset) {
        await dataOf(client.auth.resetPasswordForEmail(email, { redirectTo: baseUrl }));
        authMessage("Kalau akun tersedia, tautan pemulihan dikirim ke email.");
      } else if (signup) {
        const result = await dataOf(client.auth.signUp({ email, password, options: { emailRedirectTo: baseUrl, data:{jp_role: form.get("role")==="customer"?"customer":"owner"} } }));
        if (result.session) { session = result.session; await render(); }
        else authMessage("Cek email untuk mengonfirmasi akun, lalu masuk.");
      } else {
        const result = await dataOf(client.auth.signInWithPassword({ email, password }));
        session = result.session;
        await render();
      }
    });
  }

  function authMessage(text) {
    const node = app.querySelector("#auth-message");
    if (node) { node.textContent = text; node.hidden = false; }
  }
  async function logout() {
    await dataOf(client.auth.signOut({ scope: "local" }));
    session = null;
    Object.assign(ownerFilters, { salesDate: "", salesPage: 0, sale: null, stockProduct: "", archived: false, paymentPage: 0 });
    adminOffset = 0;
    adminFilter = "pending";
    location.replace(baseUrl);
  }

  function showSetup() {
    app.innerHTML = `<main class="welcome">${brand()}<section class="panel flow">
      ${heading("Buat toko", "Uji coba gratis 14 hari dimulai setelah toko dibuat.")}
      <form id="setup" class="form-stack">
        ${field("Nama toko", "name", input("name", 'required minlength="2" maxlength="80" autocomplete="organization" placeholder="Misalnya Kedai Risoles"'))}
        ${field("WhatsApp toko (opsional)", "whatsapp", input("whatsapp", 'type="tel" pattern="[1-9][0-9]{8,14}" placeholder="6281234567890"'))}
        <button type="submit" class="button">Buat toko</button>
      </form>
      <div class="actions">${button("Keluar", "data-logout", "ghost")}</div>
    </section></main>`;
    bindButtons(app, "data-logout", logout);
    submitForm(app.querySelector("#setup"), async (form) => {
      await api.rpc("save_store", { p_name: form.get("name"), p_whatsapp: form.get("whatsapp") });
      toast("Toko dibuat. Masa uji coba dimulai.");
      if (browse) location.replace(new URL("#dashboard",baseUrl));
      else await refresh();
    });
  }

  async function showAdmin() {
    const stamp = generation;
    const [payments, paymentInfo] = await Promise.all([
      api.rpc("admin_payments", { p_status: adminFilter, p_offset: adminOffset }),
      api.rpc("payment_info"),
    ]);
    if (stamp !== generation) return;
    app.innerHTML = `<div class="shell"><header class="top"><div class="top-inner">${brand("Admin langganan")}<a class="button" href="#admin">Daftar toko</a>
      ${button("Keluar", "data-logout")}</div></header>
      <main class="wrap flow">${heading("Verifikasi langganan", "Periksa bukti dan keputusan pembayaran.")}
      <details class="panel"><summary>Petunjuk pembayaran untuk pemilik</summary>
        <form class="form-stack space" id="instructions">
          ${field("Instruksi transfer atau QRIS toko", "instructions-text", `<textarea name="instructions-text" id="instructions-text" rows="4" maxlength="1500" placeholder="Contoh: tulis nama bank, nomor rekening, dan nama penerima.">${esc(paymentInfo?.instructions)}</textarea>`)}
          ${field("Gambar QRIS (opsional)", "qris", input("qris", 'type="file" accept="image/jpeg,image/png,image/webp"'))}
          ${paymentInfo?.qris_path ? '<label class="inline-field"><input type="checkbox" name="clear-qris"> Hapus gambar QRIS saat ini</label>' : ""}
          <div><button type="submit" class="button">Simpan petunjuk</button></div>
        </form>
      </details>
      <div class="actions" aria-label="Status pengajuan">
        ${Object.entries({pending:"Menunggu",approved:"Disetujui",rejected:"Ditolak",all:"Semua"}).map(([key,label]) =>
          button(label, `data-filter="${key}" aria-pressed="${key === adminFilter}"`, key === adminFilter ? "" : "ghost")).join("")}
      </div>
      <div class="cards">${payments.map((p) => paymentCard(p, true)).join("") || empty("Belum ada pengajuan pada status ini.")}</div>
      <div class="actions">${adminOffset ? button("Sebelumnya", "data-paging=-20") : ""}${payments.length === 20 ? button("Berikutnya", "data-paging=20") : ""}</div>
      </main></div>`;
    bindButtons(app, "data-logout", logout);
    bindButtons(app, "data-filter", (value) => { adminFilter = value; adminOffset = 0; return render(); });
    bindButtons(app, "data-paging", (value) => { adminOffset = Math.max(0, adminOffset + Number(value)); return render(); });
    bindButtons(app, "data-proof", (path) => showProof(api, path));
    submitForm(app.querySelector("#instructions"), async (form) => {
      const file = form.get("qris");
      let qris = form.has("clear-qris") ? null : paymentInfo?.qris_path ?? null;
      if (file?.size) qris = await api.upload("jp-qris", session.user.id, file);
      await api.rpc("save_payment_info", { p_text: form.get("instructions-text"), p_qris: qris });
      toast("Petunjuk pembayaran disimpan.");
      await render();
    });
    bindButtons(app, "data-decide", (value) => {
      const [action, id] = value.split(":");
      const approve = action === "approve";
      const payment = payments.find((entry) => entry.id === id);
      if (!payment) return;
      dialog(approve ? "Setujui pembayaran" : "Tolak pembayaran", `<p>${esc(payment.store_name)} · ${money(payment.amount)}</p>
        <form class="form-stack">
          ${field(approve ? "Catatan (opsional)" : "Alasan penolakan", "decision", `<textarea name="decision" id="decision" rows="3" maxlength="300" ${approve ? "" : 'required minlength="2"'}></textarea>`)}
          <div class="actions"><button type="submit" class="button ${approve ? "" : "danger"}">${approve ? "Setujui dan tambah 30 hari" : "Tolak pengajuan"}</button>${button("Kembali", "data-close", "ghost")}</div>
        </form>`, async (form, modal) => {
        await api.rpc("decide_payment", { p_id: id, p_approve: approve, p_note: form.get("decision") });
        modal.close();
        toast(approve ? "Langganan diperpanjang." : "Pengajuan ditolak.");
        await render();
      });
    });
  }

  const registration = client.auth.onAuthStateChange((event, value) => {
    const before = userFromSession();
    session = value;
    if (event === "PASSWORD_RECOVERY") recovery = true;
    if (event !== "INITIAL_SESSION" && (before !== userFromSession() || event === "PASSWORD_RECOVERY"))
      setTimeout(() => { void refresh(); }, 0);
  });
  window.addEventListener("pagehide", (event) => { if (!event.persisted) registration.data.subscription.unsubscribe(); });
  window.addEventListener("hashchange", () => { void render(true); });
  session = (await dataOf(client.auth.getSession())).session;
  if (session?.user || recovery || !app.querySelector("#auth")) await render();
}

