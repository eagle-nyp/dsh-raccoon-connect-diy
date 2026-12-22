import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isRateLimitError } from './upstream.js'

const beijingDay = ms => new Date(ms + 8 * 3600_000).toISOString().slice(0, 10)
const complete = ['credited', 'already', 'accepted']

export function dailyReward({ store, client, stateDir, invalidate, now = Date.now }) {
  const file = join(stateDir, 'daily.json')
  let state = { enabled: true }
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof saved.enabled === 'boolean') state = saved
  } catch (error) {
    if (error.code !== 'ENOENT') state = { enabled: false }
  }
  let active, retryAt = 0, stopped = false
  const today = () => beijingDay(now())
  const current = () => state.day === today() ? state : { enabled: state.enabled }
  function save(next) {
    mkdirSync(stateDir, { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n')
    renameSync(tmp, file)
    state = next
  }
  function cancel() {
    active?.controller.abort()
    active = undefined
    retryAt = 0
  }
  async function check(signal) {
    const day = today()
    let attempted = current().attempted === true
    const finish = (status, amount) => {
      if (signal.aborted || day !== today()) return
      const points = Number(amount) > 0 ? Number(amount) : undefined
      save({ enabled: state.enabled, day, status, points, attempted })
      retryAt = now() + (status === 'uncertain' ? 30 : 10) * 60_000
      if (complete.includes(status)) invalidate()
    }
    let result
    try {
      const credential = await store.fresh()
      if (!credential) return finish('waiting')
      const timeout = () => AbortSignal.any([signal, AbortSignal.timeout(15_000)])
      const ledger = async () => {
        const data = await client.biz('GET', '/api/web/points/v2/bills?paging.limit=50&type=all', { credential, signal: timeout() })
        if (!Array.isArray(data.items)) throw new Error('Invalid ledger')
        return data.items.find(item => {
          if (item?.biz_type !== 'daily_grant') return false
          const at = Date.parse(item.grant_at || item.created_at)
          return Number.isFinite(at) && beijingDay(at) === day
        })
      }
      const prior = await ledger()
      if (prior) return finish('already', prior.points)
      const { daily_point_claim: claim } = await client.biz('GET', '/api/web/office/v3/setting_info', {
        credential, headers: { 'X-Client-Platform': 'web' }, signal: timeout(),
      })
      if (String(claim?.status).trim().toLowerCase() === 'claimed') return finish('already', claim.points)
      if (claim?.enabled === false) return finish('disabled')
      if (attempted) return finish('uncertain')
      const latest = await store.read()
      if (signal.aborted || day !== today() || latest?.accessToken !== credential.accessToken) return
      // Commit the guard before the POST: a crash or timeout must not replay it.
      attempted = true
      save({ enabled: state.enabled, day, status: 'uncertain', attempted })
      result = await client.grantLoginReward(credential, timeout())
      const after = await ledger()
      if (after) return finish('credited', after.points)
      return result.granted ? finish('accepted', result.points) : finish('uncertain')
    } catch (error) {
      if (signal.aborted) return
      if (result?.granted) return finish('accepted', result.points)
      if (isRateLimitError(error) || error.httpStatus === 429) return finish('restricted')
      if (error.kind === 'auth') return finish('expired')
      return finish(attempted ? 'uncertain' : 'retry')
    }
  }
  function run(manual = false) {
    if (active) return active.promise
    const { enabled, status } = current()
    if (stopped || complete.includes(status) || ['disabled', 'restricted'].includes(status)) return
    if (!manual && (!enabled || status === 'waiting' || (state.day === today() && now() < retryAt))) return
    const controller = new AbortController()
    const promise = check(controller.signal).finally(() => {
      if (active?.controller === controller) active = undefined
    })
    active = { controller, promise }
    return promise
  }
  function tick() {
    run()?.catch(() => { retryAt = now() + 600_000 })
  }
  return {
    start() {
      tick()
      const timer = setInterval(tick, 60_000)
      timer.unref?.()
      return () => { stopped = true; clearInterval(timer); cancel() }
    },
    snapshot: () => ({ ...current(), checking: Boolean(active) }),
    async claim() { await run(true); return current() },
    enable(enabled) {
      save({ ...current(), enabled })
      if (enabled) { retryAt = 0; tick() } else cancel()
    },
    reset(signedIn) {
      cancel()
      // A local status-write failure must not block the connector's login/logout.
      state = { enabled: state.enabled }
      try { save(state) } catch { state.enabled = false }
      if (signedIn) tick()
    },
  }
}
