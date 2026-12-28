#!/usr/bin/env node
// Genereert een demo-video die SPECIFIEK is voor de gemaakte wijziging:
// 1. Openingsshot op de homepagina met een banner met de issue-titel.
// 2. Gewijzigde i18n-teksten: bezoekt de pagina('s) waar die teksten
//    voorkomen en markeert de gewijzigde elementen (oranje omlijning).
// 3. Gewijzigde HTML-pagina's: bezoekt die pagina's en scrollt erover.
// 4. Gewijzigde CSS: scrollt langzaam over de pagina's.
// Zijn er geen wijzigingen gedetecteerd, dan volgt de oude algemene
// rondleiding (fallback).
//
// Env:
//   PR_NUMBER, VIDEO_OUT           (bestaand)
//   DEMO_FILES                     komma-gescheiden gewijzigde bestanden
//                                  (door de issue-agent meegegeven)
//   DEMO_RULE, DEMO_ISSUE_TITLE    context voor banner en logging
// Zonder DEMO_FILES detecteert het script zelf via git diff (werkt zowel
// voor uncommitted wijzigingen in de issue-agent als voor gecommitte
// wijzigingen in de pr-demo-video workflow).
import { chromium } from 'playwright'
import { execSync } from 'node:child_process'
import { readFileSync, readdirSync, existsSync } from 'node:fs'

const PR = process.env.PR_NUMBER || 'x'
const OUT = process.env.VIDEO_OUT || `demo-pr-${PR}.webm`
const BASE = `file://${process.cwd()}/`
const ISSUE_TITLE = process.env.DEMO_ISSUE_TITLE || ''
const RULE = process.env.DEMO_RULE || ''

const log = (...a) => console.log('[demo-video]', ...a)

