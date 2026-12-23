// Run: node --test tests/menus.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { filterMenu, kindCaps, noSchemas, whyNot } from '../src/utils/menus.ts'
import { keyOf } from '../src/utils/links.ts'
import { menuItems } from '../src/utils/contextmenu.ts'

const list = [
  { label: 'Open', action: 'o' },
  { label: 'Structure', action: 's', when: 'tableish' },
  { label: 'Triggers', action: 't', when: 'table;cap:Triggers' },
  { label: 'Edit definition', action: 'e', when: 'definition' },
  { label: 'Remove', action: 'r', when: 'group' },
  { label: 'Reveal', action: 'v', ui: 'tui', why: 'the browser downloads' },
]

test('filterMenu follows menus.Item.Holds', () => {
  const l = (env) => filterMenu(list, env).map((i) => i.action).join('')
  assert.equal(l({ kind: 'table', caps: { Triggers: true } }), 'ostv')
  assert.equal(l({ kind: 'table', caps: {} }), 'osv')
  assert.equal(l({ kind: 'view' }), 'osev')
  assert.equal(l({ kind: 'function', inGroup: true }), 'oerv')
})

test('tui-only entries are greyed with the reason', () => {
  assert.equal(whyNot(list[5]), 'the browser downloads')
  assert.equal(whyNot(list[0]), undefined)
})

test('what an engine cannot do is left out of the menus', () => {
  const l = [{ label: 'Import…', action: 'i', when: 'table;!cap:NoEdit' }, { label: 'Move up', action: 'm', when: 'cap:ReorderColumns' }, { label: 'Copy', action: 'c' }]
  const a = (x) => x.map((i) => i.action).join('')
  assert.equal(a(filterMenu(l, { kind: 'table', caps: { NoEdit: true } })), 'c')
  assert.equal(a(filterMenu(l, { kind: 'table', caps: {} })), 'ic')
  const grid = [{ label: 'Bulk update…', action: 'b', when: 'editable;!cap:NoEdit;!cap:NoBulkUpdate' }, { label: 'Copy', action: 'c' }]
  assert.equal(a(menuItems(grid, { editable: true, caps: { NoBulkUpdate: true } })), 'c')
  assert.equal(a(menuItems(grid, { editable: true, caps: {} })), 'bc')
})

test('what cannot be done to a kind of object is left out of its menu', () => {
  const l = [{ label: 'Export…', action: 'x', when: '!cap:NoRows' }, { label: 'Delete…', action: 'd', when: '!cap:NoDrop;!cap:NoDropKind' }, { label: 'Copy', action: 'c' }]
  const of = (kind, caps) => filterMenu(l, { kind, caps: kindCaps(caps, kind) }).map((i) => i.action).join('')
  const oracle = { NoDropKinds: ['package', 'trigger', 'type'] }
  for (const k of oracle.NoDropKinds) assert.equal(of(k, oracle), 'c')
  assert.equal(of('table', oracle), 'xdc')
  assert.equal(of('type', { NoDropKinds: null }), 'dc') // PostgreSQL drops a type
})

test('a trigger with the name of a table has a key of its own', () => { // objKey in the terminal: both write the same state file
  assert.equal(keyOf({ Schema: 'S', Name: 'BOOKS', Kind: 'table' }), 'S.BOOKS')
  assert.equal(keyOf({ Schema: 'S', Name: 'BOOKS', Kind: 'trigger' }), 'S.BOOKS (trigger)')
  assert.equal(keyOf({ Schema: '', Name: 't', Kind: 'view' }), 't')
})

test('the New schema key says why it cannot, in the terms of the engine', () => {
  assert.equal(noSchemas({ Schemas: true, NoSchemaDDL: true }, 'oracle'), 'an Oracle schema is a user: use CREATE USER / DROP USER in the SQL editor')
  assert.equal(noSchemas({ Schemas: true }, 'mysql'), 'A schema is a database here: use New database')
  assert.equal(noSchemas({ Schemas: false }, 'sqlite'), 'sqlite has no schemas')
})
