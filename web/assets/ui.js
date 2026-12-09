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
export const brand = (text = "") => `<div class="brand"><img src="./assets/icon-192.png" alt="" width="38" height="38">
  <div><strong>JajanPintar</strong>${text ? '<small>' + esc(text) + '</small>' : ''}</div></div>`;
export const empty = (text) => `<p class="empty">${esc(text)}</p>`;
export const disabled = (value) => value ? "disabled" : "";
export const selected = (value) => value ? "selected" : "";
export const checked = (value) => value ? "checked" : "";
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
export const field = (label, name, input, full = false) =>
  `<div class="field ${full ? "full" : ""}"><label for="${esc(name)}">${esc(label)}</label>${input}</div>`;
export const input = (name, attrs = "") => `<input id="${esc(name)}" name="${esc(name)}" ${attrs}>`;
export const button = (label, attrs = "", type = "secondary") =>
  `<button type="button" class="btn button ${type}" ${attrs}>${esc(label)}</button>`;
export function submitForm(form, callback) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (form.dataset.saving === "1") return;
    form.dataset.saving = "1";
    const data = new FormData(form);
    const controls = [...form.querySelectorAll("button")].filter(control => control.type === "submit" && !control.disabled);
    const labels = controls.map(control => control.textContent);
    form.setAttribute("aria-busy", "true");
    controls.forEach((control, index) => {
      control.disabled = true;
      const label = labels[index].trim();
      control.textContent = label === "Masuk" ? "Masuk…" : label === "Daftar" ? "Mendaftar…" : label === "Cari" ? "Mencari…" : label.startsWith("Kirim") ? "Mengirim…" : label.startsWith("Simpan") ? "Menyimpan…" : "Memproses…";
    });
    try {
      await callback(data, form);
    } catch (error) {
      toast(friendlyError(error), true);
    } finally {
      form.dataset.saving = "0";
      form.removeAttribute("aria-busy");
      controls.forEach((control, index) => {
        control.disabled = false;
        control.textContent = labels[index];
      });
    }
  });
}
export function bindButtons(node, attr, callback) {
  node.querySelectorAll("[" + attr + "]").forEach((element) => {
    element.addEventListener("click", async () => {
      if (element.disabled) return;
      element.disabled = true;
      try { await callback(element.getAttribute(attr), element); }
      catch (error) { toast(friendlyError(error), true); }
      finally { element.disabled = false; }
    });
  });
}

export function dialog(title, html, callback) {
  const d = document.createElement("dialog");
  d.className = "dialog";
  d.innerHTML = `<h2>${esc(title)}</h2>${html}`;
  d.setAttribute("aria-label", title);
  document.body.append(d);
  d.querySelectorAll("[data-close]").forEach((item) => item.addEventListener("click", () => d.close()));
  d.addEventListener("close", () => d.remove(), { once: true });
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
