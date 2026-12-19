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
const poruka = tekst => el('poruka').textContent = tekst;

function prikazi(ekran) {
  for (const id of ['forma-mejl', 'forma-kod', 'home', 'unos', 'analitika', 'opcije', 'istorija', 'aktivnosti']) el(id).hidden = id !== ekran;
  const nav = document.querySelector('nav');
  nav.hidden = ekran.startsWith('forma');
  const tab = ekran === 'istorija' || ekran === 'aktivnosti' ? 'opcije' : ekran === 'unos' ? 'home' : ekran;
  for (const b of nav.children) b.classList.toggle('ovde', b.dataset.ekran === tab);
}

async function saljiFormu(forma, posao) {
  const dugme = forma.querySelector('button');
  dugme.disabled = true;
  poruka('Sačekaj…');
  try { await posao(); }
  catch (e) { poruka('Greška: ' + e.message); }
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
  prikazi('forma-mejl'); poruka('');
});

// Današnji datum po Beogradu, u obliku 2026-12-16 (kao u bazi).
const danasISO = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Belgrade' }).format(new Date());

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
const datumOd = ms => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Belgrade' }).format(ms);
const sledeciDan = d => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);
// Tačan trenutak 00:00 po Beogradu (zimi UTC+1, leti UTC+2).
const ponoc = d => [2, 1].map(h => Date.parse(d + 'T00:00:00Z') - h * 36e5).find(t => datumOd(t) === d);

// Završava tajmer koji radi (status 'paused' ili 'saved') u trenutku "kraj".
// Ako je usput prošla ponoć, red se zatvara tu, a ostatak ide u novi red.
async function zavrsi(s, status, kraj = Date.now()) {
  let dan = sledeciDan(s.local_date);
  while (ponoc(dan) < kraj) {
    const p = ponoc(dan), iso = new Date(p).toISOString();
    const zatvoren = await proveri(db.from('sessions').update({
      status: 'saved', resumed_at: null, ended_at: iso,
      duration_sec: s.duration_sec + Math.max(0, Math.round((p - Date.parse(s.resumed_at)) / 1000)),
    }).eq('id', s.id).eq('status', 'running').select());
    if (!zatvoren.length) return;          // drugi uređaj je već sredio
    s = (await proveri(db.from('sessions').insert({
      activity_id: s.activity_id, local_date: dan, started_at: iso, resumed_at: iso,
    }).select()))[0];
    dan = sledeciDan(dan);
  }
  if (status === 'running') return;        // samo podela, tajmer ide dalje
  await proveri(db.from('sessions').update({
    status, resumed_at: null, ended_at: status === 'saved' ? new Date(kraj).toISOString() : null,
    duration_sec: Math.max(0, s.duration_sec + Math.round((kraj - Date.parse(s.resumed_at)) / 1000)),
  }).eq('id', s.id).eq('status', 'running'));
}

const citajSirovo = () => proveri(db.from('sessions').select('*')
  .or(`local_date.eq.${danasISO()},status.eq.running`));

// Prvo sredi ono što je prešlo ponoć, pa vrati sveže stanje.
async function citajSesije() {
  const lista = await citajSirovo();
  const radi = lista.find(x => x.status === 'running');
  if (!radi || radi.local_date >= danasISO()) return lista;
  await zavrsi(radi, 'running');
  return citajSirovo();
}

// pathLength="100" znači da je ceo krug dug 100, pa je dužina luka = procenat cilja.
function krofna(a) {
  const prsten = 'cx="50" cy="50" r="40" fill="none" stroke-width="11"';
  const dugme = document.createElement('button');
  dugme.className = 'krofna';
  dugme.dataset.id = a.id;
  dugme.innerHTML = `
    <svg viewBox="0 0 100 100">
      <circle ${prsten} stroke="var(--track)"/>
      <circle class="napredak" ${prsten} stroke-linecap="round" pathLength="100" transform="rotate(-90 50 50)"/>
    </svg>
    <span class="sredina">
      <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="${IKONE[a.icon] || IKONE.star}"/></svg>
      <b class="ime"></b><b class="vreme"></b>
    </span>`;
  dugme.querySelector('.sredina svg').style.stroke = a.color;
  dugme.querySelector('.napredak').style.stroke = a.color;
  const ime = dugme.querySelector('.ime');
  ime.textContent = a.name;
  dugme.style.setProperty('--n', Math.max(6, a.name.length));   // CSS po tome skalira naziv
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
  el('cilj-tekst').textContent = (ostvaren ? '★ Cilj ostvaren ' : 'Dnevni cilj ') + `${hhmm(ukupno)} / ${hhmm(cilj)}`;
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
  const potpis = sacuvane.map(s => [s.id, s.activity_id, s.duration_sec, s.started_at].join()).join(';');
  if (potpis === potpisDana) return;
  el('dan-sesije').replaceChildren(...sacuvane.map(s => redSesije(s, ucitaj)));
  potpisDana = potpis;               // pamtimo tek kad je crtanje uspelo
}

// Menja samo brojke i prstenove; dugmad ostaju ista.
function osvezi() {
  let ukupno = 0;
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
    dugme.querySelector('.vreme').textContent = aktivna ? hhmm(trajanje(aktivna)) : '';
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
  velika.querySelector('.vreme').textContent = mala.querySelector('.vreme').textContent;
  for (const atr of ['stroke-dasharray', 'style'])
    velika.querySelector('.napredak').setAttribute(atr, mala.querySelector('.napredak').getAttribute(atr));
}

