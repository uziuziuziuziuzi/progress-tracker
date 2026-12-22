// Donja traka, izmena sesije i istorija.

// ---------- donja traka ----------
for (const b of document.querySelectorAll('nav button'))
  b.addEventListener('click', () => {
    zatvori(); poruka('');
    if (b.dataset.ekran === 'home') ucitaj(); else prikazi(b.dataset.ekran);
    scrollTo(0, 0);
  });

// ---------- izmena sesije ----------
const SAT = new Intl.DateTimeFormat('sr-Latn-RS',
  { timeZone: 'Europe/Belgrade', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const satMinut = iso => SAT.format(new Date(iso));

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
    <div class="brzo"><button type="button" class="tiho">Otkaži</button><button>Sačuvaj</button></div>
    <button type="button" class="brisi">Obriši sesiju</button>`;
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
  f.querySelector('.brisi').addEventListener('click', () => potvrdiBrisanjeSesije(sesija));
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
      await osveziEkran();
      poruka('Sačuvano.');
    });
  });
}

// Tačan trenutak za datum i vreme po Beogradu. Proba letnje pa zimsko vreme i uzima ono
// koje se poklapa, pa radi i na dan kad se sat pomera.
function trenutak(dan, vreme) {
  const utc = Date.parse(`${dan}T${vreme}:00Z`), moguca = [2, 1].map(h => utc - h * 36e5);
  return moguca.find(t => datumOd(t) === dan && SAT.format(t) === vreme) ?? moguca[1];
}

// Od datuma, vremena i trajanja pravi redove; deli u ponoć ako ima vreme početka.
function redoviZa(dan, vreme, sek) {
  const redovi = [];
  if (!vreme) redovi.push({ local_date: dan, started_at: null, ended_at: null, duration_sec: sek });
  else {
    let od = trenutak(dan, vreme);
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
  const svi = redovi.map((r, i) => ({ id: i || !sesija ? crypto.randomUUID() : sesija.id, ...r,
    activity_id, status: 'saved', source: sesija?.source || 'manual' }));
  if (sesija && svi.length === 1) {
    const { id, ...izmena } = svi[0];
    await proveri(db.from('sessions').update(izmena).eq('id', id));
  } else await upisiRedove(svi);                     // više redova: baza upiše sve ili ništa
}

// Posle izmene ili brisanja sesije osvežava se ekran na kom si.
const osveziEkran = () => !el('istorija').hidden ? prikaziIstoriju() : !el('unos').hidden ? crtajKalendar() : ucitaj();

function potvrdiBrisanjeSesije(s) {
  prozor('Da li sigurno želiš da obrišeš ovu sesiju?', [
    dugmeZa('Ne', 'var(--muted)', () => formaUnosa(s)),
    dugmeZa('Da', 'var(--delete)', async () => {
      zatvori();
      try { await proveri(db.from('sessions').delete().eq('id', s.id)); await osveziEkran(); }
      catch (e) { greska(e); }
    }),
  ]);
}

// Jedan red sesije. Dodir otvara izmenu, a u njoj je i brisanje.
function redSesije(s) {
  const a = sveAktivnosti.find(x => x.id === s.activity_id);
  const red = document.createElement('button');
  red.className = 'stavka';
  red.style.setProperty('--b', a?.color || 'var(--muted)');
  red.innerHTML = '<i></i><span><b></b><small></small></span><b></b>';
  const [ime, vreme] = red.querySelectorAll('b');
  ime.textContent = a?.name || 'Arhivirano';
  vreme.textContent = hm(s.duration_sec);
  red.querySelector('small').textContent = [
    s.started_at ? satMinut(s.started_at) + (s.ended_at ? '–' + satMinut(s.ended_at) : '') : 'Bez vremena',
    ...(s.source === 'manual' ? ['ručno'] : []),
  ].join(' · ');
  red.addEventListener('click', () => formaUnosa(s));
  return red;
}

// ---------- istorija ----------
let koliko = 200;                        // koliko sesija se prikazuje; "Prikaži još" povećava
async function prikaziIstoriju() {
  const lista = el('sesije');
  try {
    const stavke = await proveri(db.from('sessions').select('*').eq('status', 'saved')
      .order('local_date', { ascending: false }).order('started_at', { ascending: false }).order('id').limit(koliko));
    lista.replaceChildren();
    if (!stavke.length) lista.textContent = 'Još nema sačuvanih sesija.';
    let dan;
    for (const s of stavke) {
      if (s.local_date !== dan) {
        dan = s.local_date;
        const h = document.createElement('h3');
        h.textContent = format(dan, { weekday: 'short', day: 'numeric', month: 'short' });
        lista.append(h);
      }
      lista.append(redSesije(s));
    }
    if (stavke.length === koliko && koliko < 1000) {   // Supabase vraća najviše 1000 redova
      const jos = document.createElement('button');
      jos.id = 'jos'; jos.textContent = 'Prikaži još';
      jos.addEventListener('click', () => { jos.disabled = true; koliko += 200; prikaziIstoriju(); });
      lista.append(jos);
    }
  } catch (e) { greska(e, NIJE_UCITANO); }
}

el('plus').addEventListener('click', () => otvoriUnos());
el('rucni').addEventListener('click', () => otvoriUnos());
el('otvori-istoriju').addEventListener('click', () => { koliko = 200; prikazi('istorija'); prikaziIstoriju(); });
