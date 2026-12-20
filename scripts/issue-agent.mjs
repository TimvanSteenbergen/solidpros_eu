#!/usr/bin/env node
// Issue-agent: reageert op een nieuw issue, zet status op "In progress",
// probeert het op te lossen, maakt bij succes een PR (status "In review").
// Draait in GitHub Actions.

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'

const REPO = process.env.GITHUB_REPOSITORY
const ISSUE_NUMBER = String(process.env.ISSUE_NUMBER)
const EVENT = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
// Bij workflow_dispatch zit er geen issue in het event: haal hem op via de API.
const issue =
  EVENT.issue || JSON.parse(execSync(`gh api repos/${REPO}/issues/${ISSUE_NUMBER}`, { encoding: 'utf8' }))
const TITLE = (issue.title || '').toLowerCase()
const BODY = (issue.body || '').toLowerCase()
const TEXT = `${TITLE} ${BODY}`

const gh = (args) => execSync(`gh ${args}`, { encoding: 'utf8' }).trim()
const log = (...a) => console.log('[issue-agent]', ...a)

function comment(body) {
  writeFileSync('/tmp/comment.md', body)
  gh(`api repos/${REPO}/issues/${ISSUE_NUMBER}/comments -F body=@/tmp/comment.md`)
}

// Status zetten: probeer native issue-status, val terug op label.
function setStatus(status) {
  try {
    gh(`api -X PATCH repos/${REPO}/issues/${ISSUE_NUMBER} -f status='${status}'`)
    log(`status -> ${status}`)
  } catch {
    const label = `status: ${status.toLowerCase()}`
    try {
      gh(`api -X POST repos/${REPO}/issues/${ISSUE_NUMBER}/labels -f labels[]='${label}'`)
      log(`label -> ${label}`)
    } catch (e) {
      log(`status/label kon niet gezet worden: ${e.message}`)
    }
  }
}

function addLabel(label) {
  try {
    gh(`api -X POST repos/${REPO}/issues/${ISSUE_NUMBER}/labels -f labels[]='${label}'`)
  } catch (e) {
    log(`label ${label} niet gezet: ${e.message}`)
  }
}

// ---- Regels ----
const RULES = [
  {
    id: 'hero-contrast',
    matches: (t) => /onleesbaar|contrast|kleur|leesbaar/.test(t) && /hero|titel|kop/i.test(t),
    fix: {
      file: 'assets/style.css',
      search: '.hero h1 { font-size:',
      replace: '.hero h1 { color: #fff; font-size:',
      guard: (c) => c.includes('.hero h1 {') && !c.includes('.hero h1 { color: #fff;'),
    },
  },
  {
    id: 'remove-home-nav',
    matches: (t) => /remove|verwijder|weg|delete/.test(t) && /home|start/.test(t) && /topbar|navigatie|menu|header/i.test(t + ' ' + BODY),
    fixFiles: ['index.html', 'wat-zijn-solidpods.html', 'bedrijven.html', 'personen.html', 'contact.html'],
    apply: (file) => {
      const c = readFileSync(file, 'utf8')
      const re = /[ \t]*<a href="index\.html" data-i18n="nav_home"[^>]*><\/a>\n?/
      if (!re.test(c)) return false
      writeFileSync(file, c.replace(re, ''))
      return true
    },
  },
  {
    id: 'add-feedback-tag',
    matches: (t) => /feedback/.test(t) && /tag|knop|link|feedback/i.test(t),
    fixFiles: ['index.html', 'wat-zijn-solidpods.html', 'bedrijven.html', 'personen.html', 'contact.html'],
    apply: (file) => {
      const c = readFileSync(file, 'utf8')
      if (c.includes('id="feedback-tag"')) return false
      const link = '        <a id="feedback-tag" href="mailto:info@solidpods.eu?subject=Feedback">Feedback</a>\n'
      if (!c.includes('<nav aria-label="Footer">')) return false
      writeFileSync(file, c.replace('<nav aria-label="Footer">', '<nav aria-label="Footer">\n' + link))
      return true
    },
  },
]

