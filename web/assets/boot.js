const appRoot = document.querySelector("#app");

if (location.protocol === "file:") {
  appRoot.innerHTML = `<main class="welcome">
    <section class="panel flow">
      <div class="brand"><img src="./assets/icon-192.png" alt="" width="38" height="38"><strong>JajanPintar</strong></div>
      <div><h1>Buka lewat server lokal</h1>
      <p class="mb0">Saat dibuka langsung dari File Explorer, Chrome tidak memuat modul JavaScript JajanPintar.</p></div>
      <div><p><strong>Pakai Windows?</strong> Buka folder hasil ekstrak, lalu klik <strong>Buka_JajanPintar.bat</strong> jika Python 3 sudah terpasang.</p>
      <p class="mb0">Kalau sudah punya XAMPP, salin folder <code>web</code> ke <code>C:/xampp/htdocs/jajanpintar</code>, lalu mulai Apache.</p></div>
      <div class="actions"><a class="button" href="http://localhost:8080/">Buka localhost:8080</a>
      <a class="button ghost" href="http://localhost/jajanpintar/">Buka lewat XAMPP</a></div>
    </section>
  </main>`;
} else {
  import("./app.js").catch((error) => {
    console.error("JajanPintar gagal dimuat:", error);
    appRoot.innerHTML = `<main class="welcome"><section class="panel flow">
      <h1>JajanPintar belum termuat</h1>
      <p>Pastikan semua isi folder <code>web</code> ada di server, termasuk folder <code>assets</code>. Setelah itu, muat ulang.</p>
      <a class="button" href="">Muat ulang</a>
    </section></main>`;
  });
}
