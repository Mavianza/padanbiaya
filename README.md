# PadanBiaya — Laboratorium Penugasan

PadanBiaya membantu mahasiswa Riset Operasional dan developer menyelesaikan *assignment problem*: memilih satu tugas berbeda untuk setiap personel dengan total biaya minimum atau skor maksimum. Tidak hanya memberikan angka akhir, aplikasi juga memeriksa bukti optimalitas dan menjelaskan ketika pasangan yang diizinkan tidak cukup.

Proyek harian 15 Desember 2026. Aplikasi web offline dengan Vue 3.5.24, JavaScript, HTML, dan CSS. Seluruh data contoh adalah sintetis, bukan hasil pengamatan atau data mahasiswa sungguhan.

![Hasil penugasan minimum dengan matriks terpilih dan sertifikat dual](docs/hasil.webp)

## Cara menjalankan

1. Ekstrak ZIP atau unduh seluruh repositori, termasuk folder `vendor/`.
2. Buka `index.html` dengan Chrome atau Edge versi modern. Tidak perlu server, Node.js, instalasi dependensi, maupun internet untuk menggunakan antarmuka.
3. Klik **Muat contoh**, atau tentukan jumlah personel dan tugas, ubah label, serta isi matriks.
4. Pilih tujuan **Minimalkan biaya** atau **Maksimalkan skor**, lalu klik **Hitung optimum**.
5. Baca pasangan yang dipilih, nilai objektif, sertifikat optimalitas, potensial, matriks slack, dan jejak augmentasi.
6. Gunakan **CSV hasil** untuk daftar pasangan, **Bukti JSON** untuk laporan dan sertifikat, atau **Unduh model** untuk cadangan masukan. **Buka JSON** memulihkan model yang valid.

Klik **Contoh buntu** lalu hitung untuk melihat saksi ketidaklayakan. Anda bisa mengubah satu pasangan yang dilarang menjadi nilai yang diizinkan dan menghitung lagi.

## Fitur utama

- Editor matriks persegi atau persegi panjang 1–12 × 1–12, nama dapat diedit, dan X menandai pasangan yang tidak diizinkan.
- Solver Hungarian primal-dual untuk biaya minimum dan skor maksimum tanpa mengubah sel terlarang menjadi biaya penalti.
- Bukti optimalitas yang diperiksa secara terpisah, termasuk potensial u/v, slack, batas objektif, dan daftar augmentasi. Jika tidak layak, aplikasi menunjukkan subset personel dengan tetangga tugas yang tidak cukup (saksi Hall).
- Simpan dan pulihkan model lokal, impor/ekspor JSON, ekspor penugasan CSV, serta laporan JSON yang dapat diverifikasi ulang dengan verifikator Node.js opsional.

## Contoh input dan hasil

Satuan nilai mengikuti model pengguna (misalnya menit atau skor). Contoh sintetis memiliki empat personel dan lima tugas:

| Personel | Dokumentasi | Desain | Pengujian | Presentasi | Cadangan |
| --- | ---: | ---: | ---: | ---: | ---: |
| Tim A | 9 | 2 | 7 | X | 10 |
| Tim B | 6 | 4 | 3 | 7 | 9 |
| Tim C | 5 | 8 | 1 | 8 | 6 |
| Tim D | 7 | 6 | 9 | 4 | 12 |

**Minimum:** Tim A → Desain (2), Tim B → Dokumentasi (6), Tim C → Pengujian (1), Tim D → Presentasi (4). Total **13**, batas bawah dual **13**, gap **0**. Cadangan tidak terpakai.

**Maksimum:** Tim A → Dokumentasi (9), Tim B → Presentasi (7), Tim C → Desain (8), Tim D → Cadangan (12). Total **36**, batas atas dual **36**, gap **0**. Pengujian tidak terpakai.

Model buntu berisi Tim A dan Tim B yang sama-sama hanya boleh mengerjakan Dokumentasi. Saksi S memiliki 2 personel, tetapi seluruh tetangganya N(S) hanya 1 tugas. Tidak ada penugasan lengkap, meskipun setiap personel memiliki setidaknya satu pilihan. Mengizinkan Tim B mengerjakan Desain dengan nilai 2 membuat contoh buntu kembali layak dengan biaya minimum 8.

![Contoh buntu dengan baris saksi dan tetangga tugas disorot](docs/buntu.webp)

## Pendalaman teknis: membuktikan solusi optimum

**Jaminan perilaku:** aplikasi tidak menampilkan atau mengekspor penugasan sebagai optimum jika terdapat personel yang tidak terpasang, tugas terpilih ganda, pasangan terlarang, atau sertifikat matematis tidak cocok. Pada model valid yang tidak memiliki penugasan lengkap, aplikasi hanya menampilkan ketidaklayakan setelah memeriksa saksi Hall.

Untuk matriks dengan n personel dan m tugas:

