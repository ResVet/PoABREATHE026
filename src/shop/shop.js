// Merch shop: floating 3D products (showcase.js), a dialog with a hands-on 3D viewer, a cart kept in localStorage,
// and an order message sent to WhatsApp when the committee sets a number, otherwise to Instagram DM.
import { toast } from '../ui/chrome.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const KEY = 'breathe-cart-v1';
const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
const priceText = (p) => (typeof p === 'number' ? rupiah.format(p) : 'Harga diumumkan di @poa.breathe');
// a variant's still picture: a rendered product photo, or the print itself for the sticker set
const thumb = (v, alt = '') =>
  v.image ? pic(v.image, 480, alt) : `<img src="${v.thumb}" alt="${alt}" width="480" height="480" loading="lazy" decoding="async">`;
const pic = (name, size, alt = '') =>
  `<picture><source type="image/avif" srcset="/img/merch/${name}-${size}.avif"><img src="/img/merch/${name}-${size}.webp" alt="${alt}" width="${size}" height="${size}" loading="lazy" decoding="async"></picture>`;

// ---------------------------------------------------------------- cart state
function loadCart() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((i) => i && i.id && i.qty > 0) : [];
  } catch {
    return [];
  }
}

export async function setupShop() {
  const grid = $('[data-products]');
  const dlg = $('[data-product-dialog]');
  const cartDlg = $('[data-cart-dialog]');
  const countEls = $$('[data-cart-count]');

  // close buttons and click outside, for every dialog on the page
  $$('dialog').forEach((d) => {
    $('[data-close]', d)?.addEventListener('click', () => d.close());
    d.addEventListener('click', (e) => {
      if (e.target === d) d.close();
    });
  });

  let data;
  try {
    data = await (await fetch('/data/merch.json')).json();
  } catch {
    grid.innerHTML = '<p>Katalog belum bisa dimuat. Coba muat ulang halaman.</p>';
    return;
  }
  $('[data-shop-status]').textContent = data.statusLabel || 'Pre-order';
  $('[data-shop-note]').textContent = data.note || '';
  const byId = Object.fromEntries(data.items.map((i) => [i.id, i]));
  let cart = loadCart().filter((i) => byId[i.id]);
  const save = () => localStorage.setItem(KEY, JSON.stringify(cart));

  // the products float on the page with their name underneath; the 3D arrives when the section comes near,
  // and until then (or without WebGL) a still picture holds the same spot
  grid.innerHTML = '';
  const pieces = data.items.map((item, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'piece';
    el.style.setProperty('--i', i);
    el.innerHTML = `
      <span class="piece__space"><span class="piece__shadow"></span>${thumb(item.variants[0], item.name)}</span>
      <span class="piece__label">
        <span class="piece__kind"></span><span class="piece__name"></span><span class="piece__price"></span>
        <span class="piece__cta">Lihat dan pilih</span>
      </span>`;
    el.setAttribute('aria-label', `${item.name}. Lihat detail dan pilih`);
    $('.piece__kind', el).textContent = item.kind;
    $('.piece__name', el).textContent = item.name;
    $('.piece__price', el).textContent = priceText(item.price);
    grid.append(el);
    return { el, item };
  });
  const webgl = (() => {
    try {
      return !!document.createElement('canvas').getContext('webgl2');
    } catch {
      return false;
    }
  })();
  if (webgl) {
    const near = new IntersectionObserver(
      async ([e]) => {
        if (!e.isIntersecting) return;
        near.disconnect();
        const { createShowcase } = await import('./showcase.js');
        createShowcase({ root: grid, pieces, reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches, onOpen: openProduct });
      },
      { rootMargin: '900px 0px' },
    );
    near.observe(grid);
  } else {
    grid.classList.add('is-in');
    pieces.forEach(({ el, item }) => el.addEventListener('click', () => openProduct(item)));
  }

  // product dialog
  let viewer = null;
  const getViewer = async () => {
    if (!viewer) viewer = (await import('./viewer.js')).createViewer($('[data-viewer]'), { onHint: (t) => ($('[data-hint]').textContent = t) });
    return viewer;
  };
  let current;
  let variant;
  let qty = 1;
  const qtyOut = $('[data-p-qty]');
  async function openProduct(item) {
    current = item;
    variant = item.variants[0];
    qty = 1;
    qtyOut.textContent = '1';
    $('[data-p-kind]').textContent = item.kind;
    $('[data-p-name]').textContent = item.name;
    $('[data-p-desc]').textContent = item.desc;
    $('[data-p-price]').textContent = priceText(item.price);
    const fs = $('[data-p-variants]');
    fs.querySelectorAll('label').forEach((l) => l.remove());
    fs.hidden = item.variants.length < 2;
    item.variants.forEach((v, i) => {
      const l = document.createElement('label');
      l.innerHTML = `<input type="radio" name="variant" value="${v.id}" ${i === 0 ? 'checked' : ''}><span></span>`;
      $('span', l).textContent = v.label;
      $('input', l).addEventListener('change', async () => {
        variant = v;
        (await getViewer()).show(item.model, v);
      });
      fs.append(l);
    });
    dlg.showModal();
    const v = await getViewer();
    v.start();
    await v.show(item.model, variant);
    // ways to handle this product, with a one-line hint for each
    const box = $('[data-modes]');
    box.innerHTML = '';
    const modes = v.modes(item.model);
    modes.forEach((m, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = m.label;
      if (!m.action) b.setAttribute('aria-pressed', String(i === 0));
      b.addEventListener('click', () => {
        v.setMode(m.id);
        if (!m.action) box.querySelectorAll('[aria-pressed]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      });
      box.append(b);
    });
    $('[data-hint]').textContent = modes[0]?.hint || 'Seret untuk memutar';
  }
  $$('[data-qty]', dlg).forEach((b) =>
    b.addEventListener('click', () => {
      qty = Math.max(1, Math.min(50, qty + Number(b.dataset.qty)));
      qtyOut.textContent = String(qty);
    }),
  );
  $('[data-add]', dlg).addEventListener('click', () => {
    const key = `${current.id}:${variant.id}`;
    const line = cart.find((i) => i.key === key);
    if (line) line.qty += qty;
    else cart.push({ key, id: current.id, variant: variant.id, qty });
    save();
    renderCart();
    dlg.close();
    const btn = $('.btn-cart');
    btn.classList.remove('is-bump');
    void btn.offsetWidth;
    btn.classList.add('is-bump');
    toast(`${current.name} (${variant.label}) masuk keranjang.`);
  });
  dlg.addEventListener('close', () => viewer?.stop());
  window.addEventListener('resize', () => dlg.open && viewer?.resize());

  // cart drawer
  const list = $('[data-cart-items]');
  const pickup = $('[data-pickup]');
  (data.pickup || []).forEach((p) => pickup.append(new Option(p, p)));
  $$('[data-cart-open]').forEach((b) =>
    b.addEventListener('click', () => {
      renderCart();
      cartDlg.showModal();
    }),
  );
  function renderCart() {
    const n = cart.reduce((s, i) => s + i.qty, 0);
    countEls.forEach((el) => (el.textContent = String(n)));
    list.innerHTML = '';
    $('[data-cart-empty]').hidden = cart.length > 0;
    $('[data-cart-form]').hidden = cart.length === 0;
    let total = 0;
    let unknown = false;
    for (const line of cart) {
      const item = byId[line.id];
      const v = item.variants.find((x) => x.id === line.variant) || item.variants[0];
      if (typeof item.price === 'number') total += item.price * line.qty;
      else unknown = true;
      const li = document.createElement('li');
      li.className = 'cart__item';
      li.innerHTML = `${thumb(v)}<div><strong></strong><small></small></div>
        <div class="stepper"><button type="button" data-d="-1" aria-label="Kurangi">&minus;</button><output></output><button type="button" data-d="1" aria-label="Tambah">+</button></div>`;
      $('strong', li).textContent = item.name;
      $('small', li).textContent = `${v.label} · ${priceText(item.price)}`;
      $('output', li).textContent = String(line.qty);
      $$('[data-d]', li).forEach((b) =>
        b.addEventListener('click', () => {
          line.qty += Number(b.dataset.d);
          if (line.qty <= 0) cart = cart.filter((x) => x !== line);
          save();
          renderCart();
        }),
      );
      list.append(li);
    }
    $('[data-cart-total]').textContent = cart.length
      ? unknown
        ? `Total menyusul setelah harga diumumkan${total ? ` (sementara ${rupiah.format(total)})` : ''}.`
        : `Total ${rupiah.format(total)}`
      : '';
    const wa = (data.order?.whatsapp || '').replace(/\D/g, '');
    $('[data-cart-how]').textContent = wa
      ? 'Pesananmu akan dibuka di WhatsApp panitia. Tinggal kirim.'
      : `Pesananmu akan disalin, lalu DM Instagram @${data.order?.instagram || 'poa.breathe'} terbuka. Tempel dan kirim.`;
  }

  $('[data-cart-form]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const lines = cart.map((l) => {
      const item = byId[l.id];
      const v = item.variants.find((x) => x.id === l.variant) || item.variants[0];
      return `- ${item.name} (${v.label}) x${l.qty}`;
    });
    const msg = [
      'Halo panitia BREATHE, saya mau pesan merch:',
      ...lines,
      '',
      `Nama: ${f.get('nama')}`,
      `WhatsApp: ${f.get('wa')}`,
      f.get('asal') ? `Asal: ${f.get('asal')}` : null,
      `Pengambilan: ${f.get('ambil')}`,
      f.get('catatan') ? `Catatan: ${f.get('catatan')}` : null,
    ]
      .filter((x) => x !== null)
      .join('\n');
    const wa = (data.order?.whatsapp || '').replace(/\D/g, '');
    if (wa) {
      window.open(`https://wa.me/${wa}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
      return;
    }
    try {
      await navigator.clipboard.writeText(msg);
      toast('Pesanan disalin. Tempel di DM Instagram yang baru terbuka.', 6000);
    } catch {
      toast('Salin daftar pesanan dari keranjang, lalu kirim lewat DM Instagram.', 6000);
    }
    window.open(`https://ig.me/m/${data.order?.instagram || 'poa.breathe'}`, '_blank', 'noopener');
  });

  renderCart();
}
