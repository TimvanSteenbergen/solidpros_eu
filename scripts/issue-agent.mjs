#!/usr/bin/env node
// Issue-agent v4: lost eenvoudige feedback-klussen op met REGELS
// (tekstvervanging, labels verwijderen, iconen op knoppen) en bouwt na
// iedere fix de gegenereerde bestanden (root-.html + site.js) opnieuw.
// De LLM-fallback is voorlopig UIT; alleen actief met AGENT_ENABLE_LLM=1.

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'

const REPO = process.env.GITHUB_REPOSITORY
const ISSUE_NUMBER = String(process.env.ISSUE_NUMBER)
const EVENT = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
const issue = EVENT.issue || JSON.parse(execSync(`gh api repos/${REPO}/issues/${ISSUE_NUMBER}`, { encoding: 'utf8' }))
const TITLE = (issue.title || '').toLowerCase()
const BODY_RAW = issue.body || ''
const BODY = BODY_RAW.toLowerCase()
const TEXT = `${TITLE}\n${BODY}`

// Genummerde eisen uit de body ("1. ...", "2. ...") + code-fragmenten (backticks / HTML-tags)
const REQUIREMENTS = BODY_RAW.split(/\n\s*\d+\./).map((s) => s.trim()).filter(Boolean)
const SNIPPETS = [
  ...[...BODY_RAW.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]),
  ...[...BODY_RAW.matchAll(/<\/?[a-z][^>\n]*>/gi)].map((m) => m[0]),
]

const gh = (args) => execSync(`gh ${args}`, { encoding: 'utf8' }).trim()
const log = (...a) => console.log('[issue-agent]', ...a)

function comment(body) {
  writeFileSync('/tmp/comment.md', body)
  gh(`api repos/${REPO}/issues/${ISSUE_NUMBER}/comments -F body=@/tmp/comment.md`)
}

function setStatus(status) {
  try {
    gh(`api -X PATCH repos/${REPO}/issues/${ISSUE_NUMBER} -f status='${status}'`)
    log(`status -> ${status}`)
  } catch {
    try {
      gh(`api -X POST repos/${REPO}/issues/${ISSUE_NUMBER}/labels -f labels[]='status: ${status.toLowerCase()}'`)
      log(`label -> status: ${status.toLowerCase()}`)
    } catch (e) {
      log(`status kon niet gezet worden: ${e.message}`)
    }
  }
}

function addLabel(label) {
  try {
    gh(`api -X POST repos/${REPO}/issues/${ISSUE_NUMBER}/labels -f labels[]='${label}'`)
  } catch {}
}

// Legacy-regels hieronder bewerkte vroeger de GEGENEREERDE root-.html.
// Sinds de snippets-architectuur bewerken ze de bronnen; de build na de
// fix regenereert de root-.html daarna zelf.
const HTML_FILES = execSync(`git ls-files 'snippets/*.html' 'src/pages/*.html'`, { encoding: 'utf8' })
  .trim().split('\n').filter(Boolean)

// Haalt uit titel/body een letterlijke vervanging: Vervang "X" door "Y".
// Gebruikt de ONbewerkte titel/body (hoofdlettergevoelig!), niet de
// lowercased TEXT - "Daardoor" en "daardoor" zijn immers verschillende
// strings en juist dáár gaat het bij dit soort feedback om.
function extractReplacement() {
  const raw = `${issue.title || ''}\n${BODY_RAW}`
  const m = raw.match(/vervang\s+["“”']([^"“”'\n]+)["“”']\s+door\s+["“”']([^"“”'\n]+)["“”']/i)
  if (!m) return null
  return { from: m[1], to: m[2] }
}

// ---- Helpers voor de eenvoudige-feedback-regels ----
const ICON_EMOJI = {
  camera: '📷', photo: '📷', trash: '🗑️', delete: '🗑️', upload: '⬆️', download: '⬇️',
  plus: '➕', add: '➕', refresh: '🔄', reload: '🔄', warning: '⚠️', info: 'ℹ️',
  star: '⭐', heart: '❤️', check: '✅', cross: '❌', edit: '✏️', pencil: '✏️',
  search: '🔍', lock: '🔒', mail: '✉️', email: '✉️', document: '📄', file: '📄',
}

