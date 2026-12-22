// Ručni unos: kalendar -> dan -> aktivnost -> trajanje -> početak.
let unosiMeseca;                                     // undefined = mesec se još čita
let mesec, izabranDan, tocakSati, tocakMin, tocakTrajanje;
const unos = { akt: null, sati: 0, min: 0, trajanje: 30, diranoVreme: false };   // ono što je trenutno izabrano
const VISINA = 40;                                  // visina jednog reda točkića (px)

// Miš: preuzimamo skrol, da jedan "klik" točkića bude tačno jedan broj.
// (onwheel zamenjuje prethodnu funkciju, pa se ne gomilaju pri ponovnom otvaranju)
function mis(kutija) {
  let skupljeno = 0;
  kutija.onwheel = e => {
    e.preventDefault();
    // Točkić miša šalje veliki pomak odjednom, a touchpad mnogo malih, koje sabiramo.
    skupljeno += e.deltaMode || Math.abs(e.deltaY) >= 50 ? Math.sign(e.deltaY) * VISINA : e.deltaY;
    const koraci = Math.trunc(skupljeno / VISINA);
    if (!koraci) return;
    skupljeno -= koraci * VISINA;
    kutija.scrollTop = (Math.round(kutija.scrollTop / VISINA) + koraci) * VISINA;
  };
}

// Točkić je obična skrol lista; CSS "scroll-snap" je zaustavlja tačno na jednom redu.
// Funkcije se dodeljuju (onclick, onscroll), pa se ne gomilaju kad se isti točkić ponovo otvori.
function napuniTocak(kutija, stavke) {
  kutija.replaceChildren(...stavke.map(s => {
    const d = document.createElement('div');
    d.textContent = s.name; d.style.color = s.color || '';
    return d;
  }));
  kutija.onclick = e => {
    const i = [...kutija.children].indexOf(e.target);
    if (i >= 0) kutija.scrollTo({ top: i * VISINA, behavior: 'smooth' });
  };
  mis(kutija);
  return () => Math.max(0, Math.min(stavke.length - 1, Math.round(kutija.scrollTop / VISINA)));
}

// Točkić sa tekstom (npr. nazivi aktivnosti). "naPromenu" se zove kad se skrol umiri.
function tocakLista(kutija, stavke, naPromenu) {
  const get = napuniTocak(kutija, stavke);
  let tajmer, zadnji = 0;
  kutija.onscroll = naPromenu ? () => {
    clearTimeout(tajmer);
    tajmer = setTimeout(() => { if (get() !== zadnji) { zadnji = get(); naPromenu(stavke[zadnji]); } }, 150);
  } : null;
  return { vrednost: () => stavke[get()], set: i => { zadnji = i; kutija.scrollTop = i * VISINA; } };
}

// Točkić sa brojevima. "naPromenu" dobija broj čim se okrene (samo dok se točkić vidi).
function tocak(kutija, od, doBroja, naPromenu) {
  const get = napuniTocak(kutija, Array.from({ length: doBroja - od + 1 }, (_, i) => ({ name: String(od + i).padStart(2, '0') })));
  kutija.onscroll = naPromenu ? () => { if (kutija.offsetHeight) naPromenu(od + get()); } : null;
  return { get: () => od + get(), set: n => kutija.scrollTop = (n - od) * VISINA };
}

const dvaBroja = n => String(n).padStart(2, '0');
const TRAJANJA = [15, 30, 45, 60, 90];

function cip(tekst, klik) {
  const b = document.createElement('button');
  b.textContent = tekst;
  b.addEventListener('click', klik);
  return b;
}

// Dok sam ne izabereš početak, on prati trajanje: sesija se završava sada (najranije u ponoć).
function postaviTrajanje(n) {
  unos.trajanje = n;
  if (unos.diranoVreme) return;
  const [h, m] = satMinut(Date.now()).split(':').map(Number);
  const od = Math.max(0, h * 60 + m - n);
  unos.sati = Math.floor(od / 60); unos.min = od % 60;
  el('okvir-vreme').hidden = true;
}

