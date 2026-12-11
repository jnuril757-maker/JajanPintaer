import { esc, money, timestamp, button, dialog } from "./ui.js";

export function loadPhotos(api, images, path) {
  const load = async (img) => {
    try {
      img.src = await api.signed("jp-photos", path(img));
      img.hidden = false;
    } catch { img.hidden = true; }
  };
  images.forEach((img) => { void load(img); });
}

export function paymentCard(p, admin = false) {
  const states = { pending:["Menunggu verifikasi","warn"], approved:["Disetujui","ok"], rejected:["Ditolak","bad"] };
  const [label, color] = states[p.status] || ["Tidak diketahui",""];
  return `<article class="sale-card">
    <span class="pill ${color}">${label}</span>
    <h3 class="space">${admin ? esc(p.store_name) + " · " : ""}${money(p.amount)} · ${p.method === "qris" ? "QRIS" : "Transfer"}</h3>
    <p class="hint">${timestamp(p.created_at)}${p.reference ? " · " + esc(p.reference) : ""}</p>
    ${p.covered_until ? `<p>Aktif sampai ${timestamp(p.covered_until)}</p>` : ""}
    ${p.note ? `<p class="payment-note">${esc(p.note)}</p>` : ""}
    <div class="actions">
      ${button("Lihat bukti", `data-proof="${esc(p.proof_path)}" data-busy="Membuka…"`, "ghost small")}
      ${admin && p.status === "pending" ? button("Setujui", `data-decide="approve:${esc(p.id)}"`, "secondary small") +
        button("Tolak", `data-decide="reject:${esc(p.id)}"`, "danger small") : ""}
    </div>
  </article>`;
}

export async function showProof(api, path) {
  const url = await api.signed("jp-proofs", path);
  dialog("Bukti pembayaran", `<p>Link bukti berlaku selama tiga menit.</p>
    <div class="actions dialog-actions"><a href="${esc(url)}" class="button" target="_blank" rel="noopener noreferrer">Buka berkas</a>
    ${button("Tutup", "data-close", "ghost")}</div>`);
}