// Bron-bestanden met html (snippets + paginabronnen); de root-.html is
// GEGENEREERD en wordt na iedere fix opnieuw gebouwd.
function sourceHtmlFiles() {
  return execSync(`git ls-files 'snippets/*.html' 'src/pages/*.html'`, { encoding: 'utf8' })
    .trim().split('\n').filter(Boolean)
}

// Alle letterlijke teksten tussen aanhalingstekens in titel+body.
function quotedTexts() {
  const raw = `${issue.title || ''}\n${BODY_RAW}`
  return [...raw.matchAll(/["“”']([^"“”'\n]+)["“”']/g)].map((m) => m[1])
}

// Parse "add <icoon>-icon to button 'X'" uit titel+body.
function iconRequest() {
  const raw = `${issue.title || ''}\n${BODY_RAW}`
  const m = raw.match(/(?:add|zet|plaats)(?:\s+a)?\s+([a-z]+)[ -](?:icon|icoon)[^'"]*?button\s+["“”']([^"“”'\n]+)["“”']/i)
  if (!m) return null
  return { emoji: ICON_EMOJI[m[1].toLowerCase()] || null, keys: i18nKeysForTexts([m[2]]) }
}

// Vind i18n-sleutels waarvan de nl- of en-tekst overeenkomt met één van de
// gegeven teksten (hoofdletterongevoelig, getrimd). Leest assets/i18n.js.
function i18nKeysForTexts(texts) {
  if (!existsSync('assets/i18n.js')) return []
  const wanted = texts.map((t) => t.trim().toLowerCase())
  const keys = new Set()
  for (const line of readFileSync('assets/i18n.js', 'utf8').split('\n')) {
    const m = line.match(/^\s+([a-zA-Z_][a-zA-Z0-9_]*):\s*'((?:[^'\\]|\\.)*)',?\s*$/)
    if (!m) continue
    if (wanted.includes(m[2].trim().toLowerCase())) keys.add(m[1])
  }
  return [...keys]
}

// ---- Regels: krijgen nu ook REQUIREMENTS en SNIPPETS uit de issue-body ----
const RULES = [
  {
    // Algemene tekstvervanging uit de feedback zelf: "Vervang X door Y".
    // Staat bewust BOVEN de andere regels: de feedback-titel/-body is
    // leidend, niet een oude regel die toevallig op een trefwoord matcht.
    id: 'vervang-text',
    matches: () => extractReplacement() !== null,
    apply: () => {
      const { from, to } = extractReplacement()
      const files = execSync(`git ls-files '*.html' '*.js' '*.css' '*.json' '*.md'`, { encoding: 'utf8' })
        .trim()
        .split('\n')
        .filter(Boolean)
      const changed = []
      for (const f of files) {
        if (!existsSync(f)) continue
        const c = readFileSync(f, 'utf8')
        if (!c.includes(from)) continue
        writeFileSync(f, c.split(from).join(to))
        changed.push(f)
      }
      log(`vervang-text: "${from}" -> "${to}" in ${changed.length} bestand(en)`)
      return changed
    },
    verifyFiles: () => {
      const { from, to } = extractReplacement()
      const files = execSync(`git ls-files '*.html' '*.js' '*.css' '*.json' '*.md'`, { encoding: 'utf8' })
        .trim()
        .split('\n')
        .filter(Boolean)
      const stillThere = files.some((f) => existsSync(f) && readFileSync(f, 'utf8').includes(from))
      const nowThere = files.some((f) => existsSync(f) && readFileSync(f, 'utf8').includes(to))
      return !stillThere && nowThere
    },
  },
  {
    id: 'hero-contrast',
    matches: (t) => /onleesbaar|contrast|kleur|leesbaar/.test(t) && /hero|titel|kop/i.test(t),
    fix: {
      file: 'assets/style.css',
      search: '.hero h1 { font-size:',
      replace: '.hero h1 { color: #fff; font-size:',
      guard: (c) => c.includes('.hero h1 {') && !c.includes('.hero h1 { color: #fff;'),
    },
    verify: (c) => c.includes('.hero h1 { color: #fff;'),
  },
  {
    id: 'remove-nav-item-from-snippet',
    matches: (t, snippets) => /remove|verwijder|weg|delete/.test(t) && snippets.some((s) => s.startsWith('<a ')),
    apply: () => {
      const changed = []
      for (const f of HTML_FILES) {
        if (!existsSync(f)) continue
        let c = readFileSync(f, 'utf8')
        for (const snip of SNIPPETS.filter((s) => s.startsWith('<a '))) {
          if (c.includes(snip)) {
            c = c.replace(snip, '')
            changed.push(f)
          }
        }
        writeFileSync(f, c)
      }
      return changed
    },
    verifyFiles: () => HTML_FILES.every((f) => !existsSync(f) || !SNIPPETS.some((s) => s.startsWith('<a ') && readFileSync(f, 'utf8').includes(s))),
  },
  {
    id: 'add-feedback-tag',
    // LET OP: feedback-issues beginnen steevast met "[feedback]" in de
    // titel - dáár mogen we NIET op matchen, want dan pakt elke
    // feedback-issue deze oude regel (dat was de bug bij #8). Alleen
    // matchen als de feedback echt om een feedback-knop/link/tag vraagt.
    matches: (t) =>
      /feedback/.test(t) && /(toevoeg|toevoegen|knop|link|tag|footer|mailto)/.test(t),
    apply: () => {
      const changed = []
      for (const f of HTML_FILES) {
        if (!existsSync(f)) continue
        const c = readFileSync(f, 'utf8')
        if (c.includes('id="feedback-tag"')) continue
        const link = '        <a id="feedback-tag" href="mailto:info@solidpods.eu?subject=Feedback">Feedback</a>\n'
        if (!c.includes('<nav aria-label="Footer">')) continue
        writeFileSync(f, c.replace('<nav aria-label="Footer">', '<nav aria-label="Footer">\n' + link))
        changed.push(f)
      }
      return changed
    },
    verifyFiles: () => existsSync('snippets/footer.html') && readFileSync('snippets/footer.html', 'utf8').includes('id="feedback-tag"'),
  },
  {
    // Eenvoudige feedback-klus: "Remove text 'X'" / "Verwijder de tekst 'X'".
    // Geval A: een ZELFSTAAND label dat alléén een i18n-span bevat
    // (bijv. <label><span data-i18n="fb_shot"></span></label>) -> hele label weg.
    // Geval B: een label mét invoerveld -> alleen de tekst-span weg, de input
    // blijft (bijv. "Remove text 'Document (ODF, max 1MB)'").
    // Teksten die door JavaScript worden opgebouwd (bijv. voorbeeldknoppen)
    // kan deze regel niet aan; die triagen we bewust.
    id: 'verwijder-label',
    matches: (t) => /remove (the )?text|verwijder (de )?tekst/i.test(t),
    apply: () => {
      const keys = i18nKeysForTexts(quotedTexts())
      if (!keys.length) {
        log('verwijder-label: geen i18n-sleutel gevonden voor de genoemde teksten')
        return []
      }
      const changed = []
      for (const f of sourceHtmlFiles()) {
        if (!existsSync(f)) continue
        let c = readFileSync(f, 'utf8')
        const before = c
        for (const key of keys) {
          // Geval A: zelfstaand label -> hele regel weg.
          const reA = new RegExp(`^[ \\t]*<label>[ \\t]*<span data-i18n="${key}"></span>[ \\t]*</label>[ \\t]*\\r?\\n`, 'm')
          c = c.replace(reA, '')
          // Geval B: label mét input -> alleen de span weg.
          const reB = new RegExp(`(<label>)[ \\t]*<span data-i18n="${key}"></span>(?=[ \\t]*<input)`)
          c = c.replace(reB, '$1')
        }
        if (c !== before) {
          writeFileSync(f, c)
          changed.push(f)
        }
      }
      log(`verwijder-label: sleutels [${keys.join(', ')}] uit ${changed.length} bestand(en)`)
      return changed
    },
    verifyFiles: () => {
      const keys = i18nKeysForTexts(quotedTexts())
      if (!keys.length) return false
      // Geen i18n-span meer direct binnen een <label> voor deze sleutels
      // (spans in knoppen e.d. mogen blijven staan).
      return sourceHtmlFiles().every((f) => {
        if (!existsSync(f)) return true
        const c = readFileSync(f, 'utf8')
        return !keys.some((key) => new RegExp(`<label>[ \\t]*<span data-i18n="${key}"`).test(c))
      })
    },
  },
  {
    // Eenvoudige feedback-klus: "add camera-icon to button 'X'".
    // Zet een emoji vóór de tekst van de knop met die tekst. Staat de
    // tekst via data-i18n op de knop zelf, dan herstructureert de regel
    // naar <button>EMOJI <span data-i18n="..."></span></button>, zodat
    // applyLang de emoji niet overschrijft.
    id: 'icoon-op-knop',
    matches: (t) => /(add|zet|plaats).{0,30}(icon|icoon)/i.test(t) && /button|knop/i.test(t),
    apply: () => {
      const req = iconRequest()
      if (!req) { log('icoon-op-knop: patroon niet herkend'); return [] }
      const { emoji, keys } = req
      if (!emoji) { log('icoon-op-knop: onbekend icoon'); return [] }
      if (!keys.length) { log('icoon-op-knop: geen i18n-sleutel voor de knoptekst'); return [] }
      const changed = []
      for (const f of sourceHtmlFiles()) {
        if (!existsSync(f)) continue
        let c = readFileSync(f, 'utf8')
        const before = c
        for (const key of keys) {
          // Geval A: data-i18n staat op de knop zelf -> herstructureer.
          const reA = new RegExp(`<button([^>]*?) data-i18n="${key}"([^>]*)>([^<]*)</button>`)
          c = c.replace(reA, (match, pre, post) => `<button${pre}${post}>${emoji} <span data-i18n="${key}"></span></button>`)
          // Geval B: knop heeft al een inner span -> emoji ervóór.
          const reB = new RegExp(`(<button[^>]*>)(<span data-i18n="${key}"></span>)`)
          c = c.replace(reB, `$1${emoji} $2`)
        }
        if (c !== before) {
          writeFileSync(f, c)
          changed.push(f)
        }
      }
      log(`icoon-op-knop: ${emoji} bij sleutels [${keys.join(', ')}] in ${changed.length} bestand(en)`)
      return changed
    },
    verifyFiles: () => {
      const req = iconRequest()
      if (!req || !req.emoji || !req.keys.length) return false
      return sourceHtmlFiles().some((f) => {
        if (!existsSync(f)) return false
        const c = readFileSync(f, 'utf8')
        return req.keys.some((key) => {
          const idx = c.indexOf(`data-i18n="${key}"`)
          return idx >= 0 && c.slice(Math.max(0, idx - 200), idx).includes(req.emoji)
        })
      })
    },
  },
]

function applyRules() {
  // Pas ALLE passende regels toe (issues hebben vaak meerdere eisen);
  // iedere regel wordt afzonderlijk geverifieerd. Gefaalde regels worden
  // overgeslagen en gelogd.
  const appliedIds = []
  const files = new Set()
  for (const rule of RULES) {
    if (!rule.matches(TEXT, SNIPPETS)) continue
    let ruleFiles = []
    if (rule.fix) {
      const { file, search, replace, guard } = rule.fix
      if (!existsSync(file)) continue
      const c = readFileSync(file, 'utf8')
      if (guard && !guard(c)) continue
      if (!c.includes(search)) continue
      writeFileSync(file, c.replace(search, replace))
      ruleFiles = [file]
      if (rule.verify && !rule.verify(readFileSync(file, 'utf8'))) {
        log(`regel ${rule.id} geverifieerd FAILED`)
        continue
      }
    } else if (rule.apply) {
      ruleFiles = rule.apply()
      if (!ruleFiles.length) continue
      if (rule.verifyFiles && !rule.verifyFiles()) {
        log(`regel ${rule.id} verificatie FAILED`)
        continue
      }
    }
    log(`regel ${rule.id} toegepast + geverifieerd op: ${ruleFiles.join(', ')}`)
    appliedIds.push(rule.id)
    ruleFiles.forEach((f) => files.add(f))
  }
  if (!appliedIds.length) return null
  return { rule: appliedIds.join('+'), files: [...files] }
}

// Roept het LLM aan; geeft de antwoordtekst terug of null bij een API-fout.
async function callLlm(prompt, model) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.AGENT_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model, max_tokens: 4000, messages: [{ role: 'user', content: prompt }] }),
  })
  const data = await res.json()
  if (!res.ok) {
    log(`LLM API-fout ${res.status}: ${JSON.stringify(data).slice(0, 300)}`)
    return null
  }
  return (data.content || []).map((c) => c.text || '').join('\n')
}

