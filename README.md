# BREATHE · Point of Action FK Unsri 2026

Situs resmi PoA BREATHE (Building Respiratory Education and Awareness Towards Healthier Environment), proyek pertama ASTRAMEDICA, Pendidikan Dokter FK Unsri angkatan 2026.

Isi situs:

- halaman utama dengan paru-paru 3D yang bernapas, filosofi logo, Ruri dan Ora, edukasi ISPA, info Day 1 dan Day 2, merch, feed Instagram, perjalanan, dan susunan panitia
- toko merch dengan pratinjau 3D, keranjang, dan pesanan yang dikirim lewat WhatsApp atau DM Instagram
- `/panitia/` untuk cek penempatan, susunan lengkap, dan tautan kerja panitia

Warna mengikuti palet divisi Design: Soft Butter `#FFEEB5`, Deep Navy `#1A2D54`, Cherry Red `#DD083D`, dan putih.

## Menjalankan

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # hasil ada di dist/
```

## Mengganti isi tanpa menyentuh kode

| Yang diganti | File |
| --- | --- |
| Harga, nama, dan deskripsi merch | `public/data/merch.json` (`price` berupa angka rupiah, `null` berarti harga belum diumumkan) |
| Nomor WhatsApp pemesanan | `public/data/merch.json` bagian `order.whatsapp`, contoh `6281234567890`. Kalau kosong, pesanan diarahkan ke DM Instagram |
| Pilihan pengambilan merch | `public/data/merch.json` bagian `pickup` |
| BPH, koordinator, staf, tautan kerja | `public/data/panitia.json` |
| Kunci pengumuman staf | `public/data/panitia.json` bagian `config.announceAt`, contoh `"2027-01-02T19:00:00+07:00"` |
| Foto pin | `public/img/merch/` (nama file sama, versi `-480` dan `-900`, format WebP dan AVIF) |
| Desain stiker set (3 desain, 5,5 x 5,5 cm) | simpan PNG persegi di `design/merch/sticker-logo.png`, `sticker-ruri.png`, `sticker-ora.png`, lalu jalankan `python scripts/build-sticker-set.py` |

Teks halaman utama ada langsung di `index.html`.

## 3D dan aset

Paru-paru 3D, stiker dekorasi, dan model merch dibuat di Blender 5.3 lewat skrip, jadi bisa dibangun ulang kapan saja.

```bash
python scripts/trace-logo.py            # baca logo resmi, tulis geometri ke blender/data/logo_geo.json
node scripts/build-logo-svg.mjs         # logo SVG di public/brand/
node scripts/build-line-art.mjs         # garis logo untuk adegan sketsa
python scripts/inflate.py lungs         # bentuk paru-paru yang mengembang dari garis logo
python scripts/inflate.py decor
blender -b --factory-startup --python blender/build_lungs.py -- --blend
blender -b --factory-startup --python blender/build_decor.py
python scripts/build-merch-art.py       # gambar cetak pin (mockup)
python scripts/build-sticker-set.py     # tekstur stiker set (mockup)
blender -b --factory-startup --python blender/build_merch.py -- --render
blender -b blender/lungs.blend --python blender/render_og.py
python scripts/build-og.py              # gambar share 1200x630
npm run models                          # optimasi GLB ke public/models/
npm run images                          # WebP, AVIF, ikon
```

Skrip Python butuh `numpy`, `opencv-python-headless`, `scipy`, `scikit-image`, `pillow`, dan `fonttools`. Potongan maskot (`scripts/cutout-mascots.py`) juga butuh `rembg`.

Animasi `Assemble` (bagian logo terbang lalu menyatu) dan `Bloom` (kelopak bunga mekar) dibuat sebagai action di Blender. Shape key `Inhale` membuat paru-paru mengembang saat menarik napas. Di situs, ketiganya digerakkan oleh scroll, tombol tahan napas, dan klik.

## Deploy ke Netlify

Sambungkan repo ini di Netlify. Pengaturannya sudah ada di `netlify.toml`: perintah build `npm run build`, folder publish `dist`.

## Kredit

Logo, maskot Ruri dan Ora, dan semua desain feed dibuat oleh Divisi Design PoA BREATHE 2026. Situs ini memakai karya mereka dari Instagram [@poa.breathe](https://www.instagram.com/poa.breathe/).