async function otvoriUnos() {
  zatvori(); poruka('');
  prikazi('unos');
  scrollTo(0, 0);
  izabranDan = danasISO(); mesec = izabranDan.slice(0, 7);
  el('detalji').hidden = false;
  el('okvir-trajanje').hidden = el('okvir-vreme').hidden = true;

  // Predlog: prva aktivnost, 30 minuta, upravo završeno.
  unos.akt = aktivnosti[0]?.id; unos.diranoVreme = false;
  postaviTrajanje(30);

  el('c-akt').replaceChildren(...aktivnosti.map(a => {
    const b = cip(a.name, () => { unos.akt = a.id; prikaziIzbor(); });
    b.dataset.id = a.id;
    b.style.setProperty('--b', a.color);
    return b;
  }));
  el('c-akt').scrollLeft = 0;
  el('c-trajanje').replaceChildren(
    ...TRAJANJA.map(n => cip(n, () => { postaviTrajanje(n); el('okvir-trajanje').hidden = true; prikaziIzbor(); })),
    cip('Drugo', () => {
      el('okvir-trajanje').hidden = false;           // točkić se postavlja tek kad je vidljiv
      const pre = unos.trajanje;
      tocakTrajanje = tocak(el('t-trajanje'), 1, 600, n => { postaviTrajanje(n); prikaziIzbor(); });
      tocakTrajanje.set(pre);
      prikaziIzbor();
    }));
  prikaziIzbor();
  await crtajKalendar();
}

function promeniVreme(deo, n) {
  if (unos[deo] === n) return;
  unos[deo] = n; unos.diranoVreme = true;
  prikaziIzbor();
}
el('pocetak').addEventListener('click', () => {
  const okvir = el('okvir-vreme');
  okvir.hidden = !okvir.hidden;
  if (!okvir.hidden) {
    const { sati, min } = unos;
    tocakSati = tocak(el('t-sati'), 0, 23, n => promeniVreme('sati', n));
    tocakMin = tocak(el('t-min'), 0, 59, n => promeniVreme('min', n));
    tocakSati.set(sati); tocakMin.set(min);
  }
  prikaziIzbor();
});

const vremeUnosa = () => `${dvaBroja(unos.sati)}:${dvaBroja(unos.min)}`;

// Obeleži izabrano; dugme kaže tačno šta će upisati.
function prikaziIzbor() {
  const drugo = !el('okvir-trajanje').hidden;
  for (const b of el('c-akt').children) b.classList.toggle('ovde', b.dataset.id === unos.akt);
  [...el('c-trajanje').children].forEach((b, i) =>
    b.classList.toggle('ovde', drugo ? i === TRAJANJA.length : TRAJANJA[i] === unos.trajanje));
  for (const b of document.querySelectorAll('.cipovi button')) b.setAttribute('aria-pressed', b.classList.contains('ovde'));
  el('pocetak-vreme').textContent = vremeUnosa();
  el('pocetak').setAttribute('aria-expanded', !el('okvir-vreme').hidden);
  const a = aktivnosti.find(x => x.id === unos.akt);
  el('dodaj').textContent = a ? `Dodaj ${a.name}, ${unos.trajanje} min` : 'Nema aktivnosti';
  el('dodaj').disabled = !a;
}

// Meseci koje smo već pročitali: prelazak je trenutan, a sveže stanje stiže u pozadini.
const meseci = new Map();                            // '2026-12' -> sesije
const pomeriMesec = (m, korak) => {
  const [g, n] = m.split('-').map(Number);
  return new Date(Date.UTC(g, n - 1 + korak, 1)).toISOString().slice(0, 7);
};
async function citajMesec(m) {
  const stavke = await proveri(db.from('sessions').select('*')
    .gte('local_date', m + '-01').lt('local_date', pomeriMesec(m, 1) + '-01').order('id'));
  meseci.set(m, stavke);
  return stavke;
}

async function crtajKalendar() {
  const trazen = mesec, poznato = meseci.get(trazen);
  nacrtajMesec(poznato);                             // odmah, bez čekanja na bazu
  try {
    const stavke = await citajMesec(trazen);
    if (trazen === mesec && JSON.stringify(stavke) !== JSON.stringify(poznato)) nacrtajMesec(stavke);
  } catch (e) { return greska(e, NIJE_UCITANO); }
  // Susedne mesece čitamo unapred.
  for (const m of [pomeriMesec(trazen, -1), pomeriMesec(trazen, 1)])
    if (!meseci.has(m) && m <= danasISO().slice(0, 7)) citajMesec(m).catch(() => {});
}

