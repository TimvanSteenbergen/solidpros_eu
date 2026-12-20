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