1. Semua personel harus memperoleh tepat satu tugas; setiap tugas boleh dipakai paling banyak sekali. Tidak semua tugas wajib terpilih.
2. Solver Hungarian menggunakan potensial baris u dan kolom v, slack tiap kolom, serta jalur augmentasi. Tiap iterasi memperluas matching satu personel; pasangan sebelumnya dapat berubah. Pasangan terlarang tidak dimasukkan ke pencarian.
3. Pada mode maksimum, semua skor sah ditransformasi menjadi biaya C′ = M − skor, dengan M sebagai skor sah terbesar (atau 0 jika tidak ada). Karena setiap solusi layak mempunyai tepat n pasangan, meminimalkan total C′ sama dengan memaksimalkan total skor. Pada mode minimum, C′ sama dengan biaya awal.
4. Solver membangun potensial sehingga u[i] + v[j] ≤ C′[i,j] untuk setiap pasangan sah, dengan v[j] ≤ 0. Untuk sembarang penugasan layak, total biaya C′ tidak kurang dari jumlah seluruh potensial u dan v. Hal ini berlaku juga saat tugas lebih banyak daripada personel, karena potensial kolom tidak positif.
5. Verifikator memeriksa kelaikan penugasan, semua pertidaksamaan dual, slack nol pada pasangan terpilih, potensial nol pada kolom yang tidak terpakai, dan kesamaan biaya primal dengan batas dual. Bila biaya penugasan mencapai batas bawah tersebut, tidak ada penugasan layak dengan biaya C′ yang lebih rendah. Untuk mode maksimum, batas diterjemahkan kembali menjadi batas atas skor asli n × M − dual.
6. Jika tidak ada jalur augmentasi, personel yang terjangkau melalui jalur alternating menghasilkan subset S. Verifikator menghitung ulang semua tugas sah N(S) dan memastikan |S| > |N(S)|. Karena tugas tidak boleh dipakai ganda, subset ini tidak bisa seluruhnya dipasangkan. Saat n > m, seluruh personel bisa menjadi saksi langsung.

Pemilihan seri deterministik berdasarkan urutan baris/kolom; solusi optimum lain bisa juga ada. Implementasi memiliki kompleksitas O(n²m) untuk n ≤ m, dengan integer aman di JavaScript pada batas input. Jejak augmentasi memperlihatkan pasangan parsial setelah setiap personel ditambahkan, bukan prosedur penggarisan nol manual pada tabel Hungarian. Angka total sementara bukan batas optimum untuk model lengkap.

Bahan teknis (diakses 15 Desember 2026):

