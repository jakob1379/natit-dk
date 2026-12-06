# Teable og drift

Alt ligger i projektet `natit` (`bseLsvahSoCF1OWvlOM`) på https://app.teable.ai. Ingen tabeller har offentlige formularer: alle formularer ligger på natit.dk og går gennem Workeren, som tjekker input og rate limit, før den skriver til Teable. Mod robotter læner vi os op ad Cloudflares gratis beskyttelse.

| Tabel | ID | Bruges til | Skrives via |
| - | - | - | - |
| `Citater` | `tblFW1AiHL2M6sQvuZd` | Citaterne under "Hvor endte du?" | popup, `POST /api/quote` |
| `Mailliste` | `tblc0NbT3ShlCxvUuPN` | Tilmelding til maillisten | `POST /api/subscribe` |
| `Arrangementer` | `tbldAIQvH0lucSpwhjo` | Julefrokost og andre arrangementer | kun os, i Teable |
| `Tilmeldinger` | `tblDziiPvSXuOwfHtmM` | Tilmeldinger til alle arrangementer | popuppen på forsiden (`natit.dk/julefrokost` åbner den), `POST /api/signup` |

- Koden: `worker.js` sender `/api/*` videre til modulerne i `api/` og bygger forsiden med `api/page.js`: citaterne, arrangementerne og juletemaet sættes ind på serveren. Alt andet serveres direkte fra `site/`.
- Siden virker uden JavaScript. Formularerne er almindelige HTML-formularer, popuppen er HTML `popover`, og efter indsendelse sender serveren folk videre til en bekræftelse (`/#tilmeldt`, `/#afmeldt`, `/#tak-citat`, `/#tak-tilmelding`) eller til `/fejl`. JavaScript bruges kun til animationerne, til at åbne tilmeldingen direkte fra `/julefrokost` (som sender videre til `/#arrangementer`) og til at tømme tekstfelter, der kun indeholder mellemrum.
- Workeren skriver på felt-ID'er. Felter må gerne omdøbes, men ikke slettes. `api/quotes.js`, `api/events.js` og `api/signup.js` læser dog `Citater` og `Arrangementer` på feltnavn, så de felter må ikke omdøbes.
- Teable fra terminalen: `nix develop -c teable table get --base-id bseLsvahSoCF1OWvlOM` (Teables officielle CLI). Dev-shellen læser `TEABLE_PAT` fra `.env`, som er i `.gitignore`. Den nøgle må ikke genbruges som sidens `TEABLE_TOKEN`. Agent-skill: `teableio/agent-skills` (`teable-assistant-ops`).
- Privatlivssiden er `site/privatliv.html` (`natit.dk/privatliv`). Opdatér den, hvis vi gemmer noget nyt eller skifter leverandør.

# Udgivelse på natit.dk

Siden er en Cloudflare Worker med statiske filer, sat op i `wrangler.toml`: domænet `natit.dk`, rate limit på 5 POST pr. minut pr. IP, ingen `workers.dev`-adresse og logs slået til.

- [ ] `natit.dk` skal være en zone på den Cloudflare-konto, der deployer. Ved første deploy opretter Cloudflare selv DNS-record og certifikat. Der må ikke ligge en CNAME på `natit.dk` i forvejen.
- [ ] Slå Cloudflares gratis beskyttelse til på zonen: **Security**, **Bots**, **Bot Fight Mode**.
- [ ] Opret Teable-tokenet (se nedenfor), og sæt det ind efter `TEABLE_TOKEN=` i `.dev.vars`. Filen ligger klar i roden af repoet og er i `.gitignore`. Send det så til Cloudflare:
  ```sh
  nix develop -c wrangler secret bulk .dev.vars
  ```
  `TEABLE_TABLE_ID` står i `wrangler.toml`, for det er ikke en hemmelighed.
- [ ] Deploy: `nix run .#deploy`.
- [ ] Tjek bagefter: `curl -sI https://natit.dk` viser `content-security-policy`, `https://natit.dk/findes-ikke` giver 404, og en tilmelding på siden lander i `Mailliste`.
- [ ] Har du allerede oprettet et Pages-projekt `natit-dk`, så slet det. Det bruges ikke længere.
- `www.natit.dk` er ikke sat op. Vil du have den, så lav en Redirect Rule i Cloudflare fra `www.natit.dk/*` til `https://natit.dk/${1}`.

## Teable-token

