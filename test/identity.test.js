import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { RACCOON_DATA_DIR_NAME } from '../lib/paths.js'
import vm from 'node:vm'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const manifest = JSON.parse(read('package.json'))
const client = read('client.js')
const host = read('lib/index.js')

test('DIY entry, client factory, route and patch agree', () => {
  const name = 'dsh-raccoon-connect-diy'
  assert.equal(manifest.name, name)
  const patch = read(manifest.dsh.bundle.patch)
  assert.ok(patch.includes('name: ' + name) && patch.includes('id: llm-raccoon-diy'))
  assert.ok(host.includes("export const name = 'llm-raccoon-diy'"))
  assert.ok(client.includes(`id: "${name}"`) && client.includes(`SHARED_ITEM_ID = "${name}"`))
  for (const source of [host, client]) {
    assert.ok(source.includes('/plugins/' + name) && source.includes(`x-${name}-key`))
  }
  assert.ok(read('lib/paths.js').includes(`PLUGIN_PACKAGE_NAME = '${name}'`))
  for (const path of manifest.files) assert.ok(existsSync(new URL('../' + path, import.meta.url)), path)
  for (const lang of ['en', 'zh']) assert.match(JSON.parse(read(`locale/${lang}.json`)).meta.title, /DIY/)
})

test('single account, settings and model IDs remain compatible with original', () => {
  assert.equal(RACCOON_DATA_DIR_NAME, '.dsh-raccoon-connect')
  assert.ok(read('lib/store.js').includes("credentialKey('dsh-raccoon-connect', 'account')"))
  assert.ok(read('lib/adapter.js').includes("RACCOON_PROVIDER_ID = 'raccoon'"))
})

function mountClient() {
  let plugin
  vm.runInNewContext(client, {
    window: { __ModuleLoader__: { load(entry) { plugin = entry.factory(() => ({})) } } },
  })
  const registrations = new Map()
  const listeners = new Map()
  const injections = new Map()
  const entries = name => registrations.get(name) ?? []
  const slots = {
    entries,
    inject(name, register) {
      const notify = name === 'settings.section' ? listeners.get(name) : undefined
      const cleanup = register()
      injections.set(name, cleanup)
      return () => {
        cleanup?.()
        notify?.()
      }
    },
    subscribe(name, notify) {
      if (name === 'settings.section') listeners.set(name, notify)
      return () => { if (listeners.get(name) === notify) listeners.delete(name) }
    },
    register(options, component) {
      const entry = { options, component }
      registrations.set(options.name, [...entries(options.name), entry])
      if (options.name !== 'settings.section') listeners.get(options.name)?.()
      const dispose = () => {
        registrations.set(options.name, entries(options.name).filter(e => e !== entry))
        listeners.get(options.name)?.()
      }
      entry.dispose = dispose
      return dispose
    },
    unregister(name, id) {
      const entry = entries(name).find(entry => entry.options.id === id)
      if (!entry) throw new Error('No such slot entry: ' + id)
      entry.dispose()
    },
  }
  plugin.apply({ slots })
  return { entries, listeners, registrations, injections }
}

test('raccoon settings have their own label and preserve another connector’s shared label', () => {
  const { entries, listeners, registrations, injections } = mountClient()
  const sections = entries('settings.section').map(entry => entry.options)
  assert.equal(sections.length, 1)
  const own = sections[0]
  assert.equal(own.label(), '小浣熊配置')
  assert.equal(own.order, 900)
  assert.equal(entries('plugin-settings.item').length, 1)

  const other = { options: { id: 'plugin-settings', label: () => '插件设置' } }
  registrations.set('settings.section', [])
  listeners.get('settings.section')()
  const raccoon = entries('settings.section')[0]
  const restore = () => {
    registrations.set('settings.section', [raccoon])
    listeners.get('settings.section')?.()
  }
  registrations.set('settings.section', [other, raccoon])
  listeners.get('settings.section')()
  try {
    assert.deepEqual(entries('settings.section').map(entry => entry.options.label()), ['插件设置', '小浣熊设置'])
    assert.equal(other.options.label(), '插件设置')
    assert.equal(entries('plugin-settings.item').length, 1)
  } finally {
    restore()
    Array.from(injections.keys()).reverse().forEach(name => injections.get(name)())
  }
})
