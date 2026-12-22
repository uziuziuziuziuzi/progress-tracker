// Osnova: prijava, tajmeri, dnevni cilj i upis u bazu.
// Klijent sam pamti prijavu i obnavlja je.
const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const POCETNE = [ // naziv, ikonica, boja, dnevni cilj (min)
  ['Python','code','#A78BFA',60], ['SQL','database','#60A5FA',30],
  ['Excel','table','#4ADE80',30], ['Power BI','chart','#FACC15',15],
  ['AWS Cloud','cloud','#FB923C',30], ['CompTIA A+','laptop','#F472B6',20],
  ['Gym','dumbbell','#F87171',60], ['Tenis','tennis','#2DD4BF',60],
];

// Ikonica je samo SVG putanja ("d"), pa može da se oboji bilo kojom bojom.
const IKONE = {
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  database: 'M5 6a7 3 0 1014 0a7 3 0 10-14 0M5 6v12c0 4 14 4 14 0V6M5 12c0 4 14 4 14 0',
  table: 'M4 4h16v16H4zM4 10h16M10 4v16',
  chart: 'M5 20v-6M12 20V4M19 20v-10',
  cloud: 'M7 18a4 4 0 010-8 5 5 0 019.6-1.5A4.8 4.8 0 0117 18z',
  laptop: 'M4 5h16v11H4zM2 20h20',
  dumbbell: 'M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12',
  tennis: 'M3 12a9 9 0 1018 0a9 9 0 10-18 0M6 6c5 3 5 9 0 12M18 6c-5 3-5 9 0 12',
  star: 'M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2-5.6-3.2-5.6 3.2 1.3-6.2L3 9.5l6.3-.7z',
};

const el = id => document.getElementById(id);

// Poruka stoji iznad svega (i iznad prozora) i sama nestane; "Sačekaj…" ostaje dok posao traje.
let tajmerPoruke;
function poruka(tekst) {
  clearTimeout(tajmerPoruke);
  el('poruka').textContent = tekst;
  if (tekst && !tekst.endsWith('…')) tajmerPoruke = setTimeout(() => el('poruka').textContent = '', tekst.length < 25 ? 2500 : 6000);   // kratke potvrde brže nestaju
}

// Pregledači različito zovu prekid veze, pa prepoznajemo sve oblike.
const nemaVeze = e => !navigator.onLine || e.name === 'AuthRetryableFetchError' || /fetch|load failed|network/i.test(e.message);
const NIJE_UCITANO = 'Nema interneta. Podaci nisu osveženi.';
const greska = (e, bezVeze = 'Nema interneta. Izmena nije sačuvana.') =>
  poruka(nemaVeze(e) ? bezVeze : 'Greška: ' + e.message);

function prikazi(ekran) {
  for (const id of ['forma-mejl', 'forma-kod', 'home', 'unos', 'analitika', 'opcije', 'istorija', 'aktivnosti']) el(id).hidden = id !== ekran;
  const nav = document.querySelector('nav');
  nav.hidden = ekran.startsWith('forma');
  const tab = ekran === 'istorija' || ekran === 'aktivnosti' ? 'opcije' : ekran === 'unos' ? 'home' : ekran;
  for (const b of nav.children) b.classList.toggle('ovde', b.dataset.ekran === tab);
  if (ekran === 'opcije') osveziOpcije();
}
// Vrednosti desno u OPCIJAMA: broj aktivnosti i dnevni cilj.
function osveziOpcije() {
  const m = ciljDana % 60;
  el('broj-akt').textContent = aktivnosti.length || '';
  el('vrednost-cilja').textContent = `${Math.floor(ciljDana / 60)}h${m ? ` ${m}m` : ''}`;
}

async function saljiFormu(forma, posao) {
  const dugme = forma.querySelector('button:not([type="button"])');   // baš ono koje šalje formu
  dugme.disabled = true;
  poruka('Sačekaj…');
  try { await posao(); if (el('poruka').textContent === 'Sačekaj…') poruka(''); }
  catch (e) { greska(e); }
  finally { dugme.disabled = false; }
}

