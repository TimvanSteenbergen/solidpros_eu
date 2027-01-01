#!/usr/bin/env node
// Bouwt assets/site.js uit assets/i18n.js + assets/app.js als classic script
// (zonder import/export), zodat de site zonder bundler werkt.
//
// Bouwt daarnaast de root-.html-pagina's uit src/pages/*.html: iedere regel
// met <!--#include file="..." --> wordt vervangen door de inhoud van dat
// snippet-bestand (pad relatief aan de repo-root, bijv. snippets/header.html).
//
// Gebruik: node scripts/build-site.mjs
// Draai dit na iedere wijziging in i18n.js, app.js, src/pages/ of snippets/ —
// bewerk site.js en de root-.html-bestanden niet met de hand, want die worden
// bij de volgende build overschreven.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'

const eol = '\r\n' // de repo gebruikt CRLF
const header = '// Gegenereerd: i18n.js + app.js als classic script'

const i18n = readFileSync('assets/i18n.js', 'utf8').replace(/\r\n/g, '\n')
const app = readFileSync('assets/app.js', 'utf8').replace(/\r\n/g, '\n')

const i18nClassic = i18n.replace(/^export /gm, '')
const appClassic = app
  .replace(/^import .*(\n|$)/gm, '') // importregel inclusief newline weg
  .replace(/^export /gm, '')

// Eerst met \n opbouwen, daarna pas eenmalig naar CRLF omzetten.
// Tussen header en i18n geen lege regel, tussen i18n en app wél een.
const out = [header, i18nClassic.trimEnd()].join('\n') + '\n\n' + appClassic.trimEnd() + '\n'
writeFileSync('assets/site.js', out.replace(/\n/g, eol))
console.log('assets/site.js gegenereerd uit i18n.js + app.js')

// --- Pagina's: src/pages/*.html + snippets/ -> root .html ---
const genComment =
  '<!-- GEGENEREERD bestand: bewerk src/pages/ en snippets/, draai daarna node scripts/build-site.mjs -->'

for (const name of readdirSync('src/pages').filter((f) => f.endsWith('.html')).sort()) {
  let html = readFileSync(`src/pages/${name}`, 'utf8').replace(/\r\n/g, '\n')
  html = html.replace(/^[ \t]*<!--#include file="([^"]+)" -->[ \t]*$/gm, (match, file) =>
    readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trimEnd()
  )
  if (html.includes('<!--#include')) {
    throw new Error(`${name}: onopgeloste include-directive resterend`)
  }
  html = html.replace(/(<!DOCTYPE html>\n)/i, `$1${genComment}\n`)
  writeFileSync(name, html.replace(/\n/g, eol))
  console.log(`${name} gegenereerd uit src/pages/${name} + snippets/`)
}