// Bez "stavke" (mesec još nije pročitan) crta samo dane, bez tačkica.
function nacrtajMesec(stavke) {
  const [g, m] = mesec.split('-').map(Number);
  const brojDana = new Date(Date.UTC(g, m, 0)).getUTCDate();
  const prazno = (new Date(Date.UTC(g, m - 1, 1)).getUTCDay() + 6) % 7;   // ponedeljak prvi
  const cilj = ciljDana * 60, zbir = {};
  for (const s of stavke || []) zbir[s.local_date] = (zbir[s.local_date] || 0) + trajanje(s);

  el('naslov-meseca').textContent = format(mesec + '-01', { month: 'long', year: 'numeric' });
  el('sledeci').disabled = mesec >= danasISO().slice(0, 7);
  const celije = [...Array(prazno)].map(() => document.createElement('span'));
  for (let d = 1; d <= brojDana; d++) {
    const datum = `${mesec}-${String(d).padStart(2, '0')}`;
    const b = document.createElement('button');
    b.textContent = d;
    b.disabled = datum > danasISO();                 // budući dani: bez tačkice
    if (!b.disabled) {
      const tacka = document.createElement('i');
      if (stavke) tacka.style.background = !zbir[datum] ? 'var(--delete)' : zbir[datum] >= cilj ? 'var(--save)' : 'var(--gold)';
      b.append(tacka);
    }
    b.classList.toggle('ovde', datum === izabranDan);
    b.addEventListener('click', () => {
      izabranDan = datum;
      for (const x of el('kalendar').children) x.classList.toggle('ovde', x === b);
      el('detalji').hidden = false;
      crtajDan();
    });
    celije.push(b);
  }
  el('kalendar').replaceChildren(...celije);
  unosiMeseca = stavke;
  crtajDan();
}

// Šta je već uneto za izabrani dan.
function crtajDan() {
  const stavke = (unosiMeseca || []).filter(s => s.local_date === izabranDan && s.status === 'saved')
    .sort((a, b) => (a.started_at || '').localeCompare(b.started_at || ''));
  el('naslov-dana').textContent = !izabranDan || !unosiMeseca ? '' : stavke.length
    ? `Uneto ${format(izabranDan, { day: 'numeric', month: 'short' })} · ${hm(zbirSek(stavke))}` : 'Za ovaj dan još nema sesija';
  el('dan-unosi').replaceChildren(...stavke.map(redSesije));
}

function promeniMesec(korak) {
  mesec = pomeriMesec(mesec, korak);
  izabranDan = null; el('detalji').hidden = true; el('dan-unosi').replaceChildren();    // prvo izaberi dan u novom mesecu
  crtajKalendar();
  if (!matchMedia('(prefers-reduced-motion:reduce)').matches)
    el('kalendar').animate([{ transform: `translateX(${korak * 40}px)`, opacity: .2 }, { transform: 'none', opacity: 1 }], { duration: 170, easing: 'ease-out' });
}
el('prethodni').addEventListener('click', () => promeniMesec(-1));
el('sledeci').addEventListener('click', () => promeniMesec(1));

el('dodaj').addEventListener('click', async () => {
  // Ako se točkić još okreće, uzimamo broj na kom je sada.
  if (!el('okvir-vreme').hidden) { promeniVreme('sati', tocakSati.get()); promeniVreme('min', tocakMin.get()); }
  if (!el('okvir-trajanje').hidden) { postaviTrajanje(tocakTrajanje.get()); prikaziIzbor(); }
  el('dodaj').disabled = true;
  try {
    await upisi(null, unos.akt, izabranDan, vremeUnosa(), unos.trajanje * 60);
    await crtajKalendar();                           // tačkica odmah menja boju
    poruka('Dodato.');
  } catch (e) { greska(e); }
  finally { el('dodaj').disabled = false; }
});

// Pomeranje meseca prevlačenjem po kalendaru (telefon) ili mišem.
{
  let od;
  const k = el('kalendar');
  k.addEventListener('pointerdown', e => od = { x: e.clientX, y: e.clientY });
  // Mesec se menja čim prst pređe dovoljno, ne čeka se da ga podigneš.
  k.addEventListener('pointermove', e => {
    if (!od) return;
    const dx = e.clientX - od.x, dy = e.clientY - od.y;
    if (Math.abs(dx) < 45 || Math.abs(dx) < 2 * Math.abs(dy)) return;
    od = null;
    if (dx < 0 && mesec >= danasISO().slice(0, 7)) return;   // u budućnost se ne ide
    promeniMesec(dx > 0 ? -1 : 1);
  });
  addEventListener('pointerup', () => od = null);
  k.addEventListener('pointercancel', () => od = null);
}
