import '@fontsource/lilita-one/400.css';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource/ibm-plex-mono/400.css';
import './styles/base.css';
import './styles/panitia.css';

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

// lowercase, no punctuation, single spaces: "M. Fakhri Al-Amin" -> "m fakhri al amin"
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function buildIndex(data) {
  const people = [];
  const add = (name, role, unit) => name && people.push({ name, role, unit, keys: [norm(name), ...(data.aliases?.[name] || []).map(norm)] });
  data.bph.forEach((m) => add(m.name, m.role || 'BPH', 'Badan Pengurus Harian'));
  data.divisions.forEach((d) => {
    add(d.koor, 'Koordinator', d.name);
    add(d.wakoor, 'Wakil koordinator', d.name);
    (d.staf || []).forEach((n) => add(n, 'Staf', d.name));
  });
  return people;
}

function search(people, q) {
  const tokens = norm(q).split(' ').filter((t) => t.length > 1);
  if (!tokens.length) return [];
  return people
    .map((p) => {
      const words = p.keys.join(' ').split(' ');
      // a token matches a word when one starts with the other or they differ by one letter
      const hits = tokens.filter((t) => words.some((w) => w.startsWith(t) || t.startsWith(w) || near(w, t)));
      return { p, score: hits.length / tokens.length };
    })
    .filter((r) => r.score >= (tokens.length > 1 ? 0.66 : 1))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((r) => r.p);
}

function near(a, b) {
  if (Math.abs(a.length - b.length) > 1 || a.length < 4) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      if (++edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

async function main() {
  let data;
  try {
    data = await (await fetch('/data/panitia.json')).json();
  } catch {
    $('[data-result]').textContent = 'Data panitia belum bisa dimuat. Coba muat ulang halaman.';
    return;
  }
  const cfg = data.config || {};
  $('[data-stage]').textContent = cfg.stage ? `Tahap: ${cfg.stage}` : '';
  const contact = $('[data-contact]');
  if (cfg.email) {
    const a = el('a', null, cfg.email);
    a.href = `mailto:${cfg.email}`;
    contact.append(a);
  }

  // optional lock until the announcement time
  const lock = $('[data-lock]');
  const form = $('[data-search]');
  const openAt = cfg.announceAt ? new Date(cfg.announceAt).getTime() : 0;
  const locked = () => openAt && Date.now() < openAt;
  if (locked()) {
    form.hidden = true;
    lock.hidden = false;
    const tick = () => {
      const s = Math.max(0, Math.floor((openAt - Date.now()) / 1000));
      if (!s) return location.reload();
      lock.textContent = `Pengumuman dibuka ${new Date(openAt).toLocaleString('id-ID', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Asia/Jakarta' })} WIB. Sisa ${Math.floor(s / 3600)} jam ${Math.floor((s % 3600) / 60)} menit ${s % 60} detik.`;
      setTimeout(tick, 1000);
    };
    tick();
  }

  const people = buildIndex(data);
  const result = $('[data-result]');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = new FormData(form).get('q');
    const found = search(people, String(q));
    result.innerHTML = '';
    if (!found.length) {
      const card = el('div', 'pn__card glass');
      card.append(el('h2', null, 'Nama belum ketemu'));
      card.append(el('p', null, cfg.staffPending ? 'Daftar staf belum diumumkan. Coba lagi setelah pengumuman berikutnya, atau tanya di grup LINE panitia.' : 'Coba ketik dengan ejaan lain atau gunakan dua kata dari nama lengkapmu.'));
      result.append(card);
      return;
    }
    found.forEach((p) => {
      const card = el('div', 'pn__card glass');
      card.append(el('p', 'mono', 'Selamat!'));
      card.append(el('h2', null, p.name));
      card.append(el('p', null, `${p.role}, ${p.unit}`));
      result.append(card);
    });
    if (cfg.lineGroup) {
      const a = el('a', 'btn btn--butter', 'Gabung grup LINE panitia');
      a.href = cfg.lineGroup;
      a.target = '_blank';
      a.rel = 'noopener';
      result.append(a);
    }
  });

  // structure
  const grid = $('[data-structure]');
  const bph = el('article', 'unit unit--bph glass');
  bph.append(el('p', 'unit__code', 'BPH'), el('h3', null, 'Badan Pengurus Harian'));
  const ul = el('ul');
  data.bph.forEach((m) => {
    const li = el('li');
    li.append(el('small', null, m.role || 'BPH'), el('span', null, m.name));
    ul.append(li);
  });
  bph.append(ul);
  grid.append(bph);
  data.divisions.forEach((d) => {
    const card = el('article', 'unit glass');
    card.append(el('p', 'unit__code', d.code), el('h3', null, d.name + (d.nick ? ` (${d.nick})` : '')));
    if (d.blurb) card.append(el('p', 'unit__blurb', d.blurb));
    const dl = el('dl');
    const row = (k, v) => {
      const div = el('div');
      div.append(el('dt', null, k), el('dd', null, v || 'Menyusul'));
      dl.append(div);
    };
    row('Koordinator', d.koor);
    row('Wakil koordinator', d.wakoor);
    row('Staf', d.staf?.length ? d.staf.join(', ') : cfg.staffPending ? 'Diumumkan menyusul' : 'Menyusul');
    card.append(dl);
    grid.append(card);
  });

  // links
  const links = $('[data-links]');
  const group = (title, items, note) => {
    const box = el('article', 'pn__group glass');
    box.append(el('h3', null, title));
    if (note) box.append(el('p', 'pn__note', note));
    const list = el('ul');
    (items || []).forEach((it) => {
      const li = el('li');
      if (it.href) {
        const a = el('a', null, it.title);
        a.href = it.href;
        if (!it.href.startsWith('#') && !it.href.startsWith('mailto:')) {
          a.target = '_blank';
          a.rel = 'noopener';
        }
        li.append(a);
      } else li.append(el('span', 'pn__soon', `${it.title} (menyusul)`));
      if (it.desc) li.append(el('small', null, it.desc));
      list.append(li);
    });
    box.append(list);
    links.append(box);
  };
  group('Divisi', data.links?.divisi);
  group('BPH', data.links?.bph);
  group('Kesekretariatan', data.links?.sekretariat, data.links?.sekretariatNote);
}

main();