// Haalt een unified diff uit een LLM-antwoord. Het model verpakt de diff
// wisselend: in een codeblok (soms met inhoud op dezelfde regel als de
// fence), met of zonder 'diff --git'-headers, soms met toelichting eromheen.
function extractDiff(text) {
  const looksLikeDiff = (s) => s.includes('@@') && (s.includes('diff --git') || /^--- /m.test(s))
  const blocks = [...text.matchAll(/```(?:diff)?[^\S\n]*\n?([\s\S]*?)```/g)].map((m) => m[1])
  const fromBlock = blocks.find(looksLikeDiff)
  if (fromBlock) return fromBlock
  const startIdx = text.search(/^(diff --git |--- )/m)
  if (startIdx >= 0) {
    const cand = text.slice(startIdx).replace(/```[\s\S]*$/, '')
    if (looksLikeDiff(cand)) return cand
  }
  return null
}

// Optionele LLM-fallback voor issues zonder regel (vereist AGENT_API_KEY secret)
async function tryLlm() {
  if (!process.env.AGENT_API_KEY) {
    log('LLM-fallback overgeslagen: AGENT_API_KEY ontbreekt')
    return null
  }
  const model = process.env.AGENT_MODEL || 'claude-sonnet-5-5'
  try {
    // Bronbestanden mét inhoud meegeven: zonder inhoud kan het model geen
    // betrouwbare diff maken (het weigerde dat eerder terecht).
    const sourceFiles = execSync(
      `git ls-files 'snippets/*.html' 'src/pages/*.html' 'assets/app.js' 'assets/style.css'`,
      { encoding: 'utf8' }
    ).trim().split('\n')
    const parts = sourceFiles.map((f) => `=== ${f} ===\n${readFileSync(f, 'utf8')}`)
    // i18n.js is ~168KB (24 taalblokken); geef LANGS + het nl-blok + de staart
    // (FB_EXAMPLES, LANG_ADJECTIVES) mee en vermeld de repetitie expliciet.
    const i18nLines = readFileSync('assets/i18n.js', 'utf8').split('\n')
    const enIdx = i18nLines.findIndex((l) => l.startsWith('  en: {'))
    const fbIdx = i18nLines.findIndex((l) => l.startsWith('export const FB_EXAMPLES'))
    parts.push(
      '=== assets/i18n.js (gedeeltelijk) ===\n' +
        i18nLines.slice(0, enIdx).join('\n') +
        '\n// ... [STRINGS herhaalt hierna dezelfde sleutels voor 24 talen: en, de, fr, es, it, pt, pl, sv, da, fi, et, bg, hr, cs, el, hu, ga, lv, lt, mt, ro, sk, sl. Tekstwijzigingen doorvoeren in ALLE taalblokken.] ...\n\n' +
        i18nLines.slice(fbIdx).join('\n')
    )
    const prompt = `Je bent een code-agent. Los dit GitHub issue op in deze repo.\nIssue titel: ${issue.title}\nIssue body:\n${BODY_RAW}\nHier zijn de werkelijke inhoud van de bronbestanden:\n\n${parts.join('\n\n')}\n\nGeef ALLE te wijzigen bestanden terug als unified diff met paden relatief aan de repo-root (bv. a/snippets/feedback.html en b/snippets/feedback.html).\nBelangrijk: de root-.html-bestanden en assets/site.js zijn GEGENEREERD. Bewerk NOOIT die bestanden zelf, maar alleen bovenstaande bronnen. Na jouw patch draait de build (node scripts/build-site.mjs) automatisch, die de gegenereerde bestanden bijwerkt.\nGeef ALLEEN de unified diff terug, zonder toelichting ervoor of erna.`
    const fullPrompt =
      prompt +
      '\n\nFormaatvoorbeeld van een geldige diff (elke header en elke @@-hunk op een EIGEN regel):\n' +
      'diff --git a/snippets/feedback.html b/snippets/feedback.html\n' +
      '--- a/snippets/feedback.html\n' +
      '+++ b/snippets/feedback.html\n' +
      '@@ -12,7 +12,6 @@\n' +
      ' contextregel\n' +
      '-verwijderde regel\n' +
      '+nieuwe regel\n' +
      ' contextregel'
    log(`LLM-aanroep met model ${model}`)
    const text = await callLlm(fullPrompt, model)
    if (text == null) return null
    log(`LLM-antwoord ontvangen: ${text.length} tekens`)
    let diff = extractDiff(text)
    if (!diff) {
      log(`LLM-antwoord zonder bruikbare diff. Begin: ${text.slice(0, 400).replace(/\s+/g, ' ')}`)
      return null
    }
    // Toepassen; bij een mislukte git apply één reparatiepoging waarin de
    // foutmelding teruggaat naar het model voor een gecorrigeerde diff.
    let applied = false
    for (let attempt = 1; attempt <= 2 && !applied; attempt++) {
      writeFileSync('/tmp/llm.patch', diff)
      try {
        execSync('git apply --whitespace=fix -C1 /tmp/llm.patch', { stdio: 'pipe' })
        applied = true
      } catch (e) {
        const errMsg = String(e.stderr || e.message || e)
        log(`git apply poging ${attempt} mislukt: ${errMsg.slice(0, 300)}`)
        if (attempt === 2) break
        const repair = await callLlm(
          'Mijn git apply faalde op jouw diff.\nFoutmelding:\n' + errMsg.slice(0, 1500) +
            '\nJouw diff:\n' + diff +
            '\nGeef een gecorrigeerde unified diff terug: elke header (diff --git, ---, +++) en elke @@-hunk op een EIGEN regel. Geef ALLEEN de diff.',
          model
        )
        if (!repair) break
        const fixed = extractDiff(repair)
        if (!fixed) {
          log('reparatie-antwoord zonder bruikbare diff')
          break
        }
        diff = fixed
      }
    }
    if (!applied) return null
    // Genereer afgeleide bestanden opnieuw (assets/site.js + root-.html),
    // zodat de fix ook in de deploybare bestanden terechtkomt.
    try {
      execSync('node scripts/build-site.mjs', { stdio: 'pipe' })
      log('build-site.mjs gedraaid na LLM-patch')
    } catch (e) {
      log(`build na LLM-patch mislukt: ${e.message}`)
    }
    const changed = execSync('git diff --name-only', { encoding: 'utf8' }).trim().split('\n').filter(Boolean)
    log(`LLM-patch toegepast op: ${changed.join(', ')}`)
    return { rule: 'llm', files: changed }
  } catch (e) {
    log(`LLM-fallback mislukt: ${e.message}`)
    return null
  }
}

function prepareBranch() {
  const branch = `agent/fix-issue-${ISSUE_NUMBER}-f46487`
  execSync('git config user.email "github-actions[bot]@users.noreply.github.com"')
  execSync('git config user.name "github-actions[bot]"')
  execSync('git fetch origin')
  const remoteExists = execSync(`git ls-remote --heads origin ${branch}`, { encoding: 'utf8' }).trim()
  if (remoteExists) {
    execSync(`git checkout ${branch}`)
    execSync('git reset --hard origin/main')
  } else {
    execSync(`git checkout -b ${branch}`)
  }
  return branch
}

// Wijst het issue toe aan de GitHub Copilot coding agent.
// Geeft true bij succes; bij mislukking (bijv. Copilot niet ingeschakeld
// voor deze repo) false, zodat de aanroeper op needs-triage kan terugvallen.
function assignToCopilot() {
  try {
    gh(`api -X POST repos/${REPO}/issues/${ISSUE_NUMBER}/assignees -f assignees[]='copilot'`)
    return true
  } catch (e) {
    log(`toewijzen aan @copilot mislukt: ${String(e.message).slice(0, 200)}`)
    return false
  }
}

async function main() {
  log(`issue #${ISSUE_NUMBER}: "${issue.title}" (${REQUIREMENTS.length} eisen, ${SNIPPETS.length} snippets in body)`)
  setStatus('In progress')

  const branch = prepareBranch()
  let applied = applyRules()
  // LLM-fallback is voorlopig UIT; alleen aanzetten met AGENT_ENABLE_LLM=1
  // (repo-variable in de workflow). Regels hebben de voorkeur.
  if (!applied && process.env.AGENT_ENABLE_LLM === '1') applied = await tryLlm()

  // Bouw de gegenereerde bestanden (root-.html + assets/site.js) na iedere
  // fix, zodat bron-wijzigingen ook in de deploybare bestanden terechtkomen.
  try {
    execSync('node scripts/build-site.mjs', { stdio: 'pipe' })
    log('build-site.mjs gedraaid na fix')
  } catch (e) {
    log(`build na fix mislukt: ${e.message}`)
  }
  // Alle daadwerkelijk gewijzigde bestanden (bronnen + gegenereerd).
  const changedFiles = execSync('git diff --name-only', { encoding: 'utf8' }).trim().split('\n').filter(Boolean)
  if (applied && !changedFiles.length) {
    log('fix leverde na de build geen wijzigingen op; toch triagen')
    applied = null
  }

  if (!applied) {
    // Hybride variant: geen regel past -> wijs het issue toe aan de GitHub
    // Copilot coding agent voor de structurele klussen. Lukt het toewijzen
    // niet, dan vallen we hieronder terug op needs-triage.
    if (assignToCopilot()) {
      comment(
        `🤖 Issue-agent: geen regel past bij #${ISSUE_NUMBER} ("${issue.title}").\n` +
          (REQUIREMENTS.length ? `Eisen uit de body:\n${REQUIREMENTS.map((r, i) => `${i + 1}. ${r.split('\n')[0]}`).join('\n')}\n` : '') +
          'Het issue is toegewezen aan **@copilot** (GitHub coding agent) voor verdere afhandeling.',
      )
      log('geen regel past; issue toegewezen aan @copilot')
      return
    }
    addLabel('needs-triage')
    comment(
      `🤖 Issue-agent: geen automatische fix gevonden voor #${ISSUE_NUMBER} ("${issue.title}").\n` +
        (REQUIREMENTS.length ? `Eisen uit de body:\n${REQUIREMENTS.map((r, i) => `${i + 1}. ${r.split('\n')[0]}`).join('\n')}\n` : '') +
        'Gelabeld als `needs-triage` voor handmatige afhandeling.',
    )
    log('geen fix; getriaged')
    return
  }

  // Demo-video van de site mét fix — specifiek voor deze wijziging:
  // de agent geeft de gewijzigde bestanden, de regel en de issue-titel
  // mee, zodat de demo de daadwerkelijke aanpassing laat zien.
  let videoFile = null
  try {
    execSync('node scripts/demo-video.mjs', {
      env: {
        ...process.env,
        VIDEO_OUT: `demo-issue-${ISSUE_NUMBER}.webm`,
        PR_NUMBER: ISSUE_NUMBER,
        DEMO_FILES: changedFiles.join(','),
        DEMO_RULE: applied.rule,
        DEMO_ISSUE_TITLE: issue.title,
      },
    })
    videoFile = `demo-issue-${ISSUE_NUMBER}.webm`
  } catch (e) {
    log(`demo-video mislukt (gaat verder zonder): ${e.message}`)
  }

  execSync(`git add ${changedFiles.join(' ')}${videoFile ? ' ' + videoFile : ''}`)
  // Commit-message via bestand: de issue-titel kan aanhalingstekens
  // bevatten, die breken een -m "..." op de shell.
  writeFileSync(
    '/tmp/commit-msg.txt',
    `Fix #${ISSUE_NUMBER}: ${applied.rule} (automatisch)${videoFile ? ' + demo-video' : ''}\n\n` +
      `Issue-titel: ${issue.title}\n`,
  )
  execSync('git commit -F /tmp/commit-msg.txt')
  execSync(`git push --force-with-lease -u origin ${branch}`)

  writeFileSync(
    '/tmp/pr-body.md',
    `## Summary\n- Automatische fix door issue-agent voor issue #${ISSUE_NUMBER}\n- Issue-titel: ${issue.title}\n- Regel: \`${applied.rule}\`\n- Bestanden: ${changedFiles.map((f) => `\`${f}\``).join(', ')}${videoFile ? `\n- Demo-video: \`${videoFile}\`` : ''}\n\n## Issue-beschrijving\n${BODY_RAW}\n\n## Eisen uit het issue\n${REQUIREMENTS.map((r, i) => `${i + 1}. ${r.split('\n')[0]}`).join('\n') || '(geen genummerde eisen)'}\n\nCloses #${ISSUE_NUMBER}\n`,
  )
  writeFileSync('/tmp/pr-title.txt', `Fix #${ISSUE_NUMBER}: ${applied.rule} (automatisch)`)
  // Idempotent: als er al een PR voor deze branch is, hergebruik/update die
  let pr
  const existing = gh(`pr list --repo ${REPO} --head ${branch} --json url --jq '.[0].url // empty'`).trim()
  if (existing) {
    gh(`pr edit ${existing} --repo ${REPO} --title "$(cat /tmp/pr-title.txt)" --body-file /tmp/pr-body.md`)
    pr = existing
    log('bestaande PR geüpdatet:', pr)
  } else {
    pr = gh(
      // Geen --draft meer: PR's worden direct als ready-for-review
      // aangemaakt, zodat de auto-merge action ze na approval kan mergen.
      `pr create --repo ${REPO} --head ${branch} --base main ` +
        `--title "$(cat /tmp/pr-title.txt)" --body-file /tmp/pr-body.md`,
    )
    log('PR aangemaakt:', pr)
  }
  setStatus('In review')
  comment(`🤖 Issue-agent: fix voor #${ISSUE_NUMBER} (regel \`${applied.rule}\`) staat in ${branch} — PR: ${pr}${videoFile ? `\nDemo-video: \`${videoFile}\` in de branch` : ''}`)
}

main().catch((e) => {
  console.error('[issue-agent] fout:', e.message)
  try {
    comment(`🤖 Issue-agent kon het issue niet automatisch oplossen: ${e.message}`)
  } catch {}
  process.exit(1)
})
