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
  // Icon-knoppen: de vertaalde tekst als tooltip én accessibles naam.
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title')
    const value = STRINGS[lang]?.[key] ?? STRINGS.nl[key]
    if (value != null) {
      el.title = value
      el.setAttribute('aria-label', value)
    }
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

// ---- Actieve navigatie-link ----
// De header is een gedeeld snippet (snippets/header.html); de actieve link
// wordt hier op basis van de huidige pagina gemarkeerd in plaats van per
// pagina hardcoded in de html.
function initActiveNav() {
  const page = location.pathname.split('/').pop() || 'index.html'
  document.querySelectorAll('.site-nav a').forEach((a) => {
    if (a.getAttribute('href') === page) a.classList.add('active')
  })
}
initActiveNav()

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
  const datalist = document.getElementById('fb-title-examples')
  if (datalist && examples) {
    for (const ex of examples) {
      const opt = document.createElement('option')
      opt.value = fill(ex.title)
      datalist.appendChild(opt)
    }
  }

  const MAX = 1024 * 1024 // 1MB

  // Screenshot van deze pagina: html2canvas rendert de pagina naar een
  // afbeelding die als bijlage met het verzoek meegaat naar de issue.
  const shotMake = document.getElementById('fb-shot-make')
  const shotClear = document.getElementById('fb-shot-clear')
  const shotPreview = document.getElementById('fb-shot-preview')
  let shotBlob = null
  // De wis-knop positioneert op de wrap; die moet even breed zijn als de
  // gerenderde afbeelding (die door max-height smaller kan zijn dan de wrap).
  if (shotPreview) {
    shotPreview.addEventListener('load', () => {
      requestAnimationFrame(() => {
        const wrap = shotPreview.closest('.fb-shot-preview-wrap')
        if (wrap) wrap.style.width = `${shotPreview.getBoundingClientRect().width}px`
      })
    })
  }
  const clearShot = () => {
    shotBlob = null
    if (shotPreview) {
      shotPreview.hidden = true
      shotPreview.removeAttribute('src')
      const wrap = shotPreview.closest('.fb-shot-preview-wrap')
      if (wrap) wrap.style.width = ''
    }
    if (shotClear) shotClear.hidden = true
  }
  if (shotMake) {
    shotMake.addEventListener('click', async () => {
      err.hidden = true
      if (typeof html2canvas !== 'function') {
        err.textContent = STRINGS[detectLang()]?.fb_shot_error || STRINGS.nl.fb_shot_error
        err.hidden = false
        return
      }
      shotMake.disabled = true
      // Verberg de sidebar tijdens de opname, zodat die niet op de
      // screenshot zelf staat.
      sidebar.hidden = true
      try {
        const canvas = await html2canvas(document.body, { logging: false, scale: 1 })
        // JPEG houdt de bestandsgrootte binnen de 1MB-limiet.
        shotBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
        if (!shotBlob) throw new Error('geen beeld')
        if (shotBlob.size > MAX) {
          err.textContent = STRINGS[detectLang()]?.fb_toobig || STRINGS.nl.fb_toobig
          err.hidden = false
          shotBlob = null
          return
        }
        shotPreview.src = URL.createObjectURL(shotBlob)
        shotPreview.hidden = false
        shotClear.hidden = false
      } catch {
        err.textContent = STRINGS[detectLang()]?.fb_shot_error || STRINGS.nl.fb_shot_error
        err.hidden = false
      } finally {
        shotMake.disabled = false
        sidebar.hidden = false
      }
    })
  }
  if (shotClear) shotClear.addEventListener('click', clearShot)

  // Document upload (issue #29): verborgen input + eigen knop met icoon;
  // bij een gekozen bestand verschijnen de bestandsnaam en een wis-knop.
  const fileInput = document.getElementById('fb-file')
  const filePick = document.getElementById('fb-file-pick')
  const fileName = document.getElementById('fb-file-name')
  const fileClear = document.getElementById('fb-file-clear')
  const updateFileRow = () => {
    const has = !!(fileInput && fileInput.files.length)
    if (fileName) {
      fileName.textContent = has ? fileInput.files[0].name : ''
      fileName.hidden = !has
    }
    if (fileClear) fileClear.hidden = !has
  }
  if (filePick && fileInput) filePick.addEventListener('click', () => fileInput.click())
  if (fileInput) fileInput.addEventListener('change', updateFileRow)
  if (fileClear && fileInput) {
    fileClear.addEventListener('click', () => {
      fileInput.value = ''
      updateFileRow()
    })
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    err.hidden = true
    if (ok) ok.hidden = true
    const doc = document.getElementById('fb-file').files[0]
    if ((shotBlob && shotBlob.size > MAX) || (doc && doc.size > MAX)) {
      err.textContent = STRINGS[detectLang()]?.fb_toobig || STRINGS.nl.fb_toobig
      err.hidden = false
      return
    }
    const title = document.getElementById('fb-name').value.trim()
    const desc = document.getElementById('fb-desc').value.trim()
    const lang = detectLang()
    const body = `${desc}\n\n--\nPage: ${location.pathname}?lang=${lang}` +
      (doc ? `\nDocument: ${doc.name} (${(doc.size / 1024).toFixed(0)} KB)` : '') +
      `\nStatus: Todo`
    // Honeypot: onzichtbaar veld dat alleen spam-bots invullen.
    const website = document.getElementById('fb-website')?.value || ''
    const btn = form.querySelector('button[type="submit"]')
    btn.disabled = true
    try {
      // Multipart POST: titel, body en eventuele bijlagen (screenshot +
      // document). De server uploadt de bijlagen naar de repo en zet de
      // links in de issue — geen GitHub-login nodig voor de bezoeker.
      const fd = new FormData()
      fd.append('title', title)
      fd.append('body', body)
      fd.append('website', website)
      if (shotBlob) fd.append('screenshot', shotBlob, 'screenshot.jpg')
      if (doc) fd.append('document', doc, doc.name)
      const res = await fetch('api/feedback.php', { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`)
      form.reset()
      clearShot()
      updateFileRow()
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
