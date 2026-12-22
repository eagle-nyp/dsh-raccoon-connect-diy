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
  assert.ok(client.includes(`id: "${name}"`))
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

test('小浣熊配置 registers once without touching shared plugin settings', () => {
  let plugin, dispose
  vm.runInNewContext(client, {
    navigator: { language: 'zh-CN' },
    window: { __ModuleLoader__: { load(entry) { plugin = entry.factory(() => ({})) } } },
  })
  const other = { id: 'plugin-settings', label: () => '插件设置' }
  const sections = [other]
  plugin.apply({ slots: {
    inject(name, mount) {
      assert.equal(name, 'settings.section')
      dispose = mount()
    },
    entries: () => sections.map(options => ({ options })),
    register(options) {
      assert.equal(options.name, 'settings.section')
      sections.push(options)
      return () => sections.splice(sections.indexOf(options), 1)
    },
  } })
  assert.deepEqual(sections.map(s => s.label()), ['插件设置', '小浣熊配置'])
  assert.equal(sections[1].id, 'raccoon-settings')
  assert.equal(sections[1].children, undefined)
  dispose()
  assert.deepEqual(sections, [other])
})
