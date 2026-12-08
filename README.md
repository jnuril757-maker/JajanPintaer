# JajanPintar

Aplikasi web untuk pemilik UMKM camilan dan makanan beku. Pemilik mengelola produk, stok, penjualan, dan katalog. Pembeli membuka katalog tanpa akun dan menghubungi toko melalui WhatsApp.

## Struktur

- `web/` memuat aplikasi HTML, CSS, JavaScript, konfigurasi Vercel, manifest, ikon, dan halaman offline.
- `supabase/schema.sql` berisi seluruh tabel, aturan akses, fungsi transaksi, serta pengaturan penyimpanan berkas.
- `web/config.js` memuat URL proyek Supabase dan publishable key.
- `web/assets/vendor/` memuat Supabase JavaScript SDK dan lisensinya. Aplikasi dapat ditayangkan sebagai situs statis tanpa instalasi npm.

## 1. Siapkan Supabase

1. Buat proyek Supabase. Buka **SQL Editor** lalu jalankan isi `supabase/schema.sql` sekali pada proyek baru. Skrip membuat tabel dan penyimpanan khusus JajanPintar.
2. Salin **Project URL** dan **publishable key** ke `web/config.js`. Jika proyek lama hanya menyediakan kunci lama, kunci `anon` juga didukung. Kunci `secret` dan `service_role` harus tetap di sisi server. [Dokumentasi kunci Supabase](https://supabase.com/docs/guides/getting-started/api-keys)
3. Aktifkan login email/kata sandi di **Authentication**. Isi **Site URL** dengan URL Vercel yang digunakan, dan tambahkan alamat pengujian ke **Redirect URLs**, misalnya `http://localhost:8080/`. Ini digunakan untuk konfirmasi email dan pemulihan kata sandi. [Dokumentasi URL pengalihan](https://supabase.com/docs/guides/auth/redirect-urls)
4. Untuk pengujian, jalankan aplikasi dari server lokal. Membuka `index.html` langsung dari File Explorer memakai alamat `file://`, sehingga browser tidak memuat modul JavaScript.

### Jalankan di laptop Windows

- Jika Python 3 sudah terpasang, klik **Buka_JajanPintar.bat** di folder hasil ekstrak. Browser membuka `http://localhost:8080/`. Biarkan jendela server tetap terbuka selama memakai aplikasi.
- Jika sudah punya XAMPP, salin folder `web` ke `C:/xampp/htdocs/jajanpintar`. Mulai **Apache** dan buka `http://localhost/jajanpintar/`. Tambahkan URL tersebut ke **Redirect URLs** di Supabase bila akan menguji konfirmasi email atau pemulihan kata sandi dari alamat itu.
- Dari terminal, kamu juga bisa menjalankan `python run-local.py` dari direktori proyek.

Jika muncul halaman **Hubungkan Supabase**, tampilan sudah terbuka. Selesaikan pengaturan Supabase di atas supaya login dan data toko bisa dipakai.

### Buat akun admin JajanPintar

Daftarkan akun admin terpisah melalui aplikasi dan konfirmasi email. Saat akan masuk kembali sebagai admin, tambahkan user tersebut melalui SQL Editor. Ganti alamat contoh dengan email akun admin yang benar.

```sql
insert into public.jp_admins (user_id)
select id from auth.users
where lower(email) = lower('admin@example.com')
  and email_confirmed_at is not null
on conflict (user_id) do nothing;

select u.email from public.jp_admins a
join auth.users u on u.id = a.user_id;
```

Masuk kembali dengan akun admin. Halaman **Verifikasi langganan** akan muncul. Isi petunjuk transfer dan, bila dipakai, unggah gambar QRIS milik tim. Verifikasi bukti dilakukan manual. Gambar QRIS dan bukti pembayaran berada di penyimpanan privat.

## 2. Deploy ke Vercel

1. Ekstrak ZIP dan unggah isi direktori `jajanpintar` ke repositori kamu. Pastikan `web/config.js` sudah berisi konfigurasi proyek sendiri.
2. Impor repositori di Vercel. Pilih **Root Directory** `web`, **Framework Preset** `Other`, lalu biarkan **Build Command** dan **Output Directory** pada pengaturan bawaan.
3. Deploy. Buka URL HTTPS yang dihasilkan dan tambahkan URL itu di pengaturan redirect Supabase.
4. Di Chrome Android, buka URL tersebut dan pilih **Instal** dari menu Chrome. Di halaman Profil Toko juga tersedia tombol **Instal**. Pencatatan memerlukan internet. Jika koneksi putus saat membuka ulang aplikasi, PWA menampilkan halaman offline. [Panduan pemasangan Chrome Android](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid)

Vercel Hobby ditujukan untuk penggunaan pribadi atau nonkomersial. Saat mulai menjual langganan JajanPintar, gunakan paket deployment yang mendukung penggunaan komersial. [Ketentuan Vercel](https://vercel.com/legal/terms)

## 3. Alur penggunaan

1. **Pemilik** membuat toko setelah masuk. Uji coba 14 hari dimulai ketika toko dibuat. Nomor WhatsApp dengan kode negara diperlukan untuk membuka katalog publik.
2. Buat produk dan konfigurasikan satuan, harga, foto, serta visibilitas katalog. Catat stok masuk sebelum menjual.
3. Catat transaksi beberapa produk sekaligus atau rekap transaksi yang belum dicatat. Gunakan tanggal sebenarnya dalam WIB. Produk yang sama bisa masuk beberapa baris jika harga jual berbeda.
4. Dari riwayat, buka detail untuk mengoreksi atau membatalkan dengan alasan. Sistem menyimpan versi sebelumnya dan menyesuaikan stok serta omzet. Stok yang kurang ditolak. Barang yang baru dititipkan dicatat sebagai penjualan setelah pihak titip jual mengonfirmasi barang laku.
5. Bagikan tautan katalog dari dashboard atau profil. Produk yang ditayangkan mendapat label **Habis** saat stok nol.
6. Pemilik mengunggah bukti pembayaran Rp25.000 melalui **Langganan**. Admin memeriksa bukti dan menyetujui atau menolak. Persetujuan menambah 30 hari dari akhir masa aktif atau waktu persetujuan, mana yang lebih akhir.
7. Setelah masa aktif dan tambahan tiga hari berakhir, pencatatan dan katalog dijeda. Pemilik tetap bisa melihat riwayat internal dan mengirim bukti pembayaran untuk mengaktifkan kembali langganan.

### Cek setelah deploy

- Masukkan stok 10 paket beku dan 20 buah matang, lalu jual 2 paket serta 5 buah. Pastikan stok menjadi 8 paket dan 15 buah serta omzet sesuai harga.
- Coba masukkan penjualan melebihi stok, koreksi penjualan yang ada, lalu batalkan. Periksa stok, dashboard, dan riwayat koreksinya.
- Buka katalog dari perangkat atau jendela yang belum login. Periksa tombol WhatsApp dan label **Habis**.
- Masuk memakai pemilik toko berbeda. Pastikan datanya terpisah.
- Unggah bukti sebagai pemilik, lalu setujui sebagai admin. Pastikan masa aktif bertambah sekali.
- Pasang JajanPintar dari Chrome di HP untuk memeriksa ikon dan tampilan aplikasi dari layar utama.
