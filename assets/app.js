// Taalkeuze: ?lang= param > localStorage > browsertaal > fallback 'nl'
import { LANGS, STRINGS } from './i18n.js'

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
  tab.addEventListener('click', () => { sidebar.hidden = false })
  close.addEventListener('click', () => { sidebar.hidden = true })
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') sidebar.hidden = true })

  const MAX = 1024 * 1024 // 1MB
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    err.hidden = true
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
    const url = 'https://github.com/TimvanSteenbergen/solidpros_eu/issues/new?title=' +
      encodeURIComponent(`[feedback] ${title}`) + '&body=' + encodeURIComponent(body)
    window.open(url, '_blank')
  })
}
initFeedback()
