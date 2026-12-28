#!/usr/bin/env node
// Bouwt assets/site.js uit assets/i18n.js + assets/app.js als classic script
// (zonder import/export), zodat de site zonder bundler werkt.
//
// Gebruik: node scripts/build-site.mjs
// Draai dit na iedere wijziging in i18n.js of app.js — bewerk site.js niet
// met de hand, want het wordt bij de volgende build overschreven.
import { readFileSync, writeFileSync } from 'node:fs'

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
