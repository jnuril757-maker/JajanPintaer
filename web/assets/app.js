import { landing, directory, customerProfile, siteRoot } from "./portal.js";
import {
  app, esc, brand, toast, heading, dataOf, friendlyError, field, button, input, submitForm,
  bindButtons, money, empty, dialog, skelList, skelPanel,
} from "./ui.js";
import { paymentCard, showProof } from "./media.js";

/* Modul besar dimuat saat dibutuhkan saja: pembeli katalog tidak perlu kode pemilik, dan sebaliknya. */
const ownerModule = () => import("./owner.js");
const catalogModule = () => import("./catalog.js");
const hasSessionHint = () => { try { return Object.keys(localStorage).some((k) => /^sb-.+-auth-token/.test(k)); } catch { return false; } };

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
    dialog("Pasang JajanPintar", `<p>Di Chrome Android, buka menu Chrome, pilih <strong>Instal</strong> atau <strong>Instal dan buat pintasan</strong>, lalu ikuti petunjuknya.</p><div class="actions dialog-actions">${button("Tutup", "data-close")}</div>`);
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
    app.innerHTML = `<main class="welcome">${brand()}<section class="panel flow"><h1>JajanPintar belum terbuka</h1>
      <p>${esc(friendlyError(error))}</p><a class="button" href="./">Coba lagi</a></section></main>`;
  });
}

