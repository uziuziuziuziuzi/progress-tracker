// Uređivanje aktivnosti: dugi pritisak na krofnu ili OPCIJE -> Aktivnosti.
Object.assign(IKONE, {
  book: 'M4 5a3 3 0 013-2h13v16H7a3 3 0 00-3 2zM4 5v16',
  music: 'M9 18V5l11-2v13M3 18a3 3 0 106 0a3 3 0 10-6 0M14 16a3 3 0 106 0a3 3 0 10-6 0',
  heart: 'M12 20C4 14 3 10 3 8a4.5 4.5 0 019-1 4.5 4.5 0 019 1c0 2-1 6-9 12z',
  pen: 'M4 20l4-1L20 7l-3-3L5 16z',
});
const BOJE = ['#A78BFA','#C084FC','#E879F9','#F472B6','#FB7185','#F87171','#FB923C','#FBBF24','#FACC15','#A3E635',
  '#4ADE80','#34D399','#2DD4BF','#22D3EE','#38BDF8','#60A5FA','#818CF8','#D6A77A','#94A3B8','#F2EFF5'];

// Posle izmene osvežavamo ekran na kom si bio.
async function posleIzmene() {
  zatvori();
  if (el('lista-akt').closest('section').hidden) await ucitaj();
  else await prikaziAktivnosti();
}

function formaAktivnosti(a) {                       // bez argumenta = nova
  otvorena = null;
  const zauzete = new Set(sveAktivnosti.filter(x => !x.archived && x.id !== a?.id).map(x => x.color.toUpperCase()));
  let ikona = a?.icon || 'star', boja = a?.color || BOJE.find(c => !zauzete.has(c)) || BOJE[0];
  const f = document.createElement('form');
  f.innerHTML = `<h2>${a ? 'Uredi aktivnost' : 'Nova aktivnost'}</h2>
    <label>Naziv<input name="naziv" maxlength="20" required></label>
    <div class="izbor" data-ikone></div><div class="izbor" data-boje></div>
    <small>Dnevni cilj (min)</small><div class="par"><div class="tocak"></div></div>
    ${a && !a.archived ? '<button type="button" class="tiho" data-arhiva>Arhiviraj</button>' : ''}
    <div class="brzo"><button type="button" class="tiho" data-otkazi>Otkaži</button><button>Sačuvaj</button></div>`;
  f.elements.naziv.value = a?.name || '';

  const ikone = f.querySelector('[data-ikone]'), boje = f.querySelector('[data-boje]');
  const oznaci = () => {
    for (const b of ikone.children) b.style.color = b.value === ikona ? boja : 'var(--muted)';
    for (const b of [...ikone.children, ...boje.children]) b.classList.toggle('ovde', b.value === ikona || b.value === boja);
  };
  const dugme = (kutija, vrednost, klik) => {
    const b = document.createElement('button');
    b.type = 'button'; b.value = vrednost; b.setAttribute('aria-label', vrednost);
    b.addEventListener('click', () => { klik(); oznaci(); });
    kutija.append(b);
    return b;
  };
  for (const k in IKONE) dugme(ikone, k, () => ikona = k).innerHTML = `<svg viewBox="0 0 24 24"><path d="${IKONE[k]}"/></svg>`;
  for (const c of BOJE) {
    const b = dugme(boje, c, () => boja = c);
    b.style.background = c;
    if (zauzete.has(c)) { b.disabled = true; b.title = 'Boja je već zauzeta'; }   // zauzeta boja se ne bira
  }
  oznaci();

  el('sloj').replaceChildren(f);
  el('sloj').classList.add('otvoren');
  const cilj = tocak(f.querySelector('.tocak'), 0, 600);
  cilj.set(a?.daily_goal_min ?? 30);

  const izvrsi = posao => saljiFormu(f, async () => { await posao(); await posleIzmene(); });
  f.querySelector('[data-otkazi]').addEventListener('click', zatvori);
  f.querySelector('[data-arhiva]')?.addEventListener('click', () => izvrsi(async () => {
    await red;                                       // sačekaj upise tajmera koji su u toku
    const radi = (await citajSesije()).find(s => s.activity_id === a.id && s.status !== 'saved');
    if (radi?.status === 'running') await zavrsi(radi, 'saved');
    else if (radi) await proveri(db.from('sessions').update({ status: 'saved' }).eq('id', radi.id));
    await proveri(db.from('activities').update({ archived: true }).eq('id', a.id));
  }));
  f.addEventListener('submit', e => {
    e.preventDefault();
    izvrsi(async () => {
      const izmena = { name: f.elements.naziv.value.trim(), icon: ikona, color: boja, daily_goal_min: cilj.get() };
      if (!izmena.name) throw new Error('Upiši naziv.');
      const { error } = await (a ? db.from('activities').update(izmena).eq('id', a.id)
        : db.from('activities').insert({ ...izmena, sort_order: sveAktivnosti.length }));
      if (error) throw error.code === '23505' ? new Error('Taj naziv već postoji.') : error;
    });
  });
}

