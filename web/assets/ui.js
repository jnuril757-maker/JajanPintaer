export const app = document.querySelector("#app");
const notice = document.querySelector("#notice");
const rupiah = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
const timeFormat = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" });
const dateFormat = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "long" });
const dayNumber = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" });
let toastTimeout;

export const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]
));
export const money = (value) => rupiah.format(Number(value || 0));
export const timestamp = (value) => value ? timeFormat.format(new Date(value)) + " WIB" : "—";
export const saleDate = (value) => value ? dateFormat.format(new Date(String(value).slice(0,10) + "T12:00:00Z")) : "—";
export function today() {
  const parts = Object.fromEntries(dayNumber.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return parts.year + "-" + parts.month + "-" + parts.day;
}
export const productName = (p) => p.variant ? p.name + " — " + p.variant : p.name;

/* Tanda merek: ikon aplikasi dipotong ke ubin krem agar serasi dengan warna antarmuka. */
export const brand = (text = "") => `<div class="brand"><span class="brand-mark"><img src="./assets/icon-192.png" alt="" width="38" height="38"></span>
  <div><strong>JajanPintar</strong>${text ? '<small>' + esc(text) + '</small>' : ''}</div></div>`;
export const empty = (text) => `<p class="empty">${esc(text)}</p>`;
export const disabled = (value) => value ? "disabled" : "";
export const selected = (value) => value ? "selected" : "";
export const checked = (value) => value ? "checked" : "";

const icons = {
  home: '<path d="M3.5 10.8 12 4l8.5 6.8"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>',
  box: '<path d="M3.5 7.5 12 3.5l8.5 4v9l-8.5 4-8.5-4z"/><path d="M3.5 7.5 12 11.5l8.5-4"/><path d="M12 11.5v9"/>',
  stock: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  shop: '<path d="M4 9.5 5.5 4h13L20 9.5"/><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0"/><path d="M5.5 12.5V20h13v-7.5"/>',
};
export const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${icons[name] || ""}</svg>`;

/* Kerangka pemuatan: hanya bagian yang menunggu data yang memakainya. */
const sr = '<span class="visually-hidden">Memuat…</span>';
export const skelLine = (w = 60) => `<i class="skel skel-line" style="width:${w}%" aria-hidden="true"></i>`;
export const skelList = (rows = 4) => `<div class="skel-stack" role="status">${sr}${Array.from({ length: rows }, (_, i) =>
  `<div class="skel-row"><i class="skel skel-line" style="width:${52 + (i * 13) % 30}%"></i><i class="skel skel-line short"></i></div>`).join("")}</div>`;
export const skelCards = (count = 3) => `<div class="cards" role="status">${sr}${Array.from({ length: count }, () =>
  `<div class="skel-card" aria-hidden="true"><i class="skel skel-img"></i><i class="skel skel-line" style="width:40%"></i><i class="skel skel-line" style="width:75%"></i><i class="skel skel-line" style="width:50%"></i></div>`).join("")}</div>`;
export const skelPanel = (rows = 3) => `<div class="skel-stack" role="status">${sr}${skelLine(45)}${skelLine(85)}${rows > 2 ? skelLine(65) : ""}</div>`;

export function toast(message, error = false) {
  if (!message) return;
  notice.textContent = message;
  notice.classList.toggle("error", error);
  notice.hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { notice.hidden = true; }, error ? 8500 : 4200);
}
export function friendlyError(error) {
  if (error?.code === "23514" || error?.code === "23502") return "Data tidak lengkap atau panjangnya melebihi batas.";
  if (error?.code === "23505") return "Catatan yang sama sudah tersedia. Muat ulang untuk memeriksa.";
  if (/fail(ed)? to fetch|network|load failed|offline/i.test(error?.message || "") || !navigator.onLine)
    return "Koneksi terputus. Coba lagi setelah internet tersambung.";
  return error?.message || "Terjadi kendala. Coba lagi.";
}
export async function dataOf(request) {
  const answer = await request;
  if (answer.error) throw answer.error;
  return answer.data;
}
export const heading = (title, subtitle = "", actions = "") =>
  `<div class="heading"><div><h1>${esc(title)}</h1>${subtitle ? `<p class="muted mb0">${esc(subtitle)}</p>` : ""}</div>${actions ? `<div class="actions">${actions}</div>` : ""}</div>`;
export const field = (label, name, input, full = false, hint = "") =>
  `<div class="field ${full ? "full" : ""}"><label for="${esc(name)}">${esc(label)}</label>${input}${hint ? `<small class="hint">${esc(hint)}</small>` : ""}</div>`;
export const input = (name, attrs = "") => `<input id="${esc(name)}" name="${esc(name)}" ${attrs}>`;
export const button = (label, attrs = "", type = "secondary") =>
  `<button type="button" class="btn button ${type}" ${attrs}>${esc(label)}</button>`;

/* Keadaan sibuk: teks tombol berganti, klik ganda ditolak, isian tetap ada bila gagal. */
function setBusy(control, on) {
  if (!control?.isConnected && on) return;
  if (on) {
    if (control.dataset.idleHtml === undefined) control.dataset.idleHtml = control.innerHTML;
    const label = control.dataset.busy || "Memproses…";
    control.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${esc(label)}</span>`;
    control.classList.add("is-busy");
    control.setAttribute("aria-busy", "true");
    control.setAttribute("aria-disabled", "true");
  } else if (control.dataset.idleHtml !== undefined) {
    control.innerHTML = control.dataset.idleHtml;
    delete control.dataset.idleHtml;
    control.classList.remove("is-busy");
    control.removeAttribute("aria-busy");
    control.removeAttribute("aria-disabled");
  }
}
export function submitForm(form, callback) {
  if (!form) return;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (form.dataset.saving === "1") return;
    form.dataset.saving = "1";
    form.setAttribute("aria-busy", "true");
    const submitters = Array.from(form.querySelectorAll('button[type="submit"], button:not([type])'));
    const primary = event.submitter && submitters.includes(event.submitter) ? event.submitter : submitters[0];
    submitters.forEach((control) => { control.disabled = true; });
    setBusy(primary, true);
    // Tombol batal/tutup di dalam formulir tetap bisa dipakai; hanya kirim ganda yang ditahan.
    try {
      await callback(new FormData(form), form);
    } catch (error) {
      toast(friendlyError(error), true);
    } finally {
      form.dataset.saving = "0";
      form.removeAttribute("aria-busy");
      setBusy(primary, false);
      submitters.forEach((control) => { control.disabled = false; });
    }
  });
}
export function bindButtons(node, attr, callback) {
  node.querySelectorAll("[" + attr + "]").forEach((element) => {
    element.addEventListener("click", async () => {
      if (element.disabled || element.dataset.working === "1") return;
      element.dataset.working = "1";
      const keep = element.dataset.keepEnabled === undefined;
      if (keep) element.disabled = true;
      if (element.dataset.busy) setBusy(element, true);
      try { await callback(element.getAttribute(attr), element); }
      catch (error) { toast(friendlyError(error), true); }
      finally {
        element.dataset.working = "0";
        setBusy(element, false);
        if (keep) element.disabled = false;
      }
    });
  });
}