const aktivnaZa = (id, lista = sesije) => lista.find(s => s.activity_id === id && s.status !== 'saved');

// "Optimistički" prikaz: ekran se menja ODMAH, a upis u bazu ide u pozadini.
// Upisi čekaju u redu, jedan za drugim, da se ne preteknu.
let red = Promise.resolve(), naCekanju = 0;

function radnja(uBazi, odmah) {
  if (odmah) { odmah(); osvezi(); }
  naCekanju++;
  return red = red.then(async () => {
    try {
      await uBazi(await citajSesije());
      poruka('');
    } catch (e) { zatvori(); poruka('Greška: ' + e.message); }
    // Tek kad je red prazan, ekran uskladimo sa bazom.
    if (--naCekanju === 0) {
      try { const sveze = await citajSesije(); if (!naCekanju) { sesije = sveze; osvezi(); } }
      catch (e) { poruka('Greška: ' + e.message); }
    }
  });
}

// Lokalna promena jedne sesije (samo za prikaz).
function lokalno(s, status) {
  Object.assign(s, { duration_sec: trajanje(s), status, resumed_at: null });
}

// Pokretanje ili nastavak. "kada" je trenutak klika, pa se čekanje ne gubi.
function pokreni(id) {
  const kada = Date.now(), iso = new Date(kada).toISOString();
  return radnja(async lista => {
    const radi = lista.find(s => s.status === 'running');
    if (radi?.activity_id === id) return;
    if (radi) await zavrsi(radi, 'paused', kada);
    const stara = aktivnaZa(id, lista);
    await proveri(stara
      ? db.from('sessions').update({ status: 'running', resumed_at: iso }).eq('id', stara.id)
      : db.from('sessions').insert({ activity_id: id, started_at: iso, resumed_at: iso, local_date: danasISO() }));
  }, () => {
    const radi = sesije.find(s => s.status === 'running');
    if (radi) lokalno(radi, 'paused');
    const stara = aktivnaZa(id);
    if (stara) Object.assign(stara, { status: 'running', resumed_at: iso });
    else sesije.push({ activity_id: id, status: 'running', duration_sec: 0, resumed_at: iso, local_date: danasISO() });
  });
}

// Pauza ili čuvanje: status je 'paused' ili 'saved'.
function stani(id, status) {
  const kada = Date.now();
  return radnja(async lista => {
    const x = aktivnaZa(id, lista);
    if (x?.status === 'running') await zavrsi(x, status, kada);
    else if (x && status === 'saved')
      await proveri(db.from('sessions').update({ status, ended_at: new Date(kada).toISOString() }).eq('id', x.id));
  }, () => { const x = aktivnaZa(id); if (x) lokalno(x, status); });
}

function obrisi(id) {
  return radnja(async lista => {
    const x = aktivnaZa(id, lista);
    if (x) await proveri(db.from('sessions').delete().eq('id', x.id));
  }, () => { sesije = sesije.filter(s => s !== aktivnaZa(id)); });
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
  otvorena = null;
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

el('sloj').addEventListener('click', e => { if (e.target === el('sloj')) zatvori(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') zatvori(); });

// ---------- zaboravljen tajmer ----------
let potvrdjen = null;               // tajmer za koji si već rekao "nastavi"

function pitajZaboravljen(s) {
  const a = aktivnosti.find(x => x.id === s.activity_id);
  const polje = document.createElement('input');
  polje.type = 'number'; polje.min = 0; polje.inputMode = 'numeric';
  polje.value = Math.round(trajanje(s) / 60);
  polje.setAttribute('aria-label', 'Stvarno trajanje u minutima');
  const resi = posao => { zatvori(); posao().then(ucitaj, e => poruka('Greška: ' + e.message)); };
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
}

async function ucitaj() {
  prikazi('home');
  poruka('Učitavam…');
  try {
    aktivnosti = await citajAktivnosti();
    if (!aktivnosti.length) { await upisiPocetne(); aktivnosti = await citajAktivnosti(); }
    // Pitanje ide PRE podele u ponoć, da možeš da ispraviš celo trajanje.
    const radi = (await citajSirovo()).find(x => x.status === 'running');
    if (radi && radi.id !== potvrdjen && trajanje(radi) >= 3 * 3600) {
      pitajZaboravljen(radi); poruka(''); return;
    }
    // Pauzirane sesije od ranijih dana zatvaramo, da današnji rad ne ode u juče.
    await proveri(db.from('sessions').update({ status: 'saved' })
      .eq('status', 'paused').lt('local_date', danasISO()));
    const p = await proveri(db.from('settings').select('total_goal_min'));
    ciljDana = p[0]?.total_goal_min ?? 180;
    sesije = await citajSesije();
    el('datum').textContent = new Date().toLocaleDateString('sr-Latn-RS',
      { timeZone: 'Europe/Belgrade', weekday: 'long', day: 'numeric', month: 'short' });
    el('krofne').replaceChildren(...aktivnosti.map(krofna));
    osvezi(); poruka('');
  } catch (e) { poruka('Greška: ' + e.message); }
}

setInterval(() => {
  if (el('home').hidden) return;
  osvezi();
  if (!naCekanju && sesije.some(x => x.status === 'running' && x.local_date < danasISO())) radnja(async () => {});
}, 1000);

// Kad se vratiš u aplikaciju (npr. posle upisa na drugom uređaju), osveži prikaz.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !el('home').hidden) ucitaj();
});

db.auth.getSession().then(({ data }) => data.session ? ucitaj() : prikazi('forma-mejl'));
