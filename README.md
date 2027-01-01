# solidpods.eu — website

Statische website voor SolidPods (domein: solidpods.eu). Plain HTML + CSS.

## Structuur

- `src/pages/*.html` — **bronnen** van de pagina's (head + eigen main-inhoud).
  Header, feedback-widget en footer staan hier niet in maar worden via
  `<!--#include file="snippets/..." -->` ingevoegd.
- `snippets/` — gedeelde html-blokken: `header.html`, `feedback.html`, `footer.html`.
  Wijzig je hier iets, dan werkt dat op álle pagina's door.
- `assets/i18n.js` + `assets/app.js` — **bronnen** van de javascript.
- `assets/site.js` en de root-`*.html` — **gegenereerd** (zie build hieronder);
  bewerk deze nooit met de hand.

## Builden

Na iedere wijziging in `src/pages/`, `snippets/`, `assets/i18n.js` of `assets/app.js`:

```bash
node scripts/build-site.mjs
```

Dit genereert `assets/site.js` en de root-`*.html`-bestanden opnieuw.

## Pagina's
- `index.html` — Home
- `solidpods.html` — Wat zijn SolidPods (uitleg voor leken)
- `solidpods-for-companies.html` — Voor bedrijven (persoonsdata offloaden naar pods, minder interessant hackerdoel)
- `solidpods-for-persons.html` — Voor personen (eigen pod: opslag, toegangsbeheer, berichten, bestellingen, 1-op-1, socialmedia)
- `contact.html` — Contact

## Deployen

Upload de gegenereerde bestanden (dus de root-`*.html` en `assets/`) naar de
webroot van solidpods.eu. Vergeten te builden? Dan deploy je oude versies.