async function start(client) {
  const query = new URLSearchParams(location.search);
  const path = location.pathname.slice(siteRoot.pathname.length).replace(/^\/+|\/+$/g,"");
  const browse = path === "toko";
  const slug = query.get("toko") ?? (path && !browse && path !== "index.html" ? path.toLowerCase() : null);

  // Tautan berkas bertanda tangan dipakai ulang selama masih berlaku (bukti bayar sengaja tidak disimpan).
  const signedCache = new Map();
  const api = {
    client,
    rpc: (name, args) => dataOf(client.rpc("jp_" + name, args)),
    table: (name) => client.from("jp_" + name),
    signed: (bucket, path) => {
      const cacheKey = bucket + "|" + path;
      const keep = bucket !== "jp-proofs";
      const hit = keep && signedCache.get(cacheKey);
      if (hit && hit.until > Date.now()) return hit.promise;
      const promise = (async () => {
        const url = (await dataOf(client.storage.from(bucket).createSignedUrl(path, bucket === "jp-proofs" ? 180 : 300))).signedUrl;
        if (!/^https?:\/\//.test(url)) throw new Error("Tautan berkas tidak valid.");
        return url;
      })();
      if (keep) {
        signedCache.set(cacheKey, { promise, until: Date.now() + 240000 });
        promise.catch(() => signedCache.delete(cacheKey));
      }
      return promise;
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
  if (slug !== null) { const { catalog } = await catalogModule(); await catalog(api, slug); return; }

  if (hasSessionHint()) void ownerModule(); // unduh kode pemilik bersamaan dengan cek sesi

  let session;
  let recovery = false;
  let generation = 0;
  let authFlow = false;
  let adminOffset = 0;
  let adminFilter = "pending";
  let adminInfo;
  let ownerCtl = null;
  const ownerFilters = { salesDate: "", salesPage: 0, sale: null, stockProduct: "", archived: false, paymentPage: 0 };
  const baseUrl = siteRoot.href;
  const userFromSession = () => session?.user?.id ?? "";

  /* Konteks akun (toko, status admin, profil) hanya diminta sekali per sesi lalu dipakai ulang. */
  const account = { uid: "", promise: null };
  function resolveAccount() {
    const uid = userFromSession();
    if (account.promise && account.uid === uid) return account.promise;
    account.uid = uid;
    const promise = (async () => {
      const [store, admin] = await Promise.all([
        dataOf(api.table("stores").select("*").maybeSingle()),
        api.rpc("is_admin"),
      ]);
      const profile = store && !admin
        ? await dataOf(api.table("shop_profiles").select("*").eq("store_id", store.id).maybeSingle())
        : null;
      return { store, admin, profile };
    })();
    account.promise = promise;
    promise.catch(() => { if (account.promise === promise) account.promise = null; });
    return promise;
  }
  const forgetAccount = () => { account.promise = null; account.uid = ""; };
  const shapeStore = ({ store, profile }) => ({
    ...store, profile,
    name: profile?.display_name || store.name,
    slug: profile?.alias || store.slug,
  });
  const routeFromHash = () => location.hash.slice(1);
  const dropOwner = () => { ownerCtl?.destroy(); ownerCtl = null; };

  async function render() {
    const current = ++generation;
    try {
      if (recovery) {
        dropOwner(); showAuth("newpass"); return;
      }
      if (!session?.user) {
        dropOwner(); forgetAccount();
        if (location.hash === "#daftar") showAuth("signup");
        else if (location.hash === "#pulihkan") showAuth("reset");
        else if (location.hash === "#masuk" || browse) showAuth("login");
        else landing();
        return;
      }
      const info = await resolveAccount();
      if (current !== generation) return;
      const { store, admin } = info;
      if (admin) {
        dropOwner();
        if(location.hash === "#pembayaran") await showAdmin(); else await directory(api,true,logout);
      } else if (location.hash === "#pelanggan" && !store && session.user.user_metadata?.jp_role==="customer") {
        dropOwner();
        await customerProfile(api,session.user,logout,render);
      } else if ((browse && store) || (!store && session.user.user_metadata?.jp_role==="customer")) {
        dropOwner();
        await directory(api,false,logout,"",0,!!store);
      } else if (!store) {
        dropOwner(); showSetup();
      } else {
        const shaped = shapeStore(info);
        if (ownerCtl?.alive() && ownerCtl.userId === session.user.id && ownerCtl.storeId === store.id) {
          ownerCtl.setStore(shaped);
        } else {
          dropOwner();
          const { mountOwner } = await ownerModule();
          if (current !== generation) return;
          ownerCtl = mountOwner({
            api, user: session.user, store: shaped, filters: ownerFilters, logout, install, installButton,
            reloadStore: async () => { forgetAccount(); return shapeStore(await resolveAccount()); },
          });
        }
        ownerCtl.go(routeFromHash());
      }
    } catch (error) {
      if (generation !== current) return;
      dropOwner();
      app.innerHTML = `<main class="welcome">${brand()}<section class="panel flow"><h1>Data belum termuat</h1>
        <p>${esc(friendlyError(error))}</p><div class="actions">${button("Coba lagi", "data-retry", "")}${button("Keluar", "data-logout", "ghost")}</div></section></main>`;
      bindButtons(app, "data-retry", () => { forgetAccount(); return render(); });
      bindButtons(app, "data-logout", logout);
    }
  }

  function showAuth(mode) {
    const signup = mode === "signup";
    const reset = mode === "reset";
    const newPass = mode === "newpass";
    const label = signup ? "Buat akun" : reset ? "Atur ulang kata sandi" : newPass ? "Buat kata sandi baru" : "Masuk ke JajanPintar";
    const primary = signup ? "Daftar" : reset ? "Kirim tautan" : newPass ? "Simpan kata sandi" : "Masuk";
    const busy = signup ? "Mendaftar…" : reset ? "Mengirim tautan…" : newPass ? "Menyimpan…" : "Masuk…";
    app.innerHTML = `<main class="welcome auth">${brand()}<section class="panel flow">${heading(label,
      signup ? "Pilih cara kamu memakai JajanPintar." : reset ? "Kami akan mengirim tautan pemulihan lewat email." : "Lanjutkan mencatat jualan dan memantau stok.")}
      <form id="auth" class="form-stack" novalidate>
        ${signup ? field("Daftar sebagai","role",`<select id="role" name="role"><option value="customer">Pelanggan · mencari jajanan</option><option value="owner">Pemilik toko · mengelola jualan</option></select>`) : ""}
        ${newPass ? "" : field("Email", "email", input("email", 'type="email" autocomplete="email" inputmode="email" maxlength="254" required'))}
        ${reset ? "" : field("Kata sandi", "password", input("password", 'type="password" required minlength="8" autocomplete="' +
          (signup || newPass ? "new-password" : "current-password") + '"'), false, signup || newPass ? "Minimal 8 karakter." : "")}
        <p id="auth-message" class="form-message" role="status" hidden></p>
        <div class="form-actions"><button type="submit" class="button" data-busy="${busy}">${primary}</button></div>
      </form>
      <div class="actions auth-links">
        ${mode === "login" ? button("Buat akun", 'data-auth="signup"') + button("Lupa kata sandi", 'data-auth="reset"', "ghost")
          : button("Kembali ke masuk", 'data-auth="login"', "ghost")}
        ${installButton()}<a class="hint" href="${baseUrl}">Beranda</a>
      </div></section></main>`;
    const authForm = app.querySelector("#auth");
    authForm.noValidate = false; // validasi bawaan peramban dipakai, pesannya sudah berbahasa Indonesia
    bindButtons(app, "data-install", install);
    bindButtons(app, "data-auth", async (next) => {
      if (recovery) { recovery = false; await logout(); }
      history.replaceState({}, "", next==="signup"?"#daftar":next==="reset"?"#pulihkan":"#masuk");
      return render();
    });
    submitForm(authForm, async (form) => {
      const email = String(form.get("email") || "").trim();
      const password = String(form.get("password") || "");
      authFlow = true;
      try {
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
      } finally { authFlow = false; }
    });
  }

  function authMessage(text) {
    const node = app.querySelector("#auth-message");
    if (node) { node.textContent = text; node.hidden = false; }
  }
  async function logout() {
    await dataOf(client.auth.signOut({ scope: "local" }));
    session = null;
    dropOwner(); forgetAccount();
    Object.assign(ownerFilters, { salesDate: "", salesPage: 0, sale: null, stockProduct: "", archived: false, paymentPage: 0 });
    adminOffset = 0;
    adminFilter = "pending";
    adminInfo = undefined;
    location.replace(baseUrl);
  }

  function showSetup() {
    app.innerHTML = `<main class="welcome auth">${brand()}<section class="panel flow">
      ${heading("Buat toko", "Uji coba gratis 14 hari dimulai setelah toko dibuat.")}
      <form id="setup" class="form-stack">
        ${field("Nama toko", "name", input("name", 'required minlength="2" maxlength="80" autocomplete="organization" placeholder="Misalnya Kedai Risoles"'))}
        ${field("WhatsApp toko (opsional)", "whatsapp", input("whatsapp", 'type="tel" inputmode="numeric" pattern="[1-9][0-9]{8,14}" placeholder="6281234567890"'), false, "Pakai kode negara tanpa tanda +, misalnya 6281234567890.")}
        <div class="form-actions"><button type="submit" class="button" data-busy="Membuat toko…">Buat toko</button></div>
      </form>
      <div class="actions">${button("Keluar", "data-logout", "ghost")}</div>
    </section></main>`;
    bindButtons(app, "data-logout", logout);
    submitForm(app.querySelector("#setup"), async (form) => {
      await api.rpc("save_store", { p_name: form.get("name"), p_whatsapp: form.get("whatsapp") });
      forgetAccount();
      toast("Toko dibuat. Masa uji coba dimulai.");
      if (browse) location.replace(new URL("#dashboard",baseUrl));
      else await render();
    });
  }

  async function showAdmin() {
    const stamp = generation;
    // Kerangka halaman langsung tampil; hanya daftar yang menunggu data.
    app.innerHTML = `<div class="shell admin-shell"><header class="top"><div class="top-inner">${brand("Admin langganan")}<div class="header-actions"><a class="button" href="#admin">Daftar toko</a>
      ${button("Keluar", "data-logout")}</div></div></header>
      <main class="wrap flow">${heading("Verifikasi langganan", "Periksa bukti dan keputusan pembayaran.")}
      <div id="admin-info">${skelPanel(2)}</div>
      <div class="actions segmented" aria-label="Status pengajuan">
        ${Object.entries({pending:"Menunggu",approved:"Disetujui",rejected:"Ditolak",all:"Semua"}).map(([key,label]) =>
          button(label, `data-filter="${key}" aria-pressed="${key === adminFilter}"`, key === adminFilter ? "" : "ghost")).join("")}
      </div>
      <div id="admin-list">${skelList(3)}</div></main></div>`;
    bindButtons(app, "data-logout", logout);
    bindButtons(app, "data-filter", (value) => { adminFilter = value; adminOffset = 0; return render(); });
    const [payments, paymentInfo] = await Promise.all([
      api.rpc("admin_payments", { p_status: adminFilter, p_offset: adminOffset }),
      adminInfo !== undefined ? adminInfo : (adminInfo = api.rpc("payment_info")),
    ]).catch((error) => { adminInfo = undefined; throw error; });
    if (stamp !== generation) return;
    adminInfo = paymentInfo;
    app.querySelector("#admin-info").innerHTML = `<details class="panel"><summary>Petunjuk pembayaran untuk pemilik</summary>
        <form class="form-stack space" id="instructions">
          ${field("Instruksi transfer atau QRIS toko", "instructions-text", `<textarea name="instructions-text" id="instructions-text" rows="4" maxlength="1500" placeholder="Contoh: tulis nama bank, nomor rekening, dan nama penerima.">${esc(paymentInfo?.instructions)}</textarea>`)}
          ${field("Gambar QRIS (opsional)", "qris", input("qris", 'type="file" accept="image/jpeg,image/png,image/webp"'))}
          ${paymentInfo?.qris_path ? '<div class="inline-field"><input type="checkbox" id="clear-qris" name="clear-qris"><label for="clear-qris">Hapus gambar QRIS saat ini</label></div>' : ""}
          <div class="form-actions"><button type="submit" class="button" data-busy="Menyimpan…">Simpan petunjuk</button></div>
        </form>
      </details>`;
    app.querySelector("#admin-list").innerHTML = `<div class="cards">${payments.map((p) => paymentCard(p, true)).join("") || empty("Belum ada pengajuan pada status ini.")}</div>
      <div class="actions pager">${adminOffset ? button("Sebelumnya", "data-paging=-20") : ""}${payments.length === 20 ? button("Berikutnya", "data-paging=20") : ""}</div>`;
    bindButtons(app, "data-paging", (value) => { adminOffset = Math.max(0, adminOffset + Number(value)); return render(); });
    bindButtons(app, "data-proof", (path) => showProof(api, path));
    submitForm(app.querySelector("#instructions"), async (form) => {
      const file = form.get("qris");
      let qris = form.has("clear-qris") ? null : paymentInfo?.qris_path ?? null;
      if (file?.size) qris = await api.upload("jp-qris", session.user.id, file);
      await api.rpc("save_payment_info", { p_text: form.get("instructions-text"), p_qris: qris });
      adminInfo = undefined;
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
          <div class="actions dialog-actions"><button type="submit" class="button ${approve ? "" : "danger"}" data-busy="${approve ? "Menyetujui…" : "Menolak…"}">${approve ? "Setujui dan tambah 30 hari" : "Tolak pengajuan"}</button>${button("Kembali", "data-close", "ghost")}</div>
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
    if (authFlow && event !== "PASSWORD_RECOVERY") return; // formulir yang sedang berjalan akan merender sendiri
    if (event !== "INITIAL_SESSION" && (before !== userFromSession() || event === "PASSWORD_RECOVERY"))
      setTimeout(() => { void render(); }, 0);
  });
  window.addEventListener("pagehide", (event) => { if (!event.persisted) registration.data.subscription.unsubscribe(); });

  // Pindah menu pemilik tidak memerlukan render ulang penuh: cukup ganti isi halaman.
  window.addEventListener("hashchange", () => {
    if (!recovery && session?.user && ownerCtl?.alive() && !browse) { ownerCtl.go(routeFromHash()); return; }
    void render();
  });
  // Saat aplikasi dibuka kembali setelah lama di latar, periksa data terbaru.
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 60000 && ownerCtl?.alive()) {
      hiddenAt = 0;
      forgetAccount();
      resolveAccount()
        .then((info) => { if (info.store && ownerCtl?.alive()) ownerCtl.setStore(shapeStore(info)); ownerCtl?.revalidate(); }).catch(() => {});
    }
  });
  session = (await dataOf(client.auth.getSession())).session;
  await render();
}
