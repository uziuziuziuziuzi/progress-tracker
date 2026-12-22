# Progress Tracker

Web aplikacija za praćenje vremena po aktivnostima, za telefon i računar.
HTML, CSS i JavaScript bez alata za izgradnju; prijava i baza su na Supabase-u, a host je GitHub Pages.

| Fajl | Čemu služi |
|---|---|
| `index.html` | Svi ekrani |
| `css/stil.css` | Boje, veličina slova i raspored |
| `js/config.js` | Adresa Supabase projekta i javni ključ |
| `js/app.js` | Prijava, tajmeri, dnevni cilj, upis u bazu |
| `js/istorija.js` | Donja traka, izmena sesije, istorija |
| `js/analitika.js` | Grafikoni po danu, nedelji, mesecu i godini |
| `js/zanimljivosti.js` | Trofeji i rekordi |
| `js/unos.js` | Ručni unos i točkići |
| `js/aktivnosti.js` | Uređivanje i redosled aktivnosti |
| `js/csv.js` | Izvoz i uvoz CSV |

Podatke štite RLS pravila u bazi, pa javni ključ sme da bude ovde. Tajni ključ (`service_role`) ne sme.