- [Columbia University — Hungarian Algorithm, IEOR 8100 Lecture 6](https://www.columbia.edu/~cs2035/courses/ieor8100.F12/lec6.pdf): formulasi matching berbobot, dual, dan reduced cost.
- [University of Michigan — Lecture 8, Hall's theorem](https://websites.umich.edu/mmustata/Slides_Lecture8_565.pdf): syarat ukuran tetangga pada matching bipartit.
- [Vue — Quick Start, global build](https://vuejs.org/guide/quick-start) dan [produksi](https://vuejs.org/guide/best-practices/production-deployment.html): penggunaan build global lokal tanpa langkah build.

Kode solver dan pemeriksaan sertifikat di proyek ini diimplementasikan sendiri. Literatur menjelaskan konsep algoritme; tidak ada klaim penelitian lapangan.

## Format model dan penyimpanan

Contoh file yang dapat diimpor tersedia di `examples/normal.json` dan `examples/buntu.json`. Format:

```json
{
  "version": 1,
  "objective": "min",
  "rows": ["P1", "P2"],
  "columns": ["T1", "T2"],
  "costs": [[1, 2], [1, null]]
}
```

- `objective` adalah `min` atau `max`.
- Nama personel dan tugas harus unik di kelompok masing-masing, peka huruf besar-kecil setelah trim dan normalisasi NFC, maksimal 40 karakter tanpa karakter kontrol/format.
- `costs` adalah matriks integer nonnegatif 0–1.000.000 atau `null` (terlarang). Pada UI, gunakan X, ×, atau kosong untuk `null`. Jumlah baris dan kolom masing-masing 1–12; file model JSON maksimal 64 KiB.
- Pengurangan dimensi draf menghapus baris/kolom terakhir; sel baru terlarang sampai diisi. Jumlah personel boleh melebihi tugas, tetapi model tersebut tidak layak.
- Model valid disimpan saat **Hitung optimum**, **Simpan model**, atau impor berhasil. Saat halaman dibuka lagi, model terakhir dipulihkan tanpa menganggap hasil lama masih berlaku. Penyimpanan yang diblokir tidak menghalangi perhitungan; gunakan backup JSON.
- Mengubah draf membatalkan hasil yang sedang ditampilkan. Impor rusak tidak mengganti draf, hasil, atau model terakhir yang valid. Pada URL `file:`, cakupan localStorage dapat berbeda antarbrowser/lokasi file. Gunakan ekspor JSON sebagai cadangan portabel.
- CSV hanya tersedia untuk penugasan optimum terverifikasi, berisi personel, tugas, nilai, dan tujuan. Label yang menyerupai formula spreadsheet diawali apostrof pada CSV; representasi label tersebut bisa berubah. Bukti JSON menyertakan model asli, hasil, sertifikat, jejak, dan matriks slack bila layak.

## Verifikasi laporan tanpa antarmuka (opsional)

Jika Node.js 20+ tersedia, laporan `padanbiaya-bukti.json` yang telah diunduh bisa diperiksa lagi tanpa menjalankan pencarian:

```sh
node scripts/verify-report.cjs padanbiaya-bukti.json
```

Atau `npm run verify -- padanbiaya-bukti.json`. Berkas dapat ditunjuk lewat path absolut. Verifikator menghitung ulang kendala/selisih dan tidak memercayai flag `valid` di laporan. Exit code 0 berarti bukti valid; 1 berarti pembacaan atau validasi gagal; 2 berarti argumen tidak sesuai. Format laporan maksimal 256 KiB.

Pemeriksaan ini membuktikan optimalitas atau ketidaklayakan **untuk model yang terdapat di laporan**; bukan autentikasi kriptografis atau bukti riwayat kapan/dari siapa model dibuat. Jejak augmentasi bersifat penjelas dan tidak menjadi bagian syarat matematis yang diperiksa ulang.

## Struktur

| Bagian | Tanggung jawab |
| --- | --- |
| `src/solver.js` | Validasi, Hungarian, saksi Hall, verifikator, matriks slack |
| `src/project.js` | Konversi draf, validasi JSON, penyimpanan, ekspor dan pemeriksaan laporan |
| `src/app.js` | State Vue, interaksi, dan alur impor/ekspor |
| `index.html`, `style.css` | Editor matriks dan tampilan hasil responsif |
| `scripts/verify-report.cjs` | Verifikasi bukti dari berkas JSON melalui Node.js |
| `vendor/` | Build Vue 3.5.24 resmi dan lisensinya |
| `tests/` | Tes mesin dan integrasi browser |

## Pengujian

Aplikasi dapat digunakan langsung tanpa Node. Untuk pengujian mesin dan sintaks JavaScript, gunakan Node.js 20 atau lebih baru:

```sh
npm run check
npm test
```

Vue telah disertakan. Bila ingin memeriksa ulang asal dependensi, jalankan `npm ci --ignore-scripts` untuk mengunduh versi yang terkunci di `package-lock.json`, kemudian bandingkan `node_modules/vue/dist/vue.global.prod.js` dengan `vendor/vue.global.prod.js`.

Untuk tes browser opsional:

```sh
python -m pip install -r requirements-test.txt
python -m playwright install chromium
python -B tests/browser.py
```

Variabel lingkungan `PADANBIAYA_CHROMIUM` dapat menunjuk executable Chromium alternatif; `PADANBIAYA_SHOTS` menentukan direktori screenshot.

Pada 15 Desember 2026, **23 tes Node.js dan 6 tes integrasi browser telah lulus**. Dua tes oracle membandingkan min/max dengan enumerasi lengkap untuk 480 matriks acak berbenih tetap serta seluruh 729 matriks 2 × 3 yang berisi X/0/2 (total 2.418 kasus objektif). Tes juga mencakup seri biaya, maksimum, pasangan terlarang, nilai batas, dimensi tidak layak, sertifikat/saksi yang dipalsukan serta verifikator berkas, impor invalid, pemulihan localStorage, penyimpanan diblokir, dan unduhan CSV/JSON aktual. Tes browser berjalan menggunakan file lokal dalam mode offline tanpa permintaan HTTP(S), Chromium 158 pada Linux. Tampilan asli ditinjau pada 1366 × 768 dan simulasi ponsel 390 px; diuji juga lebar 320 px tanpa overflow dokumen (matriks dapat digulir horizontal).

Lihat [tampilan mode maksimum](docs/maksimum.webp) dan [tampilan mobile](docs/ponsel.webp).

## Batasan

Alat ini menyelesaikan model penugasan satu-ke-satu yang wajib mencakup sisi personel. Tidak menambah dummy otomatis, tidak mendukung kapasitas lebih dari satu, biaya pecahan, atau penugasan opsional. Untuk kasus yang lebih luas seperti transshipment, penjadwalan dengan banyak shift, atau target ganda, gunakan model optimasi lain. Ukuran dibatasi untuk menjaga editor mudah digunakan. Pengujian pada Chrome/Edge Windows dan perangkat ponsel fisik belum dilakukan.

Aplikasi tidak mengirim data ke jaringan. Vue resmi 3.5.24 dibundel untuk penggunaan offline; informasi lisensi dan hash tersedia di [THIRD_PARTY.md](THIRD_PARTY.md).
