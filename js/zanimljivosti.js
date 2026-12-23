// Zanimljivosti: trofeji i rekordi. Koristi sesije koje je analitika već učitala.
let filter = null;                                   // null = sve, inače id aktivnosti

const TROFEJI = [ // sati, ikonica
  [10,  'M12 12a5 5 0 100 10 5 5 0 000-10M8 2l4 10M16 2l-4 10'],          // medalja
  [25,  'M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2-5.6-3.2-5.6 3.2 1.3-6.2L3 9.5l6.3-.7z'], // zvezda
  [50,  'M12 2c1 5 7 7 7 13a7 7 0 01-14 0c0-3 2-4 3-6 1 2 2 2 2 2 2-2 2-6 2-9z'],     // plamen
  [100, 'M7 4h10v5a5 5 0 01-10 0zM7 6H3c0 3 2 5 4 5M17 6h4c0 3-2 5-4 5M12 14v5M8 21h8'], // pehar
  [200, 'M6 3h12l4 6-10 12L2 9zM2 9h20'],                                  // dijamant
  [300, 'M3 7l5 4 4-7 4 7 5-4-2 12H5z'],                                   // kruna
  [500, 'M12 2c5 3 6 9 3 15H9C6 11 7 5 12 2zM9 17l-4 3 1-7M15 17l4 3-1-7M12 8v3'],    // raketa
];

function crtajZanimljivosti(box) {
  box.innerHTML = '<div class="tocak siroki" id="zan-filter"></div><div id="zan-sadrzaj"></div>';
  const stavke = [{ id: null, name: 'Sve', color: 'var(--gold)' }, ...sveAktivnosti];
  const sadrzaj = box.querySelector('#zan-sadrzaj');
  const t = tocakLista(box.querySelector('#zan-filter'), stavke, s => { filter = s.id; zanSadrzaj(sadrzaj); });
  t.set(Math.max(0, stavke.findIndex(s => s.id === filter)));
  zanSadrzaj(sadrzaj);
}

// Prosek za svaki dan u nedelji (0 = ponedeljak), od prve sesije do juče.
// Računaju se i dani bez rada, da jedan dobar petak ne pobedi deset solidnih utoraka.
// Današnji dan još traje, pa se ne računa (osim ako je jedini).
function prosekPoDanima(poDanu) {
  const zbir = Array(7).fill(0), broj = Array(7).fill(0), danas = danasISO();
  const prvi = Object.keys(poDanu).sort()[0];
  if (!prvi) return zbir;
  const kraj = prvi < danas ? dodaj(danas, -1) : prvi;
  for (let d = prvi; d <= kraj; d = dodaj(d, 1)) {
    const n = (new Date(d).getUTCDay() + 6) % 7;
    zbir[n] += poDanu[d] || 0; broj[n]++;
  }
  return zbir.map((z, n) => broj[n] ? z / broj[n] : 0);
}

function zanSadrzaj(box) {
  if (filter && !sveAktivnosti.some(a => a.id === filter)) filter = null;
  const lista = sveSesije.filter(s => !filter || s.activity_id === filter);
  const ukupno = zbirSek(lista);
  const akt = sveAktivnosti.find(a => a.id === filter);
  const prag = Math.max(1, (akt ? akt.daily_goal_min : ciljDana) * 60);

  const poDanu = {}, doba = { Jutro: 0, Popodne: 0, Veče: 0, Noć: 0 };
  for (const s of lista) {
    poDanu[s.local_date] = (poDanu[s.local_date] || 0) + trajanje(s);
    if (!s.started_at) continue;
    const h = Number(satMinut(s.started_at).slice(0, 2));
    doba[h >= 5 && h < 12 ? 'Jutro' : h >= 12 && h < 17 ? 'Popodne' : h >= 17 && h < 22 ? 'Veče' : 'Noć'] += trajanje(s);
  }

  // najduži niz: prolazimo dane s ispunjenim ciljem redom i brojimo uzastopne
  let niz = 0, najduziNiz = 0, prethodni;
  for (const d of Object.keys(poDanu).filter(d => poDanu[d] >= prag).sort()) {
    niz = prethodni && dodaj(prethodni, 1) === d ? niz + 1 : 1;
    najduziNiz = Math.max(najduziNiz, niz);
    prethodni = d;
  }
  const datum = d => format(d, { day: 'numeric', month: 'short', year: 'numeric' });
  const dan = Object.entries(poDanu).sort((a, b) => b[1] - a[1])[0];
  const sesija = [...lista].sort((a, b) => trajanje(b) - trajanje(a))[0];
  const omiljeno = Object.entries(doba).sort((a, b) => b[1] - a[1])[0];
  const prosek = prosekPoDanima(poDanu), najvise = Math.max(...prosek), najDan = prosek.indexOf(najvise);
  const rekord = (naslov, vrednost, ispod = '') => `<div class="kartica">${naslov}<b>${vrednost}</b><small>${ispod}</small></div>`;
  const osvojeno = TROFEJI.filter(([h]) => ukupno >= h * 3600).length;
  const sledeci = TROFEJI[osvojeno]?.[0];

  box.innerHTML = `
    <div class="kartica trofeji">Trofeji ${osvojeno}/${TROFEJI.length}<b>${hm(ukupno)}</b>
      <div class="mreza">${TROFEJI.map(([h, d]) => `<div class="${ukupno >= h * 3600 ? 'ima' : ''}">
        <svg viewBox="0 0 24 24"><path d="${d}"/></svg>${h} h</div>`).join('')}</div>
      <small>${sledeci ? `Do trofeja ${sledeci} h: još ${hm(sledeci * 3600 - ukupno)}` : 'Svi trofeji su tvoji!'}</small></div>
    <div class="dve">
      ${rekord('Najduži niz', najduziNiz + ' d')}
      ${rekord('Najbolji dan', dan ? hm(dan[1]) : '–', dan ? datum(dan[0]) : '')}
      ${rekord('Najduža sesija', sesija ? hm(trajanje(sesija)) : '–', sesija ? datum(sesija.local_date) : '')}
      ${rekord('Najčešće', omiljeno[1] ? omiljeno[0] : '–', omiljeno[1] ? 'doba dana' : '')}
    </div>
    <div class="kartica">Najproduktivniji dan u nedelji
      <b>${najvise ? ['Ponedeljak', 'Utorak', 'Sreda', 'Četvrtak', 'Petak', 'Subota', 'Nedelja'][najDan] : '–'}</b>
      ${najvise ? `<small>prosečno ${hm(najvise)}</small>
      <div class="stubici nedeljni">${['Pon', 'Uto', 'Sre', 'Čet', 'Pet', 'Sub', 'Ned'].map((n, i) =>
        `<span class="${i === najDan ? 'naj' : ''}"><i class="stub" style="--v:${prosek[i] / najvise}"></i><small>${n}</small></span>`).join('')}</div>` : ''}
    </div>`;
}