function gitDiff(args) {
  try {
    return execSync(`git ${args}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return ''
  }
}

// Gewijzigde bestanden: env (issue-agent) > diff committed > diff working tree.
function changedFiles() {
  if (process.env.DEMO_FILES) {
    return process.env.DEMO_FILES.split(',').map((s) => s.trim()).filter(Boolean)
  }
  const files = new Set()
  for (const d of [
    gitDiff('diff --name-only origin/main...HEAD'),
    gitDiff('diff --name-only main...HEAD'),
    gitDiff('diff --name-only'),
  ]) {
    for (const f of d.split('\n').map((s) => s.trim()).filter(Boolean)) files.add(f)
  }
  return [...files]
}

// Gewijzigde data-i18n-sleutels uit toegevoegde diff-regels van i18n.js/site.js.
// Alleen echte STRINGS-regels: exact 4 spaties inspringing, beginnend met een
// letter (zo vallen FB_EXAMPLES-regels zoals "  nl: [" en "      desc:" af),
// en alle sleutels op zo'n regel (ook bij meerdere sleutels per regel).
function changedI18nKeys() {
  const keys = new Set()
  for (const d of [
    gitDiff('diff -U0 origin/main...HEAD -- assets/i18n.js assets/site.js'),
    gitDiff('diff -U0 main...HEAD -- assets/i18n.js assets/site.js'),
    gitDiff('diff -U0 -- assets/i18n.js assets/site.js'),
  ]) {
    for (const line of d.split('\n')) {
      if (!/^\+    [a-zA-Z]/.test(line)) continue
      for (const m of line.matchAll(/([a-zA-Z][a-zA-Z0-9_]*): '/g)) keys.add(m[1])
    }
  }
  return [...keys]
}

// Welke HTML-bestanden bevatten elementen met deze data-i18n-sleutels?
function pagesForKeys(keys) {
  const map = new Map()
  if (!keys.length) return map
  for (const f of readdirSync('.').filter((f) => f.endsWith('.html'))) {
    const c = readFileSync(f, 'utf8')
    const found = keys.filter((k) => c.includes(`data-i18n="${k}"`))
    if (found.length) map.set(f, found)
  }
  return map
}

const files = changedFiles()
const keys = changedI18nKeys()
log('gewijzigde bestanden:', files.join(', ') || '(geen gedetecteerd)')
log('gewijzigde i18n-sleutels:', keys.join(', ') || '(geen)')

const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  recordVideo: { dir: '/tmp/demo-videos', size: { width: 1280, height: 800 } },
})
const page = await context.newPage()

async function showBanner(text) {
  await page.evaluate((t) => {
    const d = document.createElement('div')
    d.id = 'demo-banner'
    d.style.cssText =
      'position:fixed;top:0;left:0;right:0;background:#0b5fff;color:#fff;' +
      'padding:12px 18px;font:600 17px system-ui;z-index:999999;' +
      'box-shadow:0 2px 8px rgba(0,0,0,.3)'
    d.textContent = t
    document.body.appendChild(d)
  }, text)
}

async function highlight(keysOnPage) {
  await page.evaluate((ks) => {
    let style = document.getElementById('demo-highlight-style')
    if (!style) {
      style = document.createElement('style')
      style.id = 'demo-highlight-style'
      style.textContent =
        '.demo-highlight{outline:3px solid #ff9800 !important;outline-offset:3px;border-radius:4px}'
      document.head.appendChild(style)
    }
    let first = null
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      if (ks.includes(el.getAttribute('data-i18n'))) {
        el.classList.add('demo-highlight')
        if (!first) first = el
      }
    })
    if (first) first.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, keysOnPage)
}

// 1. Openingsshot met de context van de wijziging.
const bannerText = ISSUE_TITLE
  ? `Fix #${PR}: ${ISSUE_TITLE}`
  : `Demo PR #${PR}${RULE ? ' — regel: ' + RULE : ''}`
await page.goto(BASE + 'index.html')
await showBanner(bannerText)
await page.waitForTimeout(2500)
log('openingsshot:', bannerText)

// 2. Shots voor de specifieke wijziging.
const keyPages = pagesForKeys(keys)
let shots = 0

for (const [file, ks] of keyPages) {
  await page.goto(BASE + file + '?lang=nl')
  await page.waitForTimeout(900)
  await highlight(ks)
  await page.waitForTimeout(2200)
  log(`shot: ${file} — gemarkeerd: ${ks.join(', ')}`)
  shots++
}

for (const f of files.filter((f) => f.endsWith('.html'))) {
  if (keyPages.has(f)) continue
  await page.goto(BASE + f + '?lang=nl')
  await page.waitForTimeout(900)
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }))
  await page.waitForTimeout(1800)
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
  await page.waitForTimeout(800)
  log('shot: gewijzigde pagina', f)
  shots++
}

if (shots === 0 && files.some((f) => f.endsWith('.css'))) {
  for (const f of ['index.html', 'solidpods.html']) {
    if (!existsSync(f)) continue
    await page.goto(BASE + f)
    await page.waitForTimeout(800)
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight / 2, behavior: 'smooth' }))
    await page.waitForTimeout(1500)
    log('shot: CSS-wijziging zichtbaar op', f)
    shots++
  }
}

// 3. Fallback: algemene rondleiding als niets specifieks is gedetecteerd.
if (shots === 0) {
  log('geen specifieke wijziging gedetecteerd; algemene rondleiding')
  await page.goto(BASE + 'index.html')
  await page.waitForTimeout(1200)
  for (const lang of ['nl', 'en', 'de']) {
    await page.selectOption('#lang-select', lang)
    await page.waitForTimeout(800)
  }
  for (const f of ['solidpods-for-persons.html', 'solidpods-for-companies.html']) {
    if (!existsSync(f)) continue
    await page.goto(BASE + f + '?lang=nl')
    await page.waitForTimeout(1200)
  }
}

const video = page.video()
// Volgorde is essentieel: saveAs moet vóór context.close()/browser.close().
await page.close()
await video.saveAs(OUT)
await context.close()
await browser.close()
console.log('demo-video opgeslagen:', OUT)