el('forma-mejl').addEventListener('submit', e => {
  e.preventDefault();
  saljiFormu(e.target, async () => {
    const { error } = await db.auth.signInWithOtp({
      email: el('mejl').value.trim(), options: { shouldCreateUser: false },
    });
    if (error) throw error;
    prikazi('forma-kod');
    poruka('Kod je poslat na mejl.');
  });
});

el('forma-kod').addEventListener('submit', e => {
  e.preventDefault();
  saljiFormu(e.target, async () => {
    const { error } = await db.auth.verifyOtp({
      email: el('mejl').value.trim(), token: el('kod').value.trim(), type: 'email',
    });
    if (error) throw error;
    await ucitaj();
  });
});

el('nazad').addEventListener('click', () => { prikazi('forma-mejl'); poruka(''); });
el('odjava').addEventListener('click', async () => {
  zatvori();
  await db.auth.signOut({ scope: 'local' });
  aktivnosti = []; sveAktivnosti = []; sveSesije = []; meseci.clear(); postavi([]);
  el('krofne').replaceChildren();
  prikazi('forma-mejl'); poruka('');
});

// Datum po Beogradu, u obliku 2026-12-16 (kao u bazi).
// Formater se pravi jednom, jer je pravljenje mnogo sporije od samog formatiranja.
const DATUM = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Belgrade' });
const datumOd = ms => DATUM.format(ms);
const danasISO = () => datumOd(Date.now());

// Sekunde se čuvaju tačno; zaokružuje se samo prikaz.
function hhmm(sekunde) {
  const min = Math.round(sekunde / 60);
  return [Math.floor(min / 60), min % 60].map(n => String(n).padStart(2, '0')).join(':');
}

async function citajAktivnosti() {
  const { data, error } = await db.from('activities').select('*').order('sort_order');
  if (error) throw error;
  sveAktivnosti = data;               // i arhivirane, zbog istorije i analitike
  return data.filter(a => !a.archived);
}

async function upisiPocetne() {
  const redovi = POCETNE.map(([name, icon, color, daily_goal_min], sort_order) =>
    ({ name, icon, color, daily_goal_min, sort_order }));
  const a = await db.from('activities').upsert(redovi, { onConflict: 'user_id,name', ignoreDuplicates: true });
  if (a.error) throw a.error;
  const s = await db.from('settings').upsert({ total_goal_min: 180 }, { onConflict: 'user_id', ignoreDuplicates: true });
  if (s.error) throw s.error;
}

async function citajCilj() {
  const p = await proveri(db.from('settings').select('total_goal_min'));
  ciljDana = p[0]?.total_goal_min ?? 180;
}

let sveAktivnosti = [];
let ciljDana = 180;                   // ukupni dnevni cilj u minutima
let aktivnosti = [], sesije = [];   // ono što je poslednje pročitano iz baze

// Trajanje = već sačuvane sekunde + (sada - trenutak poslednjeg pokretanja).
const trajanje = s => s.duration_sec +
  (s.status === 'running' ? Math.max(0, Math.round((Date.now() - Date.parse(s.resumed_at)) / 1000)) : 0);

async function proveri(upit) {
  const { data, error } = await upit;
  if (error) throw error;
  return data;
}

// ---------- ponoć ----------
const sledeciDan = d => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);
// Tačan trenutak 00:00 po Beogradu (zimi UTC+1, leti UTC+2).
const ponoc = d => [2, 1].map(h => Date.parse(d + 'T00:00:00Z') - h * 36e5).find(t => datumOd(t) === d);

