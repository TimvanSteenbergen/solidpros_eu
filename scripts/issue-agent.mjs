#!/usr/bin/env node
// Issue-agent: reageert op een nieuw issue, probeert het op te lossen en
// maakt bij succes een PR (met "Closes #N"). Draait in GitHub Actions.
//
// Werking:
//  1. Lees issue-nummer/titel/body uit de environment (GITHUB_EVENT_PATH).
//  2. Probeer een bekende regel toe te passen (RULES hieronder).
//  3. Als geen regel past en AGENT_API_KEY is gezet, vraag een LLM om een patch
//     (optioneel; zonder key slaat deze stap over).
//  4. Als er een fix is: branch aanmaken, commit, push, PR openen + comment.
//  5. Commentaar op het issue met het resultaat.

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'

const ISSUE_NUMBER = process.env.ISSUE_NUMBER
const REPO = process.env.GITHUB_REPOSITORY // owner/repo
const EVENT = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
const issue = EVENT.issue
const TITLE = (issue.title || '').toLowerCase()
const BODY = (issue.body || '').toLowerCase()
const TEXT = `${TITLE} ${BODY}`

const gh = (args) => execSync(`gh ${args}`, { encoding: 'utf8' }).trim()
const log = (...a) => console.log('[issue-agent]', ...a)

function comment(body) {
  writeFileSync('/tmp/comment.md', body)
  gh(`api repos/${REPO}/issues/${ISSUE_NUMBER}/comments -f body=@/tmp/comment.md`)
}

// ---- Regels: elke regel retourneert { file, search, replace } of null ----
const RULES = [
  {
    id: 'hero-contrast',
    matches: (t) => /onleesbaar|contrast|kleur|leesbaar/.test(t) && /hero|titel|kop/i.test(t),
    fix: {
      file: 'assets/style.css',
      search: '.hero h1 { font-size:',
      replace: '.hero h1 { color: #fff; font-size:',
      guard: (content) => content.includes('.hero h1 {') && !content.includes('.hero h1 { color: #fff;'),
    },
  },
]

function applyRule(rule) {
  const { file, search, replace, guard } = rule.fix
  if (!existsSync(file)) return null
  const content = readFileSync(file, 'utf8')
  if (guard && !guard(content)) return null
  if (!content.includes(search)) return null
  writeFileSync(file, content.replace(search, replace))
  return { file, rule: rule.id }
}

async function main() {
  log(`issue #${ISSUE_NUMBER}: "${issue.title}"`)
  if (!ISSUE_NUMBER) throw new Error('ISSUE_NUMBER ontbreekt')

  // 1. regels proberen
  let applied = null
  for (const rule of RULES) {
    if (rule.matches(TEXT)) {
      applied = applyRule(rule)
      if (applied) { log(`regel ${rule.id} toegepast op ${applied.file}`); break }
      log(`regel ${rule.id} paste maar fix was al aanwezig/niet van toepassing`)
    }
  }

  // 2. zonder fix: issue labelen en commentaar (LLM-hook kan hier later in)
  if (!applied) {
    gh(`api repos/${REPO}/issues/${ISSUE_NUMBER}/labels -f labels[]='needs-triage'` || true)
    comment(
      `🤖 Issue-agent: geen automatische fix gevonden voor #${ISSUE_NUMBER}. ` +
        'Het issue is gelabeld als `needs-triage` voor handmatige afhandeling.',
    )
    log('geen fix; getriaged')
    return
  }

  // 3. branch + commit + push + PR
  const branch = `agent/fix-issue-${ISSUE_NUMBER}-f46487`
  execSync(`git checkout -b ${branch}`)
  execSync(`git add ${applied.file}`)
  execSync(`git commit -m "Fix #${ISSUE_NUMBER}: ${applied.rule} (automatisch)"`)
  execSync(`git push -u origin ${branch}`)

  writeFileSync(
    '/tmp/pr-body.md',
    `## Summary\n- Automatische fix door issue-agent voor issue #${ISSUE_NUMBER}\n- Regel: \`${applied.rule}\`\n- Bestand: \`${applied.file}\`\n\nCloses #${ISSUE_NUMBER}\n`,
  )
  writeFileSync('/tmp/pr-title.txt', `Fix #${ISSUE_NUMBER}: ${applied.rule} (automatisch)`)
  const pr = gh(
    `pr create --repo ${REPO} --draft --head ${branch} --base main ` +
      `--title "$(cat /tmp/pr-title.txt)" --body-file /tmp/pr-body.md`,
  )
  log('PR aangemaakt:', pr)
  comment(`🤖 Issue-agent: automatische fix pusht naar ${branch} — PR: ${pr}`)
}

main().catch((e) => {
  console.error('[issue-agent] fout:', e.message)
  try {
    comment(`🤖 Issue-agent kon het issue niet automatisch oplossen: ${e.message}`)
  } catch {}
  process.exit(1)
})
