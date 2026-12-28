#!/usr/bin/env node
// Genereert een demo-video van de website (file://) en slaat deze op als
// demo-pr-<PR number>.webm in de repo-root. Draait in GitHub Actions.
import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'

const PR = process.env.PR_NUMBER || 'x'
const OUT = process.env.VIDEO_OUT || `demo-pr-${PR}.webm`
const BASE = `file://${process.cwd()}/`

const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  recordVideo: { dir: '/tmp/demo-videos', size: { width: 1280, height: 800 } },
})
const page = await context.newPage()
await page.goto(BASE + 'index.html')
await page.waitForTimeout(1200)
for (const lang of ['nl', 'en', 'de']) {
  await page.selectOption('#lang-select', lang)
  await page.waitForTimeout(800)
}
await page.goto(BASE + 'solidpods-for-persons.html?lang=nl')
await page.waitForTimeout(1200)
await page.goto(BASE + 'solidpods-for-companies.html?lang=nl')
await page.waitForTimeout(1200)
const video = page.video()
// Volgorde is essentieel: saveAs moet vóór context.close()/browser.close()
// — daarna is de video-bron weg ("Target page, context or browser has
// been closed"). Eerst de pagina sluiten rondt de opname af.
await page.close()
await video.saveAs(OUT)
await context.close()
await browser.close()
console.log('demo-video opgeslagen:', OUT)