// Redovi koji nastaju kad tajmer stane u trenutku "kraj" (ili ide dalje, status 'running').
// Ako je usput prošla ponoć, red se zatvara tu, a ostatak ide u novi red.
function redoviTajmera(s, status, kraj) {
  const redovi = [], iso = ms => new Date(ms).toISOString();
  let { id, local_date, started_at, resumed_at, duration_sec: pre } = s;
  for (;;) {
    const p = ponoc(sledeciDan(local_date)), presao = p < kraj;
    const st = presao ? 'saved' : status, radi = st === 'running';
    const stani = presao ? p : kraj;
    redovi.push({
      id, activity_id: s.activity_id, local_date, started_at, status: st,
      resumed_at: radi ? resumed_at : null, ended_at: st === 'saved' ? iso(stani) : null,
      duration_sec: radi ? pre : Math.max(0, pre + Math.round((stani - Date.parse(resumed_at)) / 1000)),
    });
    if (!presao) return redovi;
    id = crypto.randomUUID(); local_date = sledeciDan(local_date);
    started_at = resumed_at = iso(p); pre = 0;
  }
}

// Svi redovi idu u JEDNOM upitu: baza upiše sve ili ništa, pa ništa ne ostane na pola.
// Red čiji id već postoji se menja, a ostali se dodaju.
const upisiRedove = redovi => proveri(db.from('sessions').upsert(redovi).select());

// Završava tajmer koji radi. Vraća promenjene redove.
async function zavrsi(s, status, kraj = Date.now()) {
  const redovi = redoviTajmera(s, status, kraj);
  if (redovi.length > 1) return upisiRedove(redovi);
  if (status === 'running') return [];                 // nije prošla ponoć, nema šta da se deli
  const { id, ...izmena } = redovi[0];
  return proveri(db.from('sessions').update(izmena).eq('id', id).eq('status', 'running').select());
}

// Današnje sesije i sve što još nije sačuvano.
const citajSirovo = () => proveri(db.from('sessions').select('*')
  .or(`local_date.eq.${danasISO()},status.in.(running,paused)`));

// Pauzirane sesije od ranijih dana zatvaramo, a tajmer koji je prešao ponoć delimo.
async function srediStare(lista) {
  const danas = danasISO();
  const pauze = lista.filter(x => x.status === 'paused' && x.local_date < danas).map(x => x.id);
  if (pauze.length) await proveri(db.from('sessions').update({ status: 'saved' }).in('id', pauze).eq('status', 'paused'));
  const radi = lista.find(x => x.status === 'running');
  if (radi && radi.local_date < danas) { await zavrsi(radi, 'running'); return citajSirovo(); }
  return lista.filter(x => !pauze.includes(x.id));
}
const citajSesije = async () => srediStare(await citajSirovo());

// pathLength="100" znači da je ceo krug dug 100, pa je dužina luka = procenat cilja.
function krofna(a) {
  const prsten = 'cx="50" cy="50" r="45" fill="none" stroke-width="8"';
  const dugme = document.createElement('button');
  dugme.className = 'krofna';
  dugme.dataset.id = a.id;
  dugme.innerHTML = `
    <span class="prsten">
      <svg viewBox="0 0 100 100">
        <circle ${prsten} stroke="var(--track)"/>
        <circle class="napredak" ${prsten} stroke-linecap="round" pathLength="100" transform="rotate(-90 50 50)"/>
      </svg>
      <span class="sredina">
        <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="${IKONE[a.icon] || IKONE.star}"/></svg>
        <span class="sat"><b class="vreme"></b><b class="sek"></b></span>
      </span>
    </span>
    <b class="ime"></b>`;
  dugme.style.setProperty('--b', a.color);
  dugme.querySelector('.sredina svg').style.stroke = a.color;
  dugme.querySelector('.napredak').style.stroke = a.color;
  const ime = dugme.querySelector('.ime');
  ime.textContent = a.name;
  dugme.style.setProperty('--n', Math.max(6, ...a.name.split(/\s+/).map(r => r.length)));   // CSS po tome skalira naziv
  dugme.addEventListener('click', () => dodir(a.id));
  return dugme;
}

