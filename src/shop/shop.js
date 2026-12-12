// Merch shop: product cards, a 3D viewer for each product (Blender models), a cart kept in localStorage,
// and an order message sent to WhatsApp when the committee sets a number, otherwise to Instagram DM.
import { toast } from '../ui/chrome.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const KEY = 'breathe-cart-v1';
const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
const priceText = (p) => (typeof p === 'number' ? rupiah.format(p) : 'Harga diumumkan di @poa.breathe');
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

  // cards
  grid.innerHTML = '';
  for (const item of data.items) {
    const v0 = item.variants[0];
    const card = document.createElement('article');
    card.className = 'card glass';
    card.innerHTML = `
      <div class="card__media">${pic(v0.image, 480, item.name)}<span class="card__badge">3D</span></div>
      <div class="card__body">
        <p class="card__kind"></p><h3 class="card__name"></h3><p class="card__price"></p>
        <button class="card__btn" type="button">Lihat dan pilih</button>
      </div>`;
    $('.card__kind', card).textContent = item.kind;
    $('.card__name', card).textContent = item.name;
    $('.card__price', card).textContent = priceText(item.price);
    $('.card__btn', card).addEventListener('click', () => openProduct(item));
    grid.append(card);
    // cards lean toward the pointer, with a soft glare where the light would catch
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      card.addEventListener('pointermove', (e) => {
        const r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        card.style.transform = `perspective(900px) rotateX(${(-y * 7).toFixed(2)}deg) rotateY(${(x * 9).toFixed(2)}deg) translateY(-4px)`;
        card.style.setProperty('--gx', `${(x + 0.5) * 100}%`);
        card.style.setProperty('--gy', `${(y + 0.5) * 100}%`);
      });
      card.addEventListener('pointerleave', () => (card.style.transform = ''));
    }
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
      li.innerHTML = `${pic(v.image, 480)}<div><strong></strong><small></small></div>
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
