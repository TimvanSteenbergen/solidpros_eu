// Taalkeuze: ?lang= param > localStorage > browsertaal > fallback 'nl'
import { LANGS, STRINGS, FB_EXAMPLES, LANG_ADJECTIVES } from './i18n.js'

export function detectLang() {
  const url = new URL(window.location.href)
  const fromUrl = url.searchParams.get('lang')
  if (fromUrl && STRINGS[fromUrl]) return fromUrl
  const saved = localStorage.getItem('lang')
  if (saved && STRINGS[saved]) return saved
  const nav = (navigator.language || 'nl').slice(0, 2)
  return STRINGS[nav] ? nav : 'nl'
}

export function applyLang(lang) {
  document.documentElement.lang = lang
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n')
    const value = STRINGS[lang]?.[key] ?? STRINGS.nl[key]
    if (value != null) el.textContent = value
  })
  const sel = document.getElementById('lang-select')
  if (sel) sel.value = lang
  localStorage.setItem('lang', lang)
}

export function initLangSelector() {
  const sel = document.getElementById('lang-select')
  if (!sel) return
  for (const [code, name] of Object.entries(LANGS)) {
    const opt = document.createElement('option')
    opt.value = code
    opt.textContent = name
    sel.appendChild(opt)
  }
  const lang = detectLang()
  sel.value = lang
  applyLang(lang)
  sel.addEventListener('change', () => applyLang(sel.value))
}

initLangSelector()

// ---- Feedback-widget (issue #4) ----
function initFeedback() {
  const tab = document.getElementById('feedback-tab')
  const sidebar = document.getElementById('feedback-sidebar')
  if (!tab || !sidebar) return
  const close = document.getElementById('feedback-close')
  const form = document.getElementById('feedback-form')
  const err = document.getElementById('fb-error')
  const ok = document.getElementById('fb-success')
  tab.addEventListener('click', () => { sidebar.hidden = false })
  close.addEventListener('click', () => { sidebar.hidden = true })
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') sidebar.hidden = true })

  // Voorbeeldteksten: klik op een voorbeeld vult titel en omschrijving.
  // Ook als suggestielijst (datalist) bij het titelveld.
  // Plaatsaanduidingen in de teksten: {lang} = naam van de actieve taal
  // (zoals in de taalkeuzelijst), {code} = taalcode (voor ?lang=...).
  const lang = detectLang()
  // Welke voorbeelduitgave wordt getoond (andere talen vallen terug op nl);
  // de adjectief-vorm van {lang} volgt diezelfde taal, met fallback op de
  // native taalnaam uit LANGS als een adjectief ontbreekt.
  const exampleLang = FB_EXAMPLES[lang] ? lang : 'nl'
  const examples = FB_EXAMPLES[exampleLang]
  const adjectives = LANG_ADJECTIVES[exampleLang] || {}
  const langName = adjectives[lang] || LANGS[lang] || lang
  const fill = (text) => text.split('{lang}').join(langName).split('{code}').join(lang)
  const examplesBox = document.getElementById('fb-examples')
  if (examplesBox && examples) {
    const label = document.createElement('span')
    label.textContent = STRINGS[lang]?.fb_examples_label || STRINGS.nl.fb_examples_label
    examplesBox.appendChild(label)
    for (const ex of examples) {
      const title = fill(ex.title)
      const desc = fill(ex.desc)
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'fb-example'
      btn.textContent = title
      btn.title = desc
      btn.addEventListener('click', () => {
        document.getElementById('fb-name').value = title
        document.getElementById('fb-desc').value = desc
      })
      examplesBox.appendChild(btn)
    }
    examplesBox.hidden = false
  }
  const datalist = document.getElementById('fb-title-examples')
  if (datalist && examples) {
    for (const ex of examples) {
      const opt = document.createElement('option')
      opt.value = fill(ex.title)
      datalist.appendChild(opt)
    }
  }

  const MAX = 1024 * 1024 // 1MB
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    err.hidden = true
    if (ok) ok.hidden = true
    const shot = document.getElementById('fb-shot').files[0]
    const doc = document.getElementById('fb-file').files[0]
    if ((shot && shot.size > MAX) || (doc && doc.size > MAX)) {
      err.textContent = STRINGS[detectLang()]?.fb_toobig || STRINGS.nl.fb_toobig
      err.hidden = false
      return
    }
    const title = document.getElementById('fb-name').value.trim()
    const desc = document.getElementById('fb-desc').value.trim()
    const lang = detectLang()
    const body = `${desc}\n\n--\nPage: ${location.pathname}?lang=${lang}` +
      (shot ? `\nScreenshot: ${shot.name} (${(shot.size / 1024).toFixed(0)} KB)` : '') +
      (doc ? `\nDocument: ${doc.name} (${(doc.size / 1024).toFixed(0)} KB)` : '') +
      `\nStatus: Todo`
    // Honeypot: onzichtbaar veld dat alleen spam-bots invullen.
    const website = document.getElementById('fb-website')?.value || ''
    const btn = form.querySelector('button[type="submit"]')
    btn.disabled = true
    try {
      // Geen GitHub-login meer nodig: het endpoint op de eigen server
      // maakt de issue aan met een server-side token (api/feedback.php).
      const res = await fetch('api/feedback.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, body, website }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`)
      form.reset()
      if (ok) ok.hidden = false
    } catch {
      err.textContent = STRINGS[detectLang()]?.fb_failed || STRINGS.nl.fb_failed
      err.hidden = false
    } finally {
      btn.disabled = false
    }
  })
}
initFeedback()

// ---- Contactformulier (issue #10) ----
// De velden Naam en Email zijn verwijderd. Bij versturen wordt een
// mailto opgebouwd waarin de tekst van het veld 'onderwerp' in het
// subject komt en de tekst van veld 'Bericht' in de body — een gewone
// mailto-form-action kan dat niet dynamisch.
function initContactForm() {
  const form = document.getElementById('contact-form')
  if (!form) return
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const onderwerp = document.getElementById('contact-onderwerp')
    const bericht = document.getElementById('contact-bericht')
    // selectedOptions[0].textContent is de (vertaalde) labeltekst die
    // applyLang() in de option heeft gezet.
    const subject = onderwerp?.selectedOptions?.[0]?.textContent?.trim() || ''
    const body = bericht?.value?.trim() || ''
    const url =
      'mailto:info@solidpods.eu?subject=' + encodeURIComponent(subject) +
      '&body=' + encodeURIComponent(body)
    window.location.href = url
  })
}
initContactForm()