// Linija dnevnog cilja: po jedan obojeni deo za svaku aktivnost, redom kojim su rađene.
function crtajCilj() {
  const delovi = new Map();             // id -> { sek, prvi početak }
  for (const s of sesije) {
    const d = delovi.get(s.activity_id) || { sek: 0, od: '9' };   // '9' = bez vremena, ide na kraj
    d.sek += trajanje(s);
    const pocetak = s.started_at || s.resumed_at;
    if (pocetak && Date.parse(pocetak) < (Date.parse(d.od) || Infinity)) d.od = pocetak;
    delovi.set(s.activity_id, d);
  }
  const redom = [...delovi].sort((x, y) => (Date.parse(x[1].od) || Infinity) - (Date.parse(y[1].od) || Infinity) || 0);
  const ukupno = redom.reduce((z, [, d]) => z + d.sek, 0);
  const cilj = ciljDana * 60;
  const ostvaren = ukupno >= cilj;

  el('cilj-dana').classList.toggle('ostvaren', ostvaren);
  el('cilj-tekst').textContent = (ostvaren ? '★ Cilj ostvaren' : 'Dnevni cilj ' + kratko(cilj));
  el('cilj-ostalo').textContent = ostvaren ? kratko(cilj) : 'Još ' + hm(Math.max(60, cilj - ukupno));
  el('cilj-linija').replaceChildren(...redom.map(([id, d]) => {
    const i = document.createElement('i');
    i.style.width = Math.min(100, d.sek / cilj * 100) + '%';
    i.style.background = sveAktivnosti.find(x => x.id === id)?.color || 'var(--muted)';
    return i;
  }));
}

// Sesije sačuvane danas, isto kao u istoriji. Crta se samo kad se nešto promeni.
let potpisDana = '';
function crtajDanas() {
  const sacuvane = sesije.filter(s => s.status === 'saved' && s.id && s.local_date === danasISO())
    .sort((a, b) => (b.started_at || '').localeCompare(a.started_at || ''));
  const potpis = sacuvane.map(s => {
    const a = sveAktivnosti.find(x => x.id === s.activity_id);   // i naziv i boja, da se vidi kad ih promeniš
    return [s.id, s.duration_sec, s.started_at, s.ended_at, a?.name, a?.color].join();
  }).join(';');
  if (potpis === potpisDana) return;
  el('dan-sesije').replaceChildren(...sacuvane.map(redSesije));
  potpisDana = potpis;               // pamtimo tek kad je crtanje uspelo
}

// Sat u krofni: hh:mm i ispod sekunde. Ovde se minuti ne zaokružuju, jer se sekunde vide.
function upisiSat(krofna, s) {
  const sek = trajanje(s), dva = n => String(n).padStart(2, '0');
  krofna.querySelector('.vreme').textContent = `${dva(Math.floor(sek / 3600))}:${dva(Math.floor(sek / 60) % 60)}`;
  krofna.querySelector('.sek').textContent = dva(sek % 60);
}

// Menja samo brojke i prstenove; dugmad ostaju ista.
function osvezi() {
  let ukupno = 0;
  prikazano = otisak();
  el('datum').textContent = new Date().toLocaleDateString('sr-Latn-RS',
    { timeZone: 'Europe/Belgrade', weekday: 'long', day: 'numeric', month: 'short' });
  for (const dugme of el('krofne').children) {
    const a = aktivnosti.find(x => x.id === dugme.dataset.id);
    const moje = sesije.filter(s => s.activity_id === a.id);
    const danas = moje.reduce((z, s) => z + trajanje(s), 0);
    const aktivna = moje.find(s => s.status !== 'saved');
    const procenat = a.daily_goal_min ? Math.min(100, danas / (a.daily_goal_min * 60) * 100) : 0;
    const luk = dugme.querySelector('.napredak');
    luk.style.display = procenat ? '' : 'none';
    luk.setAttribute('stroke-dasharray', `${procenat} 100`);
    dugme.classList.toggle('aktivna', !!aktivna);
    dugme.classList.toggle('pauzirana', aktivna?.status === 'paused');
    if (aktivna) upisiSat(dugme, aktivna);
    dugme.setAttribute('aria-label', `${a.name}, ${hhmm(danas)}${aktivna?.status === 'running' ? ', radi' : ''}`);
    ukupno += danas;
  }
  el('danas').textContent = hhmm(ukupno);
  crtajCilj();
  crtajDanas();
  if (!otvorena) return;
  if (!aktivnaZa(otvorena)) return zatvori();
  const mala = el('krofne').querySelector(`[data-id="${otvorena}"]`);
  const velika = el('sloj').querySelector('.krofna');
  if (!velika) return;
  velika.className = mala.className;   // "pauzirana" uključuje treptanje
  upisiSat(velika, aktivnaZa(otvorena));
  for (const atr of ['stroke-dasharray', 'style'])
    velika.querySelector('.napredak').setAttribute(atr, mala.querySelector('.napredak').getAttribute(atr));
}