- [ ] Opret et Personal Access Token på https://app.teable.ai/setting/personal-access-token.
- [ ] Scope: `record|read`, `record|create` og `record|delete`. Adgang: kun projektet `natit`. Læse-scopet bruges til citaterne, til arrangementerne på forsiden, til at tjekke, om et arrangement er åbent, og til at finde din række, når du afmelder dig. Opret-scopet bruges af formularerne. Slet-scopet bruges kun af `Afmeld`.
- [ ] Det nuværende token har ikke `record|delete`. Tilføj det, før næste deploy, ellers ender `Afmeld` på `/fejl`.
- [ ] Én gang efter skiftet: gå de gamle rækker i `Afmeldinger` (`tblQF46ewA23Jf3XTDC`) igennem, slet de matchende rækker i `Mailliste`, og slet så tabellen `Afmeldinger`.
- [ ] Vælg en udløbsdato, og sæt en påmindelse. Udløbsdatoen kan ikke ændres bagefter. Når tokenet udløber, fejler formularerne med det samme. Siden viser det seneste svar fra Teable i op til et døgn og derefter kun de faste citater og ingen arrangementer.
- Tokenet vises kun én gang. Det må ikke lægges i git, i chat eller i `index.html`.

## Test lokalt

- [ ] `.dev.vars` er den samme fil som ovenfor. `wrangler dev` læser den selv.
- [ ] `nix run .#dev`, åbn http://localhost:8787. Formularerne skriver til de rigtige tabeller, så slet testrækkerne bagefter.
- [x] Kør testene med `node --test api/*.test.mjs` og `node --test e2e/*.test.mjs`. E2E-testene bruger en falsk Teable og kræver `chromium` i din PATH.
- Rate limit og cache gemmes i `.wrangler/state`. Slet mappen for at nulstille dem.

# Citater

Citaterne i striben under "Hvor endte du?" hentes af `api/quotes.js` og sættes ind i forsiden af `api/page.js`. Spørgsmålene i striben åbner popuppen "Hvor endte du?", som sender til `api/quote.js`.

| Felt | Type | Bemærkning |
| - | - | - |
| `Citat` | Long Text | påkrævet; højst 280 tegn |
| `Navn` | Single Line Text | påkrævet |
| `Spor` | Single Select | Fysik, Geografi, Geologi, Kemi, Matematik, Molekylærbiologi og bioteknologi, Økologi og natur |
| `Årgang` | Number | uden decimaler, fx 2012 |
| `Nu` | Single Line Text | valgfri: hvor du endte |
| `Link` | Single Line Text (vis som URL) | valgfri; kun http(s) |
| `Godkendt` | Checkbox | sættes kun af os. Formularen kan ikke sætte det |
| `Samtykke` | Checkbox | påkrævet i formularen |
| `E-mail` | Single Line Text (vis som Email) | valgfri. Vises **aldrig** på siden |

- Et nyt spor skal tilføjes både i Teable, i `api/quote.js` og i popuppen i `site/index.html`.

## Moderation

- Ingenting vises, før `Godkendt` og `Samtykke` er sat. Fjern `Godkendt` for at tage et citat ned.
- Ændringer kan være op til ca. 10 minutter om at slå igennem, fordi svaret caches. Kan siden ikke læse Teable, viser den det seneste svar i op til et døgn, så et citat, der er taget ned, kan blive stående så længe.
- `api/quotes.js` læser kun de første 100 rækker. Slet gamle afviste svar, før tabellen når derop.
- Karinas citat står fast i `site/index.html` og vises altid. Hun har ikke givet `Samtykke`, så hun skal ikke oprettes i Teable. Udfylder hun selv formularen, viser siden hende kun én gang.

## GDPR

- [x] Samtykketeksten står ved afkrydsningsfeltet i popuppen.
- [x] Privatlivsside: `natit.dk/privatliv`, linket fra formularerne og bunden af siden.
- [ ] Beslut, hvem der sletter svar på anmodning, og hvor længe ikke-godkendte svar gemmes.
- [ ] Teable Cloud ligger i USA (AWS Oregon) og har endnu ingen GDPR-databehandleraftale. Spørg support@teable.ai om en DPA, eller flyt data til en EU-løsning, fx selvhostet Teable. Indtil da står overførslen til USA på privatlivssiden.
- Sæt kun flueben i `Godkendt`, hvis `Samtykke` er sat. Siden viser kun rækker, hvor begge er sat.

# Maillisten

