import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// scripts/retry-stuck-build.sh, with a stand-in for `gh` that plays back one state per try.
type Try = { conclusion: string; jobs?: Record<string, string> }
const noMachine = 'The job was not acquired by Runner of type hosted even after multiple attempts'

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-retry-'))
  fs.writeFileSync(
    path.join(dir, 'gh'),
    `#!${process.execPath}
const fs = require('fs')
const dir = ${JSON.stringify(dir)}
const { tries, branch, newest } = JSON.parse(fs.readFileSync(dir + '/state.json'))
const reruns = fs.existsSync(dir + '/reruns') ? fs.readFileSync(dir + '/reruns', 'utf8').length : 0
const now = tries[Math.min(reruns, tries.length - 1)]
const call = process.argv.slice(2).join(' ')
const jobs = Object.entries(now.jobs || {})
if (call.includes('/rerun-failed-jobs')) fs.appendFileSync(dir + '/reruns', 'x')
else if (call.includes('/annotations')) console.log(jobs[Number(call.match(/check-runs\\/(\\d+)/)[1])][1])
else if (call.includes('/jobs?')) jobs.forEach((_, id) => console.log(id))
else if (call.includes('/workflows/')) console.log(newest)
else console.log({ '.status': 'completed', '.conclusion': now.conclusion, '.run_attempt': reruns + 1, '.head_branch': branch, '.workflow_id': 7 }[process.argv.at(-1)])
`,
    { mode: 0o755 },
  )
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

function retry(tries: Try[], { branch = 'v1.0.0', newest = '1' } = {}) {
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ tries, branch, newest }))
  const result = spawnSync('bash', ['scripts/retry-stuck-build.sh'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', RUN_ID: '1', RETRIES: '2', WAIT_SECONDS: '0', POLL_SECONDS: '0' },
  })
  const file = path.join(dir, 'reruns')
  return { status: result.status, output: result.stdout + result.stderr, reruns: fs.existsSync(file) ? fs.readFileSync(file, 'utf8').length : 0 }
}
const stuck: Try = { conclusion: 'failure', jobs: { macOS: noMachine } }

describe('retry-stuck-build', () => {
  it('re-runs a build GitHub had no machine for until it passes', () => {
    expect(retry([stuck, stuck, { conclusion: 'success' }])).toMatchObject({ status: 0, reruns: 2 })
  })

  it('gives up, and fails, after the last retry', () => {
    expect(retry([stuck])).toMatchObject({ status: 1, reruns: 2 })
  })

  it('leaves a build that really failed alone, even if another job had no machine', () => {
    const failed = { conclusion: 'failure', jobs: { macOS: noMachine, Windows: 'Process completed with exit code 1.' } }
    expect(retry([failed])).toMatchObject({ status: 0, reruns: 0 })
    expect(retry([{ conclusion: 'cancelled' }])).toMatchObject({ status: 0, reruns: 0 })
  })

  it("doesn't re-run an older build of main once a newer one exists", () => {
    expect(retry([stuck], { branch: 'main', newest: '2' })).toMatchObject({ status: 0, reruns: 0 })
    expect(retry([stuck, { conclusion: 'success' }], { branch: 'main' })).toMatchObject({ status: 0, reruns: 1 })
  })
})