const aktivnaZa = (id, lista = sesije) => lista.find(s => s.activity_id === id && s.status !== 'saved');

// Sve što se na ekranu menja samo od sebe: dan, minuti i ostvaren cilj.
// Dok je otisak isti, nema razloga da se išta ponovo crta.
let prikazano = '';
function otisak() {
  const radi = sesije.find(s => s.status === 'running');
  const ukupno = sesije.reduce((z, s) => z + trajanje(s), 0);
  const moje = radi ? sesije.reduce((z, s) => z + (s.activity_id === radi.activity_id ? trajanje(s) : 0), 0) : 0;
  return [danasISO(), ...[moje, ukupno].map(hhmm), ukupno >= ciljDana * 60].join();
}

// Pored onoga što se vidi, pamtimo i poslednje stanje potvrđeno u bazi.
let potvrdjeno = [];
function postavi(lista) { sesije = lista; potvrdjeno = structuredClone(lista); }

// "Optimistički" prikaz: ekran se menja ODMAH, a upis u bazu ide u pozadini.
// Upisi čekaju u redu, jedan za drugim, da se ne preteknu.
let red = Promise.resolve(), naCekanju = 0, brojRadnji = 0;
const cekaj = ms => new Promise(r => setTimeout(r, ms));

// "uBazi" dobija sveže stanje iz baze i vraća novo.
// Čitanja supabase-js sam ponavlja (oko 7 s). Upis ponavljamo mi, jednom: to je bezbedno
// jer pre ponavljanja opet pročitamo šta je stvarno upisano.
async function izvrsiUBazi(uBazi) {
  if (!navigator.onLine) throw new Error('network');
  const lista = await citajSesije();
  try { return await uBazi(lista); }
  catch (e) {
    if (!nemaVeze(e)) throw e;
    await cekaj(1000);
    return uBazi(await citajSesije());
  }
}

function radnja(uBazi, odmah) {
  if (odmah) { odmah(); osvezi(); }
  naCekanju++; brojRadnji++;
  return red = red.then(async () => {
    let novo, problem;
    const sporo = setTimeout(() => poruka('Čekam vezu…'), 2500);
    try { novo = await izvrsiUBazi(uBazi); }
    catch (e) {
      problem = e;
      // Ne prikazujemo ono što nije upisano: vraćamo se na stanje iz baze.
      novo = nemaVeze(e) ? potvrdjeno : await citajSesije().catch(() => potvrdjeno);
      zatvori();
    }
    clearTimeout(sporo);
    if (el('poruka').textContent === 'Čekam vezu…') poruka('');
    potvrdjeno = structuredClone(novo);
    // Tek kad je red prazan, ekran uskladimo sa bazom.
    if (--naCekanju === 0) { postavi(structuredClone(novo)); osvezi(); }
    if (problem?.code === '23505') poruka('Drugi tajmer je upravo pokrenut na drugom uređaju.');
    else if (problem) greska(problem);
  });
}

