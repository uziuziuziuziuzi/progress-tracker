// Analitika. Tok: učitaj sesije -> izaberi period -> saberi -> nacrtaj.
let tip = 'nedelja', pomak = 0;              // pomak: 0 = tekući period, -1 = prethodni
let sveSesije = [];

// Sve sesije, samo kolone koje trebaju analitici i izvozu. Koristi ih i csv.js.
async function sveIzBaze() {
  const sve = [];
  for (let i = 0; ; i += 1000) {             // Supabase vraća najviše 1000 redova odjednom
    const deo = await proveri(db.from('sessions')
      .select('id,activity_id,status,local_date,started_at,resumed_at,duration_sec').order('id').range(i, i + 999));
    sve.push(...deo);
    if (deo.length < 1000) return sve;
  }
}

const dodaj = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const format = (d, opcije) => new Date(d + 'T12:00').toLocaleDateString('sr-Latn-RS', opcije);
const hm = sek => { const m = Math.round(sek / 60); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
const kratko = sek => hm(sek).replace(' 00m', '');   // 3h umesto 3h 00m
const zbirSek = lista => lista.reduce((z, s) => z + trajanje(s), 0);
const izmedju = (od, doD) => sveSesije.filter(s => s.local_date >= od && s.local_date <= doD);

async function otvoriAnalitiku() {
  tip = 'nedelja'; pomak = 0;
  // Odmah crtamo ono što već imamo, a sveže podatke dovlačimo u pozadini.
  if (sveSesije.length) crtaj(); else el('izvestaj').textContent = 'Učitavam…';
  try {
    const [sveze] = await Promise.all([sveIzBaze(), citajCilj(), citajAktivnosti()]);
    const isto = sveSesije.length && JSON.stringify(sveze) === JSON.stringify(sveSesije);
    sveSesije = sveze;
    if (!isto || sveze.some(s => s.status === 'running')) crtaj();
  } catch (e) {
    if (!sveSesije.length) el('izvestaj').textContent = '';
    greska(e, NIJE_UCITANO);
  }
}

// Jedan stubić: oznaka, ukupno i koliko je u njemu od koje aktivnosti (id -> sekunde).
function napraviStubic(oznaka, parovi) {
  const delovi = new Map();
  let ukupno = 0;
  for (const [id, sek] of parovi) { delovi.set(id, (delovi.get(id) || 0) + sek); ukupno += sek; }
  return { oznaka, ukupno, delovi };
}

// Vraća granice perioda, naslov i stubiće.
function period() {
  const danas = danasISO(), [g, m] = danas.split('-').map(Number);
  const stubic = (oznaka, od, doD = od) =>
    napraviStubic(oznaka, izmedju(od, doD).map(s => [s.activity_id, trajanje(s)]));
  const iso = (g, m, d) => new Date(Date.UTC(g, m, d)).toISOString().slice(0, 10);

  if (tip === 'dan') {
    const d = dodaj(danas, pomak), sati = Array.from({ length: 24 }, () => []);
    for (const s of izmedju(d, d)) {         // raspodela po satima od vremena početka
      if (!s.started_at) continue;
      let t = Date.parse(s.started_at), ostalo = trajanje(s);
      while (ostalo > 0) {
        const [h, min] = satMinut(new Date(t).toISOString()).split(':').map(Number);
        const komad = Math.min(ostalo, (60 - min) * 60);
        sati[h].push([s.activity_id, komad]); ostalo -= komad; t += komad * 1000;
      }
    }
    return { od: d, doD: d, naslov: format(d, { day: 'numeric', month: 'short' }), grafik: 'Po satima',
      stubici: sati.map((parovi, h) => napraviStubic(h % 3 ? '' : String(h), parovi)) };
  }
  if (tip === 'nedelja') {
    const dan = (new Date(danas).getUTCDay() + 6) % 7;      // ponedeljak = 0
    const od = dodaj(danas, -dan + 7 * pomak), doD = dodaj(od, 6);
    return { od, doD, grafik: 'Po danima',
      naslov: `${format(od, { day: 'numeric', month: 'short' })} – ${format(doD, { day: 'numeric', month: 'short' })}`,
      stubici: ['Pon','Uto','Sre','Čet','Pet','Sub','Ned'].map((n, i) => stubic(n, dodaj(od, i))) };
  }
  if (tip === 'mesec') {
    const od = iso(g, m - 1 + pomak, 1), doD = iso(g, m + pomak, 0), stubici = [];
    for (let a = od; a <= doD; ) {           // nedelje unutar meseca
      let b = dodaj(a, 6 - (new Date(a).getUTCDay() + 6) % 7);
      if (b > doD) b = doD;
      stubici.push(stubic(`${+a.slice(8)}–${+b.slice(8)}`, a, b));
      a = dodaj(b, 1);
    }
    return { od, doD, stubici, grafik: 'Po nedeljama', naslov: format(od, { month: 'long', year: 'numeric' }) };
  }
  let od, doD, broj;
  if (tip === 'godina') { od = `${g + pomak}-01-01`; doD = `${g + pomak}-12-31`; broj = 12; }
  else {
    od = sveSesije.reduce((min, s) => s.local_date < min ? s.local_date : min, danas); doD = danas;
    broj = (g - +od.slice(0, 4)) * 12 + m - +od.slice(5, 7) + 1;
  }
  const stubici = Array.from({ length: broj }, (_, i) => {
    const a = iso(+od.slice(0, 4), +od.slice(5, 7) - 1 + i, 1);
    const b = iso(+a.slice(0, 4), +a.slice(5, 7), 0);
    return stubic(format(a, { month: 'narrow' }), a, b);
  });
  return { od, doD, stubici, grafik: 'Po mesecima', naslov: tip === 'godina' ? String(g + pomak) : 'Sve vreme' };
}

// Niz: dani zaredom sa ispunjenim ciljem. Današnji dan ne prekida niz dok traje.
function niz() {
  const poDanu = {};
  for (const s of sveSesije) poDanu[s.local_date] = (poDanu[s.local_date] || 0) + trajanje(s);
  const ok = d => (poDanu[d] || 0) >= Math.max(1, ciljDana * 60);
  let d = danasISO(), n = 0;
  if (!ok(d)) d = dodaj(d, -1);
  while (ok(d)) { n++; d = dodaj(d, -1); }
  return n;
}

function crtaj() {
  for (const b of document.querySelectorAll('#analitika [data-tip]')) b.classList.toggle('ovde', b.dataset.tip === tip);
  const box = el('izvestaj');
  if (tip === 'zanimljivosti') return crtajZanimljivosti(box);

  const P = period(), stavke = izmedju(P.od, P.doD), ukupno = zbirSek(stavke);
  const udeo = sveAktivnosti.map(a => ({ a, sek: zbirSek(stavke.filter(s => s.activity_id === a.id)) }))
    .filter(x => x.sek > 0).sort((x, y) => y.sek - x.sek);
  // Dnevni cilj ima smisla samo tamo gde je jedan stubić jedan dan.
  const ciljSek = tip === 'nedelja' ? ciljDana * 60 : 0;
  const max = Math.max(1, ciljSek, ...P.stubici.map(s => s.ukupno));

  let brojke = '';
  if (tip === 'nedelja') {
    // Tekuću nedelju poredimo sa istim brojem dana prošle.
    const kraj = P.doD > danasISO() ? danasISO() : P.doD;
    const dana = Math.round((Date.parse(kraj) - Date.parse(P.od)) / 864e5) + 1;
    const pre = zbirSek(izmedju(dodaj(P.od, -7), dodaj(kraj, -7)));
    const promena = pre ? Math.round((ukupno - pre) / pre * 100) : null;
    brojke = `<div class="brojke"><div>Prosek<b>${hm(ukupno / dana)}</b></div><div>Niz<b>${niz()} d</b></div>
      <div>Prošla ned.<b>${promena === null ? '–' : (promena > 0 ? '+' : '') + promena + '%'}</b></div></div>`;
  }

  // conic-gradient: svaka boja počinje tačno tamo gde prethodna završava, uz tanak razmak.
  let pocetak = 0;
  const isecci = udeo.map(x => {
    const od = pocetak, deo = x.sek / ukupno * 100;
    pocetak += deo;
    const kraj = udeo.length > 1 && deo > 2 ? pocetak - .7 : pocetak;
    return `${x.a.color} ${od}% ${kraj}%, var(--bg) ${kraj}% ${pocetak}%`;
  }).join(', ');

  // Najveća aktivnost perioda je uvek na dnu stubića.
  const stub = s => `<span data-v="${hm(s.ukupno)}"><div class="stub" style="--v:${s.ukupno / max}">${udeo.filter(x => s.delovi.has(x.a.id))
    .map(x => `<i style="--d:${s.delovi.get(x.a.id)};background:${x.a.color}"></i>`).join('')}</div><small>${s.oznaka}</small></span>`;
  const razmak = P.stubici.length > 24 ? 1 : P.stubici.length > 12 ? 3 : P.stubici.length > 7 ? 6 : 10;

  box.innerHTML = `
    <div class="period"><button data-korak="-1" aria-label="Prethodno">‹</button><b>${P.naslov}</b><button data-korak="1" aria-label="Sledeće">›</button></div>
    ${brojke}
    <div class="natpis"><span>${P.grafik}</span>${ciljSek ? `<span>Cilj ${kratko(ciljSek)}</span>` : ''}</div>
    <div class="graf"><div class="stubici drzi" style="--razmak:${razmak}px">${P.stubici.map(stub).join('')}</div>
      ${ciljSek ? `<div class="linija-cilja" style="--v:${ciljSek / max}"></div>` : ''}</div>
    ${udeo.length ? `<div class="udeo"><div class="pita drzi" style="background:conic-gradient(${isecci})"><div>Ukupno<b>${hm(ukupno)}</b></div></div><ul></ul></div>`
      : '<p>Nema podataka za ovaj period.</p>'}`;
  if (tip === 'sve') for (const b of box.querySelectorAll('[data-korak]')) b.style.visibility = 'hidden';
  else box.querySelector('[data-korak="1"]').disabled = pomak === 0;

  box.querySelector('ul')?.append(...udeo.map(x => {
    const li = document.createElement('li');
    li.innerHTML = '<i></i><span></span><b></b>';
    li.style.setProperty('--b', x.a.color);
    li.querySelector('span').textContent = x.a.name;
    li.querySelector('b').textContent = hm(x.sek);
    return li;
  }));

  // Šta piše iznad grafikona dok držiš prst: [vrednost, mesto, šta se ističe].
  box.querySelector('.stubici').vrednost = (x, y, okvir) => {
    const s = [...okvir.children], r = okvir.getBoundingClientRect();
    const izabran = s[Math.max(0, Math.min(s.length - 1, Math.floor((x - r.left) / r.width * s.length)))];
    const i = izabran.getBoundingClientRect();
    return [izabran.dataset.v, i.left + i.width / 2, r.top, izabran];
  };
  const pita = box.querySelector('.pita');
  if (pita) pita.vrednost = (x, y, okvir) => {
    const r = okvir.getBoundingClientRect();
    // ugao od vrha, u smeru kazaljke, kao procenat kruga
    let ostatak = (Math.atan2(x - r.left - r.width / 2, -(y - r.top - r.height / 2)) / (2 * Math.PI) + 1) % 1 * ukupno;
    let i = udeo.findIndex(u => (ostatak -= u.sek) <= 0);
    if (i < 0) i = udeo.length - 1;
    return [hm(udeo[i].sek), r.left + r.width / 2, r.top, box.querySelectorAll('.udeo li')[i]];
  };
}

const pomeri = korak => {
  if (tip === 'sve' || tip === 'zanimljivosti' || pomak + korak > 0) return;
  pomak += korak; crtaj();
};

for (const b of document.querySelectorAll('#analitika [data-tip]'))
  b.addEventListener('click', () => { tip = b.dataset.tip; pomak = 0; crtaj(); });
el('izvestaj').addEventListener('click', e => { if (e.target.dataset.korak) pomeri(Number(e.target.dataset.korak)); });
document.querySelector('[data-ekran="analitika"]').addEventListener('click', otvoriAnalitiku);

// ---------- strelice na tastaturi ----------
addEventListener('keydown', e => {
  // samo dok je analitika otvorena i nema prozora preko nje
  if (el('analitika').hidden || el('sloj').classList.contains('otvoren')) return;
  if (e.key === 'ArrowLeft') pomeri(-1);
  if (e.key === 'ArrowRight') pomeri(1);
});

// ---------- dugi pritisak i swipe ----------
let cekanje, drzim = null, start = null;
const balon = el('balon'), ekran = el('analitika');

function prikaziBalon(x, y) {
  const [tekst, sredina, vrh, izabran] = drzim.vrednost(x, y, drzim);
  balon.textContent = tekst;
  balon.hidden = false;
  // Ne sme da izađe van ekrana; strelica i tada pokazuje na pravo mesto.
  const pola = balon.offsetWidth / 2 + 8, levo = Math.max(pola, Math.min(document.documentElement.clientWidth - pola, sredina));
  balon.style.left = levo + 'px'; balon.style.top = vrh + 'px';
  balon.style.setProperty('--pomak', sredina - levo + 'px');
  if (izabran.classList.contains('izabran')) return;
  skiniIsticanje();
  izabran.classList.add('izabran'); izabran.parentElement.classList.add('bira');
}
function skiniIsticanje() {
  for (const x of ekran.querySelectorAll('.izabran,.bira')) x.classList.remove('izabran', 'bira');
}
function pusti() { clearTimeout(cekanje); if (drzim) skiniIsticanje(); drzim = null; balon.hidden = true; }

ekran.addEventListener('pointerdown', e => {
  start = { x: e.clientX, y: e.clientY, dugo: false };
  const g = e.target.closest('.drzi');
  if (!g) return;
  const aktiviraj = () => { drzim = g; start.dugo = true; prikaziBalon(start.x, start.y); };
  if (e.pointerType !== 'mouse') cekanje = setTimeout(aktiviraj, 180);   // prst: čekamo, da skrol i swipe rade
  else if (e.button === 0) { e.preventDefault(); aktiviraj(); }          // miš: odmah na pritisak
});
addEventListener('pointermove', e => {
  if (drzim) prikaziBalon(e.clientX, e.clientY);
  else if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) clearTimeout(cekanje);
});
addEventListener('pointerup', e => {
  if (start && !start.dugo) {
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) pomeri(dx > 0 ? -1 : 1);
  }
  start = null; pusti();
});
addEventListener('pointercancel', () => { start = null; pusti(); });
ekran.addEventListener('touchmove', e => { if (drzim) e.preventDefault(); }, { passive: false });
ekran.addEventListener('contextmenu', e => e.preventDefault());

