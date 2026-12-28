#!/usr/bin/env node
// Auto-merge: merget een pull-request naar main zodra ALLE reviews op de
// PR de status APPROVED hebben (en er minstens één review is). Draait in de
// auto-merge workflow bij elke pull_request_review, en handmatig via
// workflow_dispatch.
//
// Env:
//   GH_TOKEN            (verplicht) token met contents:write + pull-requests:write
//   GITHUB_REPOSITORY   (verplicht) bv. TimvanSteenbergen/solidpros_eu
//   PR_NUMBER           (verplicht) te controleren PR
//   DRY_RUN=1           (optioneel) alleen beslissen/tonen, niet mergen

import { pathToFileURL } from 'node:url'

const API = 'https://api.github.com'

async function api(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      authorization: `Bearer ${process.env.GH_TOKEN}`,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      ...options.headers,
    },
  })
  if (!res.ok) {
    const body = await res.text()
    throw new Error(`GitHub API ${options.method || 'GET'} ${path}: ${res.status} ${body.slice(0, 300)}`)
  }
  return res.status === 204 ? null : res.json()
}

// Beslis of een PR gemerged mag worden. Geëxporteerd voor tests.
// Letterlijk volgens wens: iedere review moet APPROVED zijn; een
// COMMENTED/CHANGES_REQUESTED/DISMISSED review blokkeert dus.
export function decide(pr, reviews) {
  if (pr.state !== 'open') return { merge: false, reason: `PR-status is ${pr.state}` }
  if (pr.draft) return { merge: false, reason: 'PR is een draft' }
  if (reviews.length === 0) return { merge: false, reason: 'nog geen reviews' }
  const notApproved = reviews.filter((r) => r.state !== 'APPROVED')
  if (notApproved.length > 0) {
    return {
      merge: false,
      reason: `${notApproved.length} review(s) niet APPROVED: ${notApproved.map((r) => `${r.user?.login}:${r.state}`).join(', ')}`,
    }
  }
  return { merge: true, reason: `alle ${reviews.length} review(s) APPROVED` }
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY
  const prNumber = String(process.env.PR_NUMBER || '')
  const dryRun = process.env.DRY_RUN === '1' || process.env.DRY_RUN === 'true'
  if (!process.env.GH_TOKEN || !repo || !prNumber) {
    throw new Error('GH_TOKEN, GITHUB_REPOSITORY en PR_NUMBER zijn verplicht')
  }

  const pr = await api(`/repos/${repo}/pulls/${prNumber}`)
  const reviews = await api(`/repos/${repo}/pulls/${prNumber}/reviews?per_page=100`)
  const latestPerUser = new Map()
  for (const r of reviews) latestPerUser.set(r.user.login, r) // laatste review per reviewer telt
  const decision = decide(pr, [...latestPerUser.values()])

  console.log(`[auto-merge] PR #${prNumber} "${pr.title}"`)
  console.log(`[auto-merge] reviews: ${[...latestPerUser.values()].map((r) => `${r.user.login}=${r.state}`).join(', ') || '(geen)'}`)
  console.log(`[auto-merge] beslissing: ${decision.merge ? 'MERGE' : 'SKIP'} (${decision.reason})`)

  if (!decision.merge) return

  if (dryRun) {
    console.log('[auto-merge] DRY_RUN: niet daadwerkelijk gemerged')
    return
  }

  await api(`/repos/${repo}/pulls/${prNumber}/merge`, {
    method: 'PUT',
    body: JSON.stringify({ merge_method: 'merge' }),
  })
  console.log(`[auto-merge] PR #${prNumber} gemerged naar main (merge commit)`)
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly || process.env.GITHUB_ACTIONS) {
  main().catch((e) => {
    console.error('[auto-merge] fout:', e.message)
    process.exit(1)
  })
}