export function dialog(title, html, callback) {
  const d = document.createElement("dialog");
  d.className = "dialog";
  d.innerHTML = `<div class="dialog-grip" aria-hidden="true"></div><h2>${esc(title)}</h2>${html}`;
  d.setAttribute("aria-label", title);
  document.body.append(d);
  d.querySelectorAll("[data-close]").forEach((item) => item.addEventListener("click", () => d.close()));
  d.addEventListener("close", () => {
    d.classList.add("leaving");
    d.remove();
  }, { once: true });
  // Ketuk area gelap untuk menutup (tidak saat formulir sedang menyimpan).
  d.addEventListener("click", (event) => {
    if (event.target === d && !d.querySelector('[data-saving="1"]')) d.close();
  });
  if (callback) submitForm(d.querySelector("form"), (form) => callback(form, d));
  d.showModal();
  return d;
}

export function freshRequest() {
  return crypto.randomUUID();
}
export function catalogLink(slug) {
  return new URL(encodeURIComponent(slug),new URL("../",import.meta.url)).href;
}
export function whatsappUrl(number, product, storeName) {
  const message = "Halo " + storeName + ", saya mau tanya tentang " + product + ".";
  const url = new URL("https://wa.me/" + number);
  url.searchParams.set("text", message);
  return url.href;
}
export function access(until, now = Date.now()) {
  const cutoff = new Date(until).getTime();
  const grace = cutoff + 3 * 24 * 60 * 60 * 1000;
  return { kind: now < cutoff ? "active" : now < grace ? "grace" : "expired", grace };
}

/* ——— Perilaku global, dipasang sekali ——— */
if (!window.__jpUi) {
  window.__jpUi = true;
  // Pesan validasi bawaan peramban dalam bahasa Indonesia.
  document.addEventListener("invalid", (event) => {
    const el = event.target, v = el.validity;
    let text = "";
    if (v.valueMissing) text = el.type === "checkbox" ? "Centang kotak ini untuk melanjutkan." : el.tagName === "SELECT" ? "Pilih salah satu." : el.type === "file" ? "Pilih berkas terlebih dahulu." : "Isi kolom ini.";
    else if (v.typeMismatch) text = el.type === "email" ? "Masukkan alamat email yang valid, misalnya nama@contoh.com." : "Format isian belum sesuai.";
    else if (v.tooShort) text = "Minimal " + el.minLength + " karakter (sekarang " + el.value.length + ").";
    else if (v.tooLong) text = "Maksimal " + el.maxLength + " karakter.";
    else if (v.rangeUnderflow) text = "Nilai minimal " + el.min + ".";
    else if (v.rangeOverflow) text = "Nilai maksimal " + el.max + ".";
    else if (v.stepMismatch || v.badInput) text = "Masukkan bilangan bulat.";
    else if (v.patternMismatch) text = el.title || (el.type === "tel" ? "Nomor WhatsApp pakai kode negara tanpa tanda +, misalnya 6281234567890." : "Format isian belum sesuai.");
    if (text) el.setCustomValidity(text);
  }, true);
  document.addEventListener("input", (event) => {
    if (event.target.setCustomValidity) event.target.setCustomValidity("");
  }, true);

  // Papan ketik HP: sembunyikan bilah bawah, dan bawa kolom yang diisi ke tengah layar.
  const root = document.documentElement;
  let baseHeight = window.innerHeight;
  const keyboard = () => {
    const vv = window.visualViewport;
    const height = vv ? vv.height : window.innerHeight;
    baseHeight = Math.max(baseHeight, window.innerHeight, height);
    root.classList.toggle("kb-open", baseHeight - height > 140);
  };
  window.visualViewport?.addEventListener("resize", keyboard);
  window.addEventListener("resize", keyboard);
  document.addEventListener("focusin", (event) => {
    const el = event.target;
    if (!el.matches?.("input:not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea")) return;
    setTimeout(() => { if (document.activeElement === el) el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }, 320);
  });
}
