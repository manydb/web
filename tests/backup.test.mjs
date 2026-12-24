// Run: node --test tests/backup.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BACKUP_TOOLS, extraArgs, extraExample, plainName, commonBackupOptions, restoreQuestion } from '../src/utils/backup.ts'

test('extraArgs keeps ticked flags first, splits text, groups quotes, drops repeats', () => {
  assert.deepEqual(extraArgs(['--clean'], '--no-comments "--x=a b" --clean'), ['--clean', '--no-comments', '--x=a b'])
  assert.deepEqual(extraArgs([], '  '), [])
  assert.ok(commonBackupOptions('postgres', false).some((o) => o.Flag === '--no-owner'))
  assert.deepEqual(commonBackupOptions('redis', true), [])
})

test('#196: the example is made of options the server accepts, without those that have a box', () => {
  const options = [{ Flag: '--no-data', Desc: '' }, { Flag: '-j 4', Desc: '' }]
  assert.equal(extraExample({ options, extra: ['--no-data', '-j N', '--jobs=N', '--no-tablespaces', '--skip-lock-tables', '--compact'] }), '--no-tablespaces --skip-lock-tables')
  assert.equal(extraExample({ options, extra: ['--no-data'] }), '')
  assert.equal(extraExample(undefined), '')
  assert.doesNotMatch(src('admin/BackupDialog.tsx'), /lock-wait-timeout/)
})

test('#196: a path the terminal remembered is no file name for the web', () => {
  assert.deepEqual(['shop.sql', '/tmp/dumps/shop.sql', 'dumps/shop.sql', '~/shop.sql', 'C:\\dumps\\shop.sql', '', undefined].map(plainName), [true, false, false, false, false, false, false])
})

test('manydb/engine#706: a restore is asked about by the database it writes into', () => {
  assert.deepEqual(restoreQuestion('pg', 'shop', 'fresh', false), { title: 'Restore into the new database fresh on pg?', note: '' })
  assert.deepEqual(restoreQuestion('pg', 'shop', '', false), { title: 'Restore into shop on pg?', note: 'This is the open database. What the backup replaces in it cannot be brought back.' })
  assert.deepEqual(restoreQuestion('crdb', 'shop', 'shop', true), { title: 'Restore into shop on crdb?', note: 'The current shop is kept under another name.' })
})

const src = (f) => readFileSync(new URL('../src/components/' + f, import.meta.url), 'utf8')

test('P2-26: backup options come from the server, the static copy is the fallback', () => {
  const s = src('admin/BackupDialog.tsx')
  assert.match(s, /backup\/options\?restore=\$\{restore \? 1 : 0\}/)
  assert.match(s, /extra: \[\] \}/)
})

test('#245: the tool paths are filed under the names the engine gives its drivers', () => {
  const names = src('shell/Logo.tsx')
  for (const d of Object.keys(BACKUP_TOOLS)) assert.match(names, new RegExp(`\\b${d}: '`), d)
  assert.deepEqual(BACKUP_TOOLS.mongodb, ['mongodump', 'mongorestore'])
})