async function prikaziAktivnosti() {
  try {
    aktivnosti = await citajAktivnosti();
    el('lista-akt').replaceChildren(...sveAktivnosti.map(a => {
      const b = document.createElement('button');
      b.textContent = a.name + (a.archived ? ' (arhivirano, dodirni da vratiš)' : '');
      b.style.color = a.archived ? 'var(--muted)' : a.color;
      b.addEventListener('click', async () => {
        if (!a.archived) return formaAktivnosti(a);
        try {
          // ako je njena boja u međuvremenu zauzeta, dobija prvu slobodnu
          const zauz = new Set(aktivnosti.map(x => x.color.toUpperCase()));
          const izmena = { archived: false };
          if (zauz.has(a.color.toUpperCase())) izmena.color = BOJE.find(c => !zauz.has(c)) || a.color;
          await proveri(db.from('activities').update(izmena).eq('id', a.id)); await prikaziAktivnosti();
        }
        catch (e) { greska(e); }
      });
      return b;
    }));
  } catch (e) { greska(e, NIJE_UCITANO); }
}
el('otvori-akt').addEventListener('click', () => { prikazi('aktivnosti'); prikaziAktivnosti(); });
el('nova-akt').addEventListener('click', () => formaAktivnosti());

// ---------- režim uređivanja (kao na iPhone-u) ----------
// Dugi pritisak: krofne se tresu. Prevlačenje menja redosled, dodir otvara izmenu.
{
  const k = el('krofne'), gotovo = el('gotovo');
  let cekanje, vuce = null, start, hvatX, hvatY, pomereno = false, preskoci = false;
  const uredjuje = () => k.classList.contains('uredjivanje');
  const rezim = da => { k.classList.toggle('uredjivanje', da); gotovo.hidden = !da; };
  const redniBroj = d => Number(d.style.order);

  function uhvati(d, x, y) {
    // svaka krofna dobija broj mesta; CSS "order" ih ređa bez premeštanja elemenata
    if (!d.style.order) [...k.children].forEach((c, i) => c.style.order = i);
    const r = d.getBoundingClientRect();
    vuce = d; hvatX = x - r.left; hvatY = y - r.top; pomereno = false;
    d.classList.add('vuce');
  }

  function prati(x, y) {
    // ako je prst iznad drugog mesta, ostale se pomeraju da naprave prostor
    const meta = [...k.children].find(c => {
      const r = c.getBoundingClientRect();
      return c !== vuce && x > r.left && x < r.right && y > r.top && y < r.bottom;
    });
    if (meta) {
      const od = redniBroj(vuce), na = redniBroj(meta);
      for (const c of k.children) {
        const n = redniBroj(c);
        if (od < na && n > od && n <= na) c.style.order = n - 1;
        if (od > na && n >= na && n < od) c.style.order = n + 1;
      }
      vuce.style.order = na;
    }
    vuce.style.transform = '';
    const r = vuce.getBoundingClientRect();
    vuce.style.transform = `translate(${x - hvatX - r.left}px, ${y - hvatY - r.top}px) scale(1.1)`;
  }

  async function sacuvajRedosled() {
    const novi = [...k.children].sort((a, b) => redniBroj(a) - redniBroj(b))
      .map(d => aktivnosti.find(a => a.id === d.dataset.id));
    try {
      // upisuju se samo one koje su promenile mesto, sve istovremeno
      await Promise.all(novi.map(async (a, n) => {
        if (!a || a.sort_order === n) return;
        await proveri(db.from('activities').update({ sort_order: n }).eq('id', a.id));
        a.sort_order = n;
      }));
    } catch (e) { greska(e); }
  }

  k.addEventListener('pointerdown', e => {
    const d = e.target.closest('.krofna');
    if (!d || e.button > 0) return;
    start = e; preskoci = false;
    if (uredjuje()) return uhvati(d, e.clientX, e.clientY);
    cekanje = setTimeout(() => {
      preskoci = true;                 // pustanje posle dugog pritiska nije "dodir"
      rezim(true); uhvati(d, e.clientX, e.clientY);
      navigator.vibrate?.(30);
    }, 500);
  });
  addEventListener('pointermove', e => {
    if (!start || Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 8) return;
    clearTimeout(cekanje);
    if (vuce) { pomereno = preskoci = true; prati(e.clientX, e.clientY); }
  });
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => {
    clearTimeout(cekanje); start = null;
    if (!vuce) return;
    vuce.classList.remove('vuce'); vuce.style.transform = ''; vuce = null;
    if (pomereno) cuvanjeRedosleda = cuvanjeRedosleda.then(sacuvajRedosled);   // "Gotovo" čeka da se upiše
  });
  // dok vučeš, stranica ne sme da skroluje
  document.addEventListener('touchmove', e => { if (vuce) e.preventDefault(); }, { passive: false });
  k.addEventListener('contextmenu', e => e.preventDefault());

  // U režimu uređivanja dodir otvara izmenu umesto da pokrene tajmer.
  k.addEventListener('click', e => {
    const d = e.target.closest('.krofna');
    if (!d || !uredjuje()) return;
    e.stopPropagation();
    if (!preskoci) formaAktivnosti(aktivnosti.find(a => a.id === d.dataset.id));
    preskoci = false;
  }, true);

  gotovo.addEventListener('click', () => { rezim(false); ucitaj(); });
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && uredjuje() && !el('sloj').classList.contains('otvoren')) { rezim(false); ucitaj(); }
  });
  for (const b of document.querySelectorAll('nav button')) b.addEventListener('click', () => rezim(false));
}