// ---------- ukupni dnevni cilj ----------
el('cilj').addEventListener('click', async () => {
  try {
    await citajCilj();
    const f = document.createElement('form');
    f.innerHTML = `<h2>Ukupni dnevni cilj</h2>
      <div class="tockovi">
        <div><small>Sati</small><div class="par"><div class="tocak"></div></div></div>
        <div><small>Minuti</small><div class="par"><div class="tocak"></div></div></div>
      </div>
      <div class="brzo"><button type="button" class="tiho">Otkaži</button><button>Sačuvaj</button></div>`;
    otvorena = null;
    el('sloj').replaceChildren(f);
    const [sati, min] = f.querySelectorAll('.tocak');
    const sada = ciljDana;
    const tS = tocak(sati, 0, 23), tM = tocak(min, 0, 59);
    tS.set(Math.floor(sada / 60)); tM.set(sada % 60);
    f.querySelector('.tiho').addEventListener('click', zatvori);
    f.addEventListener('submit', e => {
      e.preventDefault();
      saljiFormu(f.querySelector('.brzo'), async () => {
        const ukupno = tS.get() * 60 + tM.get();       // u bazi se čuvaju minuti
        if (!ukupno) throw new Error('Cilj mora biti bar 1 minut.');
        await proveri(db.from('settings').upsert({ total_goal_min: ukupno }, { onConflict: 'user_id' }));
        ciljDana = ukupno; osveziOpcije();
        zatvori(); poruka('Sačuvano.');
      });
    });
    el('sloj').classList.add('otvoren');
  } catch (e) { greska(e, NIJE_UCITANO); }
});