Tilmelding og afmelding er den samme formular øverst på siden (`natit.dk/#tilmeld`): knappen `Afmeld` sender e-mailen til `/api/unsubscribe`, som sletter rækken i `Mailliste` med det samme. Svaret er det samme, uanset om e-mailen stod på listen.

- `Mailliste`: `E-mail` (unik), `Navn`, `Tilmeldt`.
- E-mails gemmes med små bogstaver. En tilmelding med en adresse, der allerede står på listen, svarer "Tak" uden at oprette en ny række, så siden ikke afslører, hvem der er tilmeldt.

## Før hver udsendelse

1. Kig `Mailliste` igennem for spam, og kopiér `E-mail` ind i **Bcc**. Aldrig Til eller Cc.
2. Send fra Gmail med `Reply-To: hej@natit.dk`. Gmail tillader ca. 500 modtagere om dagen.
3. Slut hver mail med: *Vil du ikke have flere mails? Afmeld dig på https://natit.dk/#tilmeld*.

# Arrangementer

Én tabel med arrangementer og én med tilmeldinger til dem alle. Et nyt arrangement er en ny række, ikke en ny tabel.

| Tabel | Felter |
| - | - |
| `Arrangementer` | `Navn`, `Dato`, `Tilmeldingsfrist` (dato med klokkeslæt), `Sted`, `Beskrivelse`, `Tilmelding åben`, `Tilmeldinger` (link), `Kommer` og `Måske` (antal) |
| `Tilmeldinger` | `Navn`, `Arrangement` (link), `Kommer` (Ja/Måske/Nej), `E-mail`, `Kost og allergier`, `Bemærkning`, `Tilmeldt` |

- [x] NatIT Julefrokost 2026 (`recMnXWr0zAMUocMaW2`): lørdag 5. december 2026 kl. 13, sted tba, tilmelding åben. Vises automatisk på forsiden.
- [ ] Sæt linket ind i Facebook-begivenheden: https://natit.dk/julefrokost
- [ ] Opdatér `Sted` i Teable, når det er på plads. Siden følger med inden for 10 minutter.
- [ ] Efter 5. december: fjern `Tilmelding åben`, slet `Kost og allergier` og `Bemærkning` på tilmeldingerne (helbredsoplysninger, lovet slettet i formularen). Kortet forsvinder selv, når datoen er passeret. Fjern linjen i `site/_redirects`, eller peg den på det næste arrangement.

## Sådan bruges det

- Nyt arrangement: opret en række i `Arrangementer` med `Navn` og `Dato`, og sæt `Tilmelding åben`. Det flueben er godkendelsen: kun rækker med det vises på forsiden, sorteret efter dato, og kun indtil datoen er passeret. `Sted`, `Beskrivelse` og `Tilmeldingsfrist` er valgfri. Er `Tilmeldingsfrist` udfyldt, står der "Tilmelding senest fredag 27. november kl. 23.59" på kortet og i popuppen. Når fristen er passeret, bliver kortet stående med "Tilmeldingen er lukket" i stedet for knappen. Sæt et klokkeslæt: en dato uden klokkeslæt lukker ved midnat, når dagen begynder. Tomt `Sted` eller `tba` vises som "Sted kommer senere", og uden dato står der "Dato kommer senere". Forsiden henter listen igen efter højst 10 minutter.
- Er flere arrangementer åbne på samme tid, vælger man arrangement i popuppen.
- Workeren afviser tilmeldinger til arrangementer, hvor `Tilmelding åben` ikke er sat, eller hvor datoen eller `Tilmeldingsfrist` er passeret. Luk tilmeldingen ved at fjerne fluebenet. Tilmeldingerne bliver stående.
- Gæsteliste og allergier: lav en view af `Tilmeldinger` filtreret på `Arrangement` og `Kommer` = Ja.
- Via API: filtrér på arrangementets record-ID, fx `{"conjunction":"and","filterSet":[{"fieldId":"Arrangement","operator":"is","value":"recMnXWr0zAMUocMaW2"}]}` med `fieldKeyType=name`.
- Den samme person kan tilmelde sig flere gange, fx for at ændre sit svar. Den nyeste række efter `Tilmeldt` gælder. Kig gæstelisten igennem for spam før arrangementet.

# Backlog

- [ ] Kalenderfil (`.ics`) og "Tilføj til Google Kalender"-link til julefrokosten, som på magnesbarnedaab.party.
- [ ] Spam: kommer der spam gennem formularerne, så sæt Cloudflare Turnstile foran `/api/*` igen.
