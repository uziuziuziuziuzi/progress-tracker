// FAZA 6: izvoz i uvoz CSV. Kolone: datum,vreme,aktivnost,minuta
async function sveIzBaze() {
  const sve = [];
  for (let i = 0; ; i += 1000) {
    const deo = await proveri(db.from('sessions').select('*').order('id').range(i, i + 999));
    sve.push(...deo);
    if (deo.length < 1000) return sve;
  }
}
const vremeReda = s => s.started_at ? satMinut(s.started_at) : '';
const minutaReda = s => Math.max(1, Math.round(s.duration_sec / 60));
// Dve sesije su "iste" ako imaju isti datum, vreme, aktivnost i minute.
const kljuc = (datum, vreme, ime, min) => [datum, vreme, ime.toLowerCase(), min].join('|');

// ---------- izvoz ----------
el('izvoz').addEventListener('click', async () => {
  try {
    await citajAktivnosti();
    const redovi = (await sveIzBaze()).filter(s => s.status === 'saved')
      .sort((a, b) => (a.local_date + vremeReda(a)).localeCompare(b.local_date + vremeReda(b)))
      .map(s => {
        const ime = sveAktivnosti.find(a => a.id === s.activity_id)?.name || '';
        return [s.local_date, vremeReda(s), /[",;\n]/.test(ime) ? `"${ime.replaceAll('"', '""')}"` : ime, minutaReda(s)].join(',');
      });
    // \uFEFF na početku govori Excel-u da je tekst UTF-8 (č, ć, š, ž)
    const fajl = new Blob(['\uFEFF' + ['datum,vreme,aktivnost,minuta', ...redovi].join('\r\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(fajl);
    a.download = `progress-tracker-${danasISO()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    poruka(`Izvezeno sesija: ${redovi.length}.`);
  } catch (e) { poruka('Greška: ' + e.message); }
});

// ---------- uvoz ----------
// Čita CSV znak po znak, da zarez unutar navodnika ne preseče polje.
function parsiraj(tekst) {
  tekst = tekst.replace(/^\uFEFF/, '');
  const znak = tekst.split('\n')[0].includes(';') ? ';' : ',';   // Excel kod nas često piše ;
  const redovi = [[]];
  let polje = '', navodnici = false;
  for (let i = 0; i < tekst.length; i++) {
    const c = tekst[i];
    if (navodnici) {
      if (c === '"' && tekst[i + 1] === '"') { polje += '"'; i++; }
      else if (c === '"') navodnici = false;
      else polje += c;
    } else if (c === '"') navodnici = true;
    else if (c === znak || c === '\n') {
      redovi.at(-1).push(polje.trim()); polje = '';
      if (c === '\n') redovi.push([]);
    } else polje += c;
  }
  redovi.at(-1).push(polje.trim());
  return redovi.filter(r => r.some(Boolean));
}

// Proveri jedan red; vrati null ako nije ispravan.
function procitajRed([datum = '', vreme = '', ime = '', minuta = '']) {
  const d = datum.match(/^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})\.?$/);
  if (d) datum = `${d[3]}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}`;
  const t = vreme.match(/^(\d{1,2}):(\d{2})(:\d{2})?$/);
  const min = Number(minuta);
  const ispravanDatum = /^\d{4}-\d{2}-\d{2}$/.test(datum) && !isNaN(Date.parse(datum)) && dodaj(datum, 0) === datum;
  if (!ispravanDatum || datum > danasISO() || !ime || ime.length > 20 || !Number.isInteger(min) || min < 1 || min > 1440) return null;
  if (vreme && (!t || +t[1] > 23 || +t[2] > 59)) return null;
  return { datum, vreme: t ? `${t[1].padStart(2, '0')}:${t[2]}` : '', ime, min };
}

el('uvoz').addEventListener('click', () => el('fajl').click());
el('fajl').addEventListener('change', async () => {
  const fajl = el('fajl').files[0];
  el('fajl').value = '';                              // da isti fajl može ponovo
  if (!fajl) return;
  try {
    const redovi = parsiraj(await fajl.text());
    if (redovi[0]?.[0]?.toLowerCase() !== 'datum') throw new Error('Prvi red mora biti: datum,vreme,aktivnost,minuta');
    await citajAktivnosti();
    const imeAkt = id => sveAktivnosti.find(a => a.id === id)?.name || '';
    const postoji = new Set((await sveIzBaze()).map(s => kljuc(s.local_date, vremeReda(s), imeAkt(s.activity_id), minutaReda(s))));
    const zaUpis = [], nove = new Map();
    let lose = 0, duple = 0;
    for (const red of redovi.slice(1)) {
      const r = procitajRed(red);
      let delovi;
      try { delovi = r && redoviZa(r.datum, r.vreme, r.min * 60); } catch { delovi = null; }
      if (!delovi) { lose++; continue; }
      for (const d of delovi) {
        const k = kljuc(d.local_date, vremeReda(d), r.ime, minutaReda(d));
        if (postoji.has(k)) { duple++; continue; }
        postoji.add(k);
        zaUpis.push({ ...d, ime: r.ime });
        const malo = r.ime.toLowerCase();
        if (!sveAktivnosti.some(a => a.name.toLowerCase() === malo) && !nove.has(malo)) nove.set(malo, r.ime);
      }
    }
    const opis = `Za uvoz: ${zaUpis.length}. Duplikata: ${duple}. Neispravnih: ${lose}.` +
      (nove.size ? ` Nove aktivnosti: ${[...nove.values()].join(', ')}.` : '');
    if (!zaUpis.length) return poruka(opis);
    otvorena = null;
    prozor(opis, [
      dugmeZa('Ne', 'var(--muted)', zatvori),
      dugmeZa('Da', 'var(--save)', () => { zatvori(); uvezi(zaUpis, [...nove.values()]); }),
    ]);
  } catch (e) { poruka('Greška: ' + e.message); }
});

async function uvezi(zaUpis, nove) {
  poruka('Uvozim…');
  const zauzete = new Set(sveAktivnosti.filter(x => !x.archived).map(x => x.color.toUpperCase()));
  const slobodna = () => { const c = BOJE.find(x => !zauzete.has(x)) || BOJE[0]; zauzete.add(c); return c; };
  try {
    if (nove.length) await proveri(db.from('activities').insert(nove.map((name, i) =>
      ({ name, color: slobodna(), sort_order: sveAktivnosti.length + i }))));
    await citajAktivnosti();
    const redovi = zaUpis.map(({ ime, ...d }) => ({ ...d, status: 'saved', source: 'import',
      activity_id: sveAktivnosti.find(a => a.name.toLowerCase() === ime.toLowerCase()).id }));
    for (let i = 0; i < redovi.length; i += 500)
      await proveri(db.from('sessions').insert(redovi.slice(i, i + 500)));
    poruka(`Uvezeno sesija: ${redovi.length}.`);
  } catch (e) { poruka('Greška: ' + e.message); }
}
