// FAZA 3: donja traka, ručni unos i istorija sesija.

// ---------- donja traka ----------
for (const b of document.querySelectorAll('nav button'))
  b.addEventListener('click', () => {
    zatvori(); poruka('');
    if (b.dataset.ekran === 'home') ucitaj(); else prikazi(b.dataset.ekran);
    scrollTo(0, 0);
  });

// ---------- ručni unos i izmena (ista forma) ----------
const satMinut = iso => new Date(iso).toLocaleTimeString('sr-Latn-RS',
  { timeZone: 'Europe/Belgrade', hour: '2-digit', minute: '2-digit', hour12: false });

function formaUnosa(sesija) {            // izmena postojeće sesije
  otvorena = null;
  let diranoVreme = false;
  const f = document.createElement('form');
  f.innerHTML = `
    <h2>Izmeni sesiju</h2>
    <div class="tocak siroki"></div>
    <label>Datum<input name="datum" type="date" required></label>
    <div class="tockovi">
      <div><small>Početak</small><div class="par"><div class="tocak"></div><b>:</b><div class="tocak"></div></div></div>
      <div><small>Trajanje (min)</small><div class="par"><div class="tocak"></div></div></div>
    </div>
    <div class="brzo"><button type="button" class="tiho">Otkaži</button><button>Sačuvaj</button></div>`;
  const datum = f.elements.datum;
  datum.max = danasISO(); datum.value = sesija.local_date;
  el('sloj').replaceChildren(f);
  el('sloj').classList.add('otvoren');

  const [sati, min, trajanjeT] = f.querySelectorAll('.tocak:not(.siroki)');
  const minuta = Math.max(1, Math.round(sesija.duration_sec / 60));
  const tS = tocak(sati, 0, 23), tM = tocak(min, 0, 59), tT = tocak(trajanjeT, 1, Math.max(600, minuta));
  const [h, m] = sesija.started_at ? satMinut(sesija.started_at).split(':').map(Number) : [12, 0];
  tS.set(h); tM.set(m); tT.set(minuta);
  // arhivirana aktivnost ostaje na listi, da se sesija ne bi nesvesno prebacila
  const lista = aktivnosti.some(a => a.id === sesija.activity_id) ? aktivnosti : [...aktivnosti, sveAktivnosti.find(a => a.id === sesija.activity_id)];
  const tA = tocakLista(f.querySelector('.siroki'), lista);
  tA.set(Math.max(0, lista.findIndex(a => a.id === sesija.activity_id)));

  f.querySelector('.tiho').addEventListener('click', zatvori);
  f.addEventListener('submit', e => {
    e.preventDefault();
    saljiFormu(f.querySelector('.brzo'), async () => {
      // Netaknuto trajanje čuva tačne sekunde; sesija bez vremena ostaje bez njega.
      const sek = tT.get() === minuta ? sesija.duration_sec : tT.get() * 60;
      diranoVreme = tS.get() !== h || tM.get() !== m;
      const vreme = sesija.started_at || diranoVreme
        ? [tS.get(), tM.get()].map(n => String(n).padStart(2, '0')).join(':') : '';
      await upisi(sesija, tA.vrednost().id, datum.value, vreme, sek);
      zatvori();
      if (!el('istorija').hidden) await prikaziIstoriju();
      else if (!el('unos').hidden) await crtajKalendar();
      else await ucitaj();
      poruka('Sačuvano.');
    });
  });
}

// Od datuma, vremena i trajanja pravi redove; deli u ponoć ako ima vreme početka.
function redoviZa(dan, vreme, sek) {
  const redovi = [];
  if (!vreme) redovi.push({ local_date: dan, started_at: null, ended_at: null, duration_sec: sek });
  else {
    const [h, m] = vreme.split(':').map(Number);
    let od = ponoc(dan) + (h * 60 + m) * 60000;
    const kraj = od + sek * 1000;
    if (kraj > Date.now()) throw new Error('Sesija bi se završila u budućnosti.');
    while (od < kraj) {
      const doKada = Math.min(kraj, ponoc(sledeciDan(dan)));
      redovi.push({ local_date: dan, started_at: new Date(od).toISOString(),
        ended_at: new Date(doKada).toISOString(), duration_sec: Math.round((doKada - od) / 1000) });
      od = doKada; dan = sledeciDan(dan);
    }
  }
  return redovi;
}

async function upisi(sesija, activity_id, dan, vreme, sek) {
  const redovi = redoviZa(dan, vreme, sek);
  const svi = redovi.map(r => ({ ...r, activity_id, status: 'saved', source: sesija?.source || 'manual' }));
  if (sesija) await proveri(db.from('sessions').update(svi.shift()).eq('id', sesija.id));
  if (svi.length) await proveri(db.from('sessions').insert(svi));
}

// Jedan red sa dugmadima. "posle" osvežava ekran posle brisanja.
function redSesije(s, posle) {
      const a = sveAktivnosti.find(x => x.id === s.activity_id);
      const red = document.createElement('div');
      red.className = 'stavka';
      red.innerHTML = '<span><b></b><small></small></span><button class="tiho">Izmeni</button><button class="tiho">Obriši</button>';
      const ime = red.querySelector('b');
      ime.textContent = a?.name || 'Arhivirano'; ime.style.color = a?.color || '';
      const min = Math.round(s.duration_sec / 60);
      red.querySelector('small').textContent =
        (s.started_at ? satMinut(s.started_at) + (s.ended_at ? '–' + satMinut(s.ended_at) : '') + ' · ' : '') +
        `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m` + (s.source === 'manual' ? ' · ručno' : '');
      const [izmeni, brisi] = red.querySelectorAll('button');
      izmeni.addEventListener('click', () => formaUnosa(s));
      brisi.addEventListener('click', () => {
        otvorena = null;
        prozor('Da li sigurno želiš da obrišeš ovu sesiju?', [
          dugmeZa('Ne', 'var(--muted)', zatvori),
          dugmeZa('Da', 'var(--delete)', async () => {
            zatvori();
            try { await proveri(db.from('sessions').delete().eq('id', s.id)); await posle(); }
            catch (e) { poruka('Greška: ' + e.message); }
          }),
        ]);
      });
      return red;
}

// ---------- istorija ----------
async function prikaziIstoriju() {
  const lista = el('sesije');
  try {
    const stavke = await proveri(db.from('sessions').select('*').eq('status', 'saved')
      .order('local_date', { ascending: false }).order('started_at', { ascending: false }).limit(200));
    lista.replaceChildren();
    if (!stavke.length) lista.textContent = 'Još nema sačuvanih sesija.';
    let dan;
    for (const s of stavke) {
      if (s.local_date !== dan) {
        dan = s.local_date;
        const h = document.createElement('h3');
        h.textContent = new Date(dan + 'T12:00').toLocaleDateString('sr-Latn-RS', { weekday: 'short', day: 'numeric', month: 'short' });
        lista.append(h);
      }
      lista.append(redSesije(s, prikaziIstoriju));
    }
  } catch (e) { poruka('Greška: ' + e.message); }
}

el('plus').addEventListener('click', () => otvoriUnos());
el('rucni').addEventListener('click', () => otvoriUnos());
el('otvori-istoriju').addEventListener('click', () => { prikazi('istorija'); prikaziIstoriju(); });