// Staro stanje + redovi koje je baza upravo vratila (bez ranijih dana).
const spoji = (lista, redovi) => [...lista.filter(s => !redovi.some(r => r.id === s.id)), ...redovi]
  .filter(s => s.status !== 'saved' || s.local_date === danasISO());

// Lokalna promena jedne sesije (samo za prikaz).
function lokalno(s, status) {
  Object.assign(s, { duration_sec: trajanje(s), status, resumed_at: null });
}

// Pokretanje ili nastavak. "kada" je trenutak klika, pa se čekanje ne gubi.
function pokreni(id) {
  const kada = Date.now(), iso = new Date(kada).toISOString(), noviId = crypto.randomUUID();
  return radnja(async lista => {
    const radi = lista.find(s => s.status === 'running');
    if (radi?.activity_id === id) return lista;
    const stara = aktivnaZa(id, lista);
    // Pauza prethodnog i početak novog tajmera idu zajedno, u istom upitu.
    return spoji(lista, await upisiRedove([
      ...(radi ? redoviTajmera(radi, 'paused', kada) : []),
      { id: stara?.id ?? noviId, activity_id: id, local_date: stara?.local_date ?? datumOd(kada),
        started_at: stara?.started_at ?? iso, status: 'running', resumed_at: iso, ended_at: null,
        duration_sec: stara?.duration_sec ?? 0 },
    ]));
  }, () => {
    const radi = sesije.find(s => s.status === 'running');
    if (radi) lokalno(radi, 'paused');
    const stara = aktivnaZa(id);
    if (stara) Object.assign(stara, { status: 'running', resumed_at: iso });
    else sesije.push({ activity_id: id, status: 'running', duration_sec: 0, started_at: iso, resumed_at: iso, local_date: danasISO() });
  });
}

// Pauza ili čuvanje: status je 'paused' ili 'saved'.
function stani(id, status) {
  const kada = Date.now();
  return radnja(async lista => {
    const x = aktivnaZa(id, lista);
    if (x?.status === 'running') {
      const redovi = await zavrsi(x, status, kada);
      return redovi.length ? spoji(lista, redovi) : citajSesije();   // prazno = drugi uređaj je bio brži
    }
    if (x && status === 'saved') return spoji(lista, await proveri(db.from('sessions')
      .update({ status, ended_at: new Date(kada).toISOString() }).eq('id', x.id).select()));
    return lista;
  }, () => { const x = aktivnaZa(id); if (x) lokalno(x, status); });
}

function obrisi(id) {
  return radnja(async lista => {
    const x = aktivnaZa(id, lista);
    if (x) await proveri(db.from('sessions').delete().eq('id', x.id));
    return lista.filter(s => s !== x);
  }, () => { const x = aktivnaZa(id); sesije = sesije.filter(s => s !== x); });
}

// 1. dodir pokreće, sledeći (dok radi ili je pauzirano) uvećava.
function dodir(id) {
  if (aktivnaZa(id)) otvori(id);
  else pokreni(id);
}

// ---------- uvećana krofna ----------
let otvorena = null;                // id aktivnosti u prozoru
const CRTEZI = {
  pauza: 'M9 5v14M15 5v14', nastavi: 'M7 5l12 7-12 7z',
  sacuvaj: 'M5 13l4 4L19 7', obrisi: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
};

function dugmeZa(tekst, boja, klik, crtez) {
  const b = document.createElement('button');
  b.style.background = boja;
  b.setAttribute('aria-label', tekst);
  if (crtez) b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${CRTEZI[crtez]}"/></svg>`;
  else b.textContent = tekst;
  b.addEventListener('click', klik);
  return b;
}

function prozor(naslov, ...delovi) {
  const h2 = document.createElement('h2');
  h2.textContent = naslov;
  const red = document.createElement('div');
  red.className = 'red';
  red.append(...delovi.pop());
  el('sloj').replaceChildren(h2, ...delovi, red);
  el('sloj').classList.add('otvoren');
}

