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
await page.goto(BASE + 'personen.html?lang=nl')
await page.waitForTimeout(1200)
await page.goto(BASE + 'bedrijven.html?lang=nl')
await page.waitForTimeout(1200)
const video = page.video()
await context.close()
await browser.close()
await video.saveAs(OUT)
console.log('demo-video opgeslagen:', OUT)
