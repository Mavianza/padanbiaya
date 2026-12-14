# Dependensi yang disertakan

Aplikasi menggunakan build global produksi resmi Vue 3.5.24 dari paket npm `vue@3.5.24`.

- Asal: https://registry.npmjs.org/vue/-/vue-3.5.24.tgz
- Berkas: `vendor/vue.global.prod.js`
- SHA-256: `9847847474877fae5997b30db1674c99d3f8ae36b475af3224a1f79c274530a9`
- Lisensi: MIT, salinan teks lisensi asli tersedia di `vendor/VUE-LICENSE.txt`.

Build global digunakan tanpa CDN atau server. Tidak ada perubahan pada berkas vendor. Versi paket juga dipatok di package-lock.json untuk pemeriksaan/reproduksi. Playwright dan Chromium hanya digunakan untuk pengujian dan tidak disertakan dalam ZIP, begitu pula node_modules.
