// Ručni unos: kalendar -> dan -> aktivnost -> točkići za vreme i trajanje.
let unosiMeseca = [];
let mesec, izabranDan, tocakAkt, tocakSati, tocakMin, tocakTrajanje;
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

// Točkić sa tekstom (npr. nazivi aktivnosti). "naPromenu" se zove kad se skrol umiri.
function tocakLista(kutija, stavke, naPromenu) {
  kutija.replaceChildren(...stavke.map((s, i) => {
    const d = document.createElement('div');
    d.textContent = s.name; d.style.color = s.color;
    d.addEventListener('click', () => kutija.scrollTo({ top: i * VISINA, behavior: 'smooth' }));
    return d;
  }));
  mis(kutija);
  const get = () => Math.max(0, Math.min(stavke.length - 1, Math.round(kutija.scrollTop / VISINA)));
  let tajmer, zadnji = 0;
  kutija.addEventListener('scroll', () => {
    clearTimeout(tajmer);
    tajmer = setTimeout(() => { if (get() !== zadnji) { zadnji = get(); naPromenu?.(stavke[zadnji]); } }, 150);
  });
  return { vrednost: () => stavke[get()], set: i => { zadnji = i; kutija.scrollTop = i * VISINA; } };
}

// Točkić je obična skrol lista; CSS "scroll-snap" je zaustavlja tačno na broju.
function tocak(kutija, od, doBroja) {
  kutija.replaceChildren();
  for (let n = od; n <= doBroja; n++) {
    const d = document.createElement('div');
    d.textContent = String(n).padStart(2, '0');
    d.addEventListener('click', () => kutija.scrollTo({ top: (n - od) * VISINA, behavior: 'smooth' }));
    kutija.append(d);
  }
  mis(kutija);
  return {
    get: () => od + Math.max(0, Math.min(doBroja - od, Math.round(kutija.scrollTop / VISINA))),
    set: n => kutija.scrollTop = (n - od) * VISINA,
  };
}

async function otvoriUnos() {
  zatvori(); poruka('');
  prikazi('unos');
  izabranDan = danasISO(); mesec = izabranDan.slice(0, 7);
  el('detalji').hidden = false;

  // Točkići se postavljaju tek kad su vidljivi. Predlog: pre 30 min.
  tocakAkt = tocakLista(el('t-akt'), aktivnosti);
  tocakAkt.set(0);
  tocakSati = tocak(el('t-sati'), 0, 23);
  tocakMin = tocak(el('t-min'), 0, 59);
  tocakTrajanje = tocak(el('t-trajanje'), 1, 600);
  const [h, m] = satMinut(new Date(Date.now() - 30 * 60000).toISOString()).split(':').map(Number);
  tocakSati.set(h); tocakMin.set(m); tocakTrajanje.set(30);
  await crtajKalendar();
}

async function crtajKalendar() {
  const [g, m] = mesec.split('-').map(Number);
  const brojDana = new Date(Date.UTC(g, m, 0)).getUTCDate();
  const prazno = (new Date(Date.UTC(g, m - 1, 1)).getUTCDay() + 6) % 7;   // ponedeljak prvi
  const trazen = mesec;
  try {
    const stavke = await proveri(db.from('sessions').select('*')
      .gte('local_date', mesec + '-01').lte('local_date', `${mesec}-${brojDana}`));
    const p = await proveri(db.from('settings').select('total_goal_min'));
    if (trazen !== mesec) return;                    // u međuvremenu je izabran drugi mesec
    const cilj = (p[0]?.total_goal_min ?? 180) * 60;
    const zbir = {};
    for (const s of stavke) zbir[s.local_date] = (zbir[s.local_date] || 0) + trajanje(s);

    el('naslov-meseca').textContent = format(mesec + '-01', { month: 'long', year: 'numeric' });
    el('sledeci').disabled = mesec >= danasISO().slice(0, 7);
    const celije = [...Array(prazno)].map(() => document.createElement('span'));
    for (let d = 1; d <= brojDana; d++) {
      const datum = `${mesec}-${String(d).padStart(2, '0')}`;
      const b = document.createElement('button');
      b.textContent = d;
      b.disabled = datum > danasISO();               // budući dani: bez tačkice
      if (!b.disabled) {
        const boja = !zbir[datum] ? 'var(--delete)' : zbir[datum] >= cilj ? 'var(--save)' : 'var(--gold)';
        const tacka = document.createElement('i');
        tacka.style.background = boja;
        b.append(tacka);
      }
      b.classList.toggle('ovde', datum === izabranDan);
      b.addEventListener('click', () => {
        izabranDan = datum;
        for (const x of el('kalendar').children) x.classList.toggle('ovde', x === b);
        el('detalji').hidden = false;
        crtajDan();
        el('dan-unosi').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
      celije.push(b);
    }
    el('kalendar').replaceChildren(...celije);
    unosiMeseca = stavke;
    crtajDan();
  } catch (e) { poruka('Greška: ' + e.message); }
}

// Šta je već uneto za izabrani dan.
function crtajDan() {
  const stavke = unosiMeseca.filter(s => s.local_date === izabranDan && s.status === 'saved')
    .sort((a, b) => (a.started_at || '').localeCompare(b.started_at || ''));
  el('dan-unosi').replaceChildren(...stavke.map(s => redSesije(s, crtajKalendar)));
}

function promeniMesec(korak) {
  const [g, m] = mesec.split('-').map(Number);
  mesec = new Date(Date.UTC(g, m - 1 + korak, 1)).toISOString().slice(0, 7);
  izabranDan = null; el('detalji').hidden = true; el('dan-unosi').replaceChildren();    // prvo izaberi dan u novom mesecu
  crtajKalendar();
}
el('prethodni').addEventListener('click', () => promeniMesec(-1));
el('sledeci').addEventListener('click', () => promeniMesec(1));

el('dodaj').addEventListener('click', async () => {
  const dva = n => String(n).padStart(2, '0');
  el('dodaj').disabled = true;
  try {
    await upisi(null, tocakAkt.vrednost().id, izabranDan, `${dva(tocakSati.get())}:${dva(tocakMin.get())}`, tocakTrajanje.get() * 60);
    await crtajKalendar();                           // tačkica odmah menja boju
    poruka('Dodato.');
  } catch (e) { poruka('Greška: ' + e.message); }
  finally { el('dodaj').disabled = false; }
});

// Pomeranje meseca prevlačenjem po kalendaru (telefon) ili mišem.
{
  let od;
  const k = el('kalendar');
  k.addEventListener('pointerdown', e => od = { x: e.clientX, y: e.clientY });
  k.addEventListener('pointerup', e => {
    if (!od) return;
    const dx = e.clientX - od.x, dy = e.clientY - od.y;
    od = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy)) return;
    if (dx < 0 && mesec >= danasISO().slice(0, 7)) return;   // u budućnost se ne ide
    promeniMesec(dx > 0 ? -1 : 1);
  });
  k.addEventListener('pointercancel', () => od = null);
}
