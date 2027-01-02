# Instructies voor coding agents (GitHub Copilot e.a.)

## Architectuur — lees dit eerst

- De **root-`.html`-bestanden** en **`assets/site.js` zijn GEGENEREERD**. Bewerk ze NOOIT direct; iedere handmatige wijziging wordt bij de volgende build overschreven.
- De bronnen zijn:
  - `src/pages/*.html` — paginacontent (head + eigen `<main>`)
  - `snippets/header.html`, `snippets/feedback.html`, `snippets/footer.html` — gedeelde blokken die op álle pagina's terugkomen
  - `assets/i18n.js` — alle teksten per taal (`STRINGS.nl`, `STRINGS.en`, …)
  - `assets/app.js` — alle JavaScript
  - `assets/style.css` — styles
- **Na iedere wijziging aan een bron: draai `node scripts/build-site.mjs`.** Dat regenereert `assets/site.js` en alle root-`.html`-bestanden. Zonder deze stap is de fix niet zichtbaar op de site.
- Controleer daarna: `node --check assets/site.js` en `node scripts/check-links.cjs`.

## Feedback-widget

- De feedback-sidebar staat in `snippets/feedback.html`; de logica in `assets/app.js` (functie `initFeedback`).
- Nieuwe tekstsleutel? Voeg die toe aan **nl én en** in `assets/i18n.js`; de overige talen vallen via `applyLang` terug op nl.
- Icoon op een knop: zet de emoji direct in de html en de tekst in een **inner** `<span data-i18n="...">` — zet nooit `data-i18n` op de knop zélf, want `applyLang` overschrijft dan de emoji met `textContent`. Tooltip en aria-label gaan via `data-i18n-title`.
- De screenshot-feature gebruikt html2canvas (`assets/html2canvas.min.js`); test die nooit via `file://` (canvas-tainting), maar over http.

## Testen

- Serveer de repo lokaal over **http** (niet `file://`) en test bij voorkeur met Playwright.
- Het feedback-formulier POST naar `api/feedback.php`; mock die route in tests (bijv. `page.route('**/api/feedback.php')`).

## Stijl

- Commentaar en commit-messages in het Nederlands.
- `scripts/issue-agent.mjs` gebruikt LF-regeleinden; html/css/i18n-bestanden CRLF.