function zatvori() {
  otvorena = null; pitanje = null;
  el('sloj').classList.remove('otvoren');
}

function otvori(id) {
  const a = aktivnosti.find(x => x.id === id);
  const velika = el('krofne').querySelector(`[data-id="${id}"]`).cloneNode(true);
  const radi = aktivnaZa(id).status === 'running';
  otvorena = id;
  prozor(a.name, velika, [
    dugmeZa(radi ? 'Pauziraj' : 'Nastavi', a.color, () => {
      if (radi) stani(id, 'paused'); else pokreni(id);
      otvori(id);                      // promeni ikonicu dugmeta
    }, radi ? 'pauza' : 'nastavi'),
    dugmeZa('Sačuvaj', 'var(--save)', () => { stani(id, 'saved'); zatvori(); }, 'sacuvaj'),
    dugmeZa('Obriši', 'var(--delete)', () => potvrdiBrisanje(id), 'obrisi'),
  ]);
  osvezi();
}

function potvrdiBrisanje(id) {
  prozor('Da li sigurno želiš da obrišeš ovu sesiju?', [
    dugmeZa('Ne', 'var(--muted)', () => otvori(id)),
    dugmeZa('Da', 'var(--delete)', () => { obrisi(id); zatvori(); }),
  ]);
}

el('sloj').addEventListener('click', e => { if (e.target === el('sloj') && !pitanje) zatvori(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pitanje) zatvori(); });

// ---------- zaboravljen tajmer ----------
let potvrdjen = null;               // tajmer za koji si već rekao "nastavi"
let pitanje = null;                 // tajmer za koji upravo pitamo; prozor traži odgovor

function pitajZaboravljen(s) {
  const a = sveAktivnosti.find(x => x.id === s.activity_id);
  otvorena = null;
  const polje = document.createElement('input');
  polje.type = 'number'; polje.min = 0; polje.inputMode = 'numeric';
  polje.value = Math.round(trajanje(s) / 60);
  polje.setAttribute('aria-label', 'Stvarno trajanje u minutima');
  const resi = posao => {
    zatvori();
    (async () => {
      // Dok je prozor stajao otvoren, možda si odgovorio na drugom uređaju.
      const sada = (await citajSirovo()).find(x => x.id === s.id);
      if (sada?.status === 'running' && sada.resumed_at === s.resumed_at) await posao();
    })().then(ucitaj, greska);
  };
  prozor(`${a?.name}: tajmer radi ${hhmm(trajanje(s))}. Ako si ga zaboravio, upiši stvarne minute.`, polje, [
    dugmeZa('Dalje', a?.color, () => { potvrdjen = s.id; zatvori(); ucitaj(); }, 'nastavi'),
    dugmeZa('Sačuvaj', 'var(--save)', () => resi(async () => {
      const sek = Math.max(0, Math.min(trajanje(s), Math.round(Number(polje.value) * 60)));
      const kraj = Date.parse(s.resumed_at) + (sek - s.duration_sec) * 1000;
      if (kraj > Date.parse(s.resumed_at)) await zavrsi(s, 'saved', kraj);
      else await proveri(db.from('sessions').update({ status: 'saved', resumed_at: null, duration_sec: sek }).eq('id', s.id));
    }), 'sacuvaj'),
    dugmeZa('Obriši', 'var(--delete)', () => resi(() => proveri(db.from('sessions').delete().eq('id', s.id))), 'obrisi'),
  ]);
  pitanje = s.id;
}

let cuvanjeRedosleda = Promise.resolve();       // upis redosleda krofni koji je možda u toku
let ucitavanje = 0, poslednjeUcitavanje = 0;

