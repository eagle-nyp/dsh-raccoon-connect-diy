import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { setImmediate } from 'node:timers/promises'
import { RaccoonClient } from '../lib/upstream.js'
import { dailyReward } from '../lib/daily.js'

const past = { biz_type: 'daily_grant', created_at: '2026-12-21T15:59:59Z', points: 50 }
const paid = { items: [{ ...past, grant_at: '2026-12-21T16:00:00Z', points: 300 }] }
const empty = { items: [past] }
const ready = { daily_point_claim: { enabled: true, status: 'unclaimed' } }
function make(t, ...responses) {
  const root = tmpdir()
  const stateDir = mkdtempSync(join(root, 'rc-daily-'))
  const calls = []
  const client = new RaccoonClient({ fetchImpl: async (url, options) => {
    calls.push([url, options.method])
    const data = responses.shift()
    if (data instanceof Error) throw data
    return Response.json(typeof data === 'number' ? { code: data } : { code: 0, data })
  } })
  const fresh = async () => ({ accessToken: 'fake-only' })
  const ctx = { client, stateDir, invalidate() {}, store: { fresh, read: fresh }, now: () => Date.parse('2026-12-22T15:59:30Z') }
  const stops = []
  t.after(() => {
    stops.forEach(stop => stop())
    assert.equal(dirname(stateDir), root)
    assert.ok(stateDir.startsWith(join(root, 'rc-daily-')))
    rmSync(stateDir, { recursive: true })
  })
  return { ctx, calls, posts: () => calls.filter(([, m]) => m === 'POST').length,
    launch() { const d = dailyReward(ctx); stops.push(d.start()); return d },
    stop() { stops.pop()() } }
}

test('auto and manual coalesce, credit is from the ledger, no replay even on reload', async t => {
  const f = make(t, empty, ready, { granted: true }, paid)
  const d = f.launch()
  const [a, b] = await Promise.all([d.claim(), d.claim()])
  assert.equal(a.status, 'credited'); assert.equal(b.points, 300)
  assert.equal(f.posts(), 1); assert.equal(f.calls.length, 4)
  assert.ok(f.calls.every(([url]) => url.startsWith('https://xiaohuanxiong.com/api/web/')))
  assert.match(f.calls[2][0], /login\/points\/grant$/)
  f.stop(); await f.launch().claim(); assert.equal(f.calls.length, 4)
  assert.ok(!readFileSync(join(f.ctx.stateDir, 'daily.json'), 'utf8').includes('fake-only'))
})

for (const [label, expected, data] of [
  ['Beijing midnight', 'already', [paid]], ['settings', 'already', [empty, { daily_point_claim: { status: 'claimed' } }]],
  ['disabled', 'disabled', [empty, { daily_point_claim: { enabled: false } }]],
  ['bad ledger', 'retry', [{}]], ['offline', 'retry', [new Error()]],
  ['expired', 'expired', [200003]], ['restricted', 'restricted', [200109]],
]) test(label + ': no claim', async t => {
  const f = make(t, ...data)
  assert.equal((await f.launch().claim()).status, expected)
  assert.equal(f.posts(), 0)
})

test('disable survives restart; re-enable checks immediately; next Beijing day runs again', async t => {
  const f = make(t, paid, empty, ready, { granted: true }, empty)
  const first = dailyReward(f.ctx)
  first.enable(false)
  const d = f.launch(); await setImmediate(); assert.equal(f.calls.length, 0)
  d.enable(true); await setImmediate(); assert.equal(d.snapshot().status, 'already')
  f.stop(); f.ctx.now = () => Date.parse('2026-12-22T16:00:01Z')
  const fresh = f.launch(); await setImmediate()
  assert.equal(fresh.snapshot().status, 'accepted'); assert.equal(fresh.snapshot().points, undefined)
  assert.equal(f.posts(), 1)
})

test('timeout after POST: restart verifies without replay', async t => {
  const f = make(t, empty, ready, new Error(), empty, ready, empty, ready)
  const d = f.launch(); await setImmediate(); assert.equal(d.snapshot().status, 'uncertain')
  f.stop(); const next = f.launch(); await setImmediate(); assert.equal(f.posts(), 1); assert.equal(f.calls.length, 5)
  assert.equal((await next.claim()).status, 'uncertain'); assert.equal(f.posts(), 1)
})

test('running host crosses midnight without restart and stops after disposal', async t => {
  const f = make(t, paid, empty, ready, { granted: true }, empty)
  t.mock.timers.enable({ apis: ['setInterval'] })
  let time = f.ctx.now()
  f.ctx.now = () => time
  const d = f.launch(); await setImmediate()
  assert.equal(d.snapshot().status, 'already')
  time += 60_000
  t.mock.timers.tick(60_000); await setImmediate(); assert.equal(f.posts(), 1)
  f.stop(); time += 86_400_000
  t.mock.timers.tick(60_000); await setImmediate(); assert.equal(f.calls.length, 5)
})

test('logout or disable during preflight cancels submission', async t => {
  const f = make(t, empty, ready)
  const d = f.launch(); d.enable(false); await setImmediate(); assert.equal(f.posts(), 0)
  d.reset(false); assert.equal(d.snapshot().status, undefined)
})

test('sign-in runs once, never claims for a replaced login', async t => {
  const f = make(t, empty, ready, paid)
  const original = f.ctx.store.fresh
  f.ctx.store.fresh = async () => undefined
  const d = f.launch(); await setImmediate(); assert.equal(f.calls.length, 0)
  f.ctx.store.fresh = original; f.ctx.store.read = async () => undefined
  d.reset(true); await setImmediate(); assert.equal(f.posts(), 0)
  d.reset(true); await setImmediate(); assert.equal(d.snapshot().status, 'already')
})