function applyRules() {
  for (const rule of RULES) {
    if (!rule.matches(TEXT)) continue
    if (rule.fix) {
      const { file, search, replace, guard } = rule.fix
      if (!existsSync(file)) continue
      const c = readFileSync(file, 'utf8')
      if (guard && !guard(c)) continue
      if (!c.includes(search)) continue
      writeFileSync(file, c.replace(search, replace))
      return { rule: rule.id, files: [file] }
    }
    if (rule.fixFiles) {
      const changed = rule.fixFiles.filter((f) => existsSync(f) && rule.apply(f))
      if (changed.length) return { rule: rule.id, files: changed }
    }
  }
  return null
}

function prepareBranch() {
  const branch = `agent/fix-issue-${ISSUE_NUMBER}-f46487`
  execSync('git config user.email "github-actions[bot]@users.noreply.github.com"')
  execSync('git config user.name "github-actions[bot]"')
  execSync('git fetch origin')
  const remoteExists = execSync(`git ls-remote --heads origin ${branch}`, { encoding: 'utf8' }).trim()
  if (remoteExists) {
    // Branch bestaat al (eerdere run): reset naar main zodat we opnieuw beginnen
    execSync(`git checkout ${branch}`)
    execSync('git reset --hard origin/main')
    log(`bestaande branch ${branch} gereset naar origin/main`)
  } else {
    execSync(`git checkout -b ${branch}`)
  }
  return branch
}

async function main() {
  log(`issue #${ISSUE_NUMBER}: "${issue.title}"`)
  setStatus('In progress')

  const branch = prepareBranch()
  const applied = applyRules()
  if (!applied) {
    addLabel('needs-triage')
    comment(
      `🤖 Issue-agent: geen automatische fix-regel gevonden voor #${ISSUE_NUMBER} ` +
        `("${issue.title}"). Het issue is gelabeld als \`needs-triage\` voor handmatige afhandeling.`,
    )
    log('geen fix; getriaged')
    return
  }

  // Demo-video opnemen van de site mét de fix (werkt via file:// op de werkende tree)
  let videoFile = null
  try {
    execSync('node scripts/demo-video.mjs', {
      env: { ...process.env, VIDEO_OUT: `demo-issue-${ISSUE_NUMBER}.webm`, PR_NUMBER: ISSUE_NUMBER },
    })
    videoFile = `demo-issue-${ISSUE_NUMBER}.webm`
    log('demo-video opgenomen:', videoFile)
  } catch (e) {
    log(`demo-video mislukt (gaat verder zonder): ${e.message}`)
  }

  execSync(`git add ${applied.files.join(' ')}${videoFile ? ' ' + videoFile : ''}`)
  execSync(`git commit -m "Fix #${ISSUE_NUMBER}: ${applied.rule} (automatisch)${videoFile ? ' + demo-video' : ''}"`)
  execSync(`git push --force-with-lease -u origin ${branch}`)

  writeFileSync(
    '/tmp/pr-body.md',
    `## Summary\n- Automatische fix door issue-agent voor issue #${ISSUE_NUMBER}\n- Regel: \`${applied.rule}\`\n- Bestanden: ${applied.files.map((f) => `\`${f}\``).join(', ')}${videoFile ? `\n- Demo-video van de oplossing: \`${videoFile}\`` : ''}\n\nCloses #${ISSUE_NUMBER}\n`,
  )
  writeFileSync('/tmp/pr-title.txt', `Fix #${ISSUE_NUMBER}: ${applied.rule} (automatisch)`)
  const pr = gh(
    `pr create --repo ${REPO} --draft --head ${branch} --base main ` +
      `--title "$(cat /tmp/pr-title.txt)" --body-file /tmp/pr-body.md`,
  )
  log('PR aangemaakt:', pr)
  setStatus('In review')
  comment(`🤖 Issue-agent: automatische fix voor #${ISSUE_NUMBER} staat in ${branch} — PR: ${pr}`)
}

main().catch((e) => {
  console.error('[issue-agent] fout:', e.message)
  try {
    comment(`🤖 Issue-agent kon het issue niet automatisch oplossen: ${e.message}`)
  } catch {}
  process.exit(1)
})