async function ucitaj() {
  const ovo = ++ucitavanje, radnjiPre = brojRadnji;
  poslednjeUcitavanje = Date.now();
  prikazi('home');
  if (!el('krofne').children.length) poruka('Učitavam…');
  else if (el('poruka').textContent.endsWith('nastavljamo…')) poruka('');
  try {
    await cuvanjeRedosleda;
    // Tri upita idu istovremeno, umesto jedan za drugim.
    let [akt, lista] = await Promise.all([citajAktivnosti(), citajSirovo(), citajCilj()]);
    if (!sveAktivnosti.length) { await upisiPocetne(); akt = await citajAktivnosti(); }
    // Pitanje ide PRE podele u ponoć, da možeš da ispraviš celo trajanje.
    const radi = lista.find(x => x.status === 'running');
    const zaboravljen = radi && radi.id !== potvrdjen && trajanje(radi) >= 3 * 3600;
    if (!zaboravljen) lista = await srediStare(lista);
    if (ovo !== ucitavanje) return;                 // u međuvremenu je krenulo novije učitavanje
    aktivnosti = akt;
    if (radnjiPre === brojRadnji) postavi(lista);   // inače radnja koja je u toku donosi svežije stanje
    el('krofne').replaceChildren(...aktivnosti.map(krofna));
    osvezi();
    if (el('poruka').textContent === 'Učitavam…') poruka('');
    if (zaboravljen && !el('home').hidden && radnjiPre === brojRadnji) pitajZaboravljen(radi);
  } catch (e) {
    greska(e, NIJE_UCITANO);
  }
}

let sledecaPodela = 0;
function proveriPrikaz() {
  if (el('home').hidden || document.hidden || !aktivnosti.length) return;
  if (otisak() !== prikazano) osvezi();
  // Svake sekunde menja se samo sat tajmera koji radi (mala i uvećana krofna).
  const radi = sesije.find(s => s.status === 'running');
  if (radi) for (const k of document.querySelectorAll(`.krofna[data-id="${radi.activity_id}"]`)) upisiSat(k, radi);
  // Prošla je ponoć: podeli tajmer i skloni jučerašnje sesije (bez veze probaj ponovo za minut).
  if (!pitanje && !naCekanju && Date.now() > sledecaPodela && sesije.some(x => x.local_date < danasISO())) {
    sledecaPodela = Date.now() + 60000;
    radnja(async lista => lista);
  }
}

// Sledeći otkucaj pada tačno kad se promeni sekunda, da nijedna ne bude preskočena.
function otkucaj() {
  try { proveriPrikaz(); }
  finally {                                          // sat ne sme da stane ni ako crtanje jednom pukne
    const radi = sesije.find(s => s.status === 'running');
    const proslo = radi ? (Date.now() - Date.parse(radi.resumed_at) + 500) % 1000 : 0;
    setTimeout(otkucaj, 1010 - Math.max(0, proslo));
  }
}
otkucaj();

// Kad se vratiš u aplikaciju (npr. posle upisa na drugom uređaju), osveži prikaz.
function osveziPriPovratku() {
  if (document.hidden) return;
  if (!prijavljen) return kreni();
  if (el('home').hidden || pitanje || naCekanju || Date.now() - poslednjeUcitavanje < 2000) return;
  ucitaj();
}
document.addEventListener('visibilitychange', osveziPriPovratku);
addEventListener('focus', osveziPriPovratku);
addEventListener('online', osveziPriPovratku);

// Na početku: ako prijava postoji ali nema interneta, ne tražimo novu prijavu.
let prijavljen = false, povezuje = false;
async function kreni() {
  if (povezuje || prijavljen) return;
  povezuje = true;
  poruka('Povezujem se…');
  const bezVeze = () => poruka('Nema interneta. Čim se veza vrati, nastavljamo…');
  const sporo = setTimeout(bezVeze, 5000);          // supabase-js pokušava i do 30 s
  const { data, error } = await db.auth.getSession();
  clearTimeout(sporo);
  povezuje = false;
  if (data.session) { prijavljen = true; ucitaj(); }
  else if (error && nemaVeze(error)) { bezVeze(); setTimeout(kreni, 10000); }
  else { prijavljen = true; prikazi('forma-mejl'); poruka(''); }
}
kreni();
