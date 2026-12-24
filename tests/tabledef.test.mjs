// Run: node --test tests/tabledef.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { carryOver, changeCount, changedMeanwhile, draftOf, newDef, oldDef, joinKeys, splitKeys } from '../src/utils/tabledef.ts'

test('P1-09: expression index entries and untouched rows do not block a structure edit', () => {
  const cols = [{ Name: 'email', Type: 'text', Nullable: false, Default: '', HasDef: false, PK: false, Extra: '' }]
  const base = draftOf('users', cols, [{ Name: 'users_email_lower', Columns: ['lower(email)'], Unique: true }], [])
  const d = structuredClone(base)
  assert.equal(newDef('public', d, base).Indexes[0].Columns[0], 'lower(email)')
  assert.equal(newDef('public', d).Indexes[0].Columns[0], 'lower(email)') // an expression, even without the base
  d.idx.push({ orig: '', name: 'bad', cols: 'nope', unique: false, algorithm: '', condition: '' })
  assert.throws(() => newDef('public', d, base), /names a column that is not in the table/)
})

const col = (Name, Type = 'int') => ({ Name, Type, Nullable: true, Default: '', HasDef: false, PK: false, Extra: '' })

test('an untouched draft says what the server said: names with commas, quotes and blanks, expressions, another schema', () => {
  const cols = [col('Weird, col'), col('a"b'), col(' edge '), col('city'), col('ID'), col('id')]
  const idx = [{ Name: 'i', Columns: ['Weird, col', 'city DESC NULLS LAST', "coalesce(city, 'x, y'::text)", 'a"b', ' edge '], Options: 'INCLUDE (id)' }]
  const fks = [{ Name: 'f', Columns: ['Weird, col', 'city'], RefSchema: 'other.one', RefTable: 'a.b', RefColumns: ['x,y', 'z'], OnUpdate: 'CASCADE', OnDelete: '', Options: 'DEFERRABLE' }, { Name: 'g', Columns: ['id'], RefSchema: 'public', RefTable: 'p', RefColumns: ['id'] }]
  const base = draftOf('t', cols, idx, fks, 'public'), n = newDef('public', structuredClone(base), base)
  assert.deepEqual(n.Columns.map((c) => c.Name), cols.map((c) => c.Name))
  assert.deepEqual(n.Indexes[0].Columns, idx[0].Columns)
  assert.equal(n.Indexes[0].Options, 'INCLUDE (id)')
  assert.deepEqual([n.ForeignKeys[0].Columns, n.ForeignKeys[0].RefSchema, n.ForeignKeys[0].RefTable, n.ForeignKeys[0].RefColumns, n.ForeignKeys[0].Options], [fks[0].Columns, 'other.one', 'a.b', fks[0].RefColumns, 'DEFERRABLE'])
  assert.equal(base.fks[1].refTable, 'p')
  assert.equal(n.ForeignKeys[1].RefSchema, 'public')
  assert.deepEqual(oldDef('public', base).Indexes, n.Indexes)
})

test('a table picked instead of one in another schema is looked for here; a renamed key column needs no second edit', () => {
  const base = draftOf('t', [col('a')], [], [{ Name: 'f', Columns: ['a'], RefSchema: 'other', RefTable: 'dep', RefColumns: ['id'] }], 'public'), d = structuredClone(base)
  assert.equal(d.fks[0].refTable, 'other.dep')
  d.fks[0].refTable = 'parent'; d.cols[0].name = 'b'
  const f = newDef('public', d, base).ForeignKeys[0]
  assert.deepEqual([f.RefSchema, f.RefTable, f.Columns], ['public', 'parent', ['a']]) // the planner follows the rename
})

test('a column list takes names in backticks, as MySQL writes them', () => {
  const isCol = (n) => ['a, b', 'x`y'].includes(n)
  assert.deepEqual(splitKeys('`a, b` DESC, `x``y`, `no column`', isCol), ['a, b DESC', 'x`y', '`no column`'])
  assert.deepEqual(splitKeys(joinKeys(['x`y', 'a, b'], isCol), isCol), ['x`y', 'a, b'])
})

test('Discard counts structure changes, a moved column among them', () => {
  const col = (Name) => ({ Name, Type: 'text', Nullable: true, Default: '', HasDef: false, PK: false, Extra: '' })
  const base = draftOf('t', [col('a'), col('b'), col('c')], [], [])
  const d = structuredClone(base)
  assert.equal(changeCount(d, base), 0)
  d.cols[0].type = 'int'
  assert.equal(changeCount(d, base), 1)
  assert.equal(changeCount({ ...base, cols: [base.cols[1], base.cols[0], base.cols[2]] }, base), 2)
  assert.equal(changeCount({ ...base, name: 'u', cols: [...base.cols, { ...base.cols[0], orig: '', name: 'd' }] }, base), 2)
})

test('a loaded column without a type (SQLite) does not block a change of another one', () => {
  const base = draftOf('t', [{ Name: 'a', Type: '', Nullable: true, Default: '', HasDef: false, PK: false, Extra: '' }, { Name: 'b', Type: 'TEXT', Nullable: true, Default: '', HasDef: false, PK: false, Extra: '' }], [], [])
  const d = structuredClone(base)
  d.cols[1].name = 'c'
  assert.deepEqual(newDef('', d, base).Columns.map((c) => [c.Name, c.Type]), [['a', ''], ['c', 'TEXT']])
  d.cols[1].type = ''
  assert.throws(() => newDef('', d, base), /name and a data type/)
})

test('a deleted column takes its foreign keys with it, not one whose columns were typed', () => {
  const key = (Name, ...Columns) => ({ Name, Columns, RefSchema: 'public', RefTable: 'p', RefColumns: Columns.map(() => 'id'), OnDelete: 'CASCADE' })
  const base = draftOf('c', [col('id'), col('pid'), col('a')], [], [key('c_pid', 'pid'), key('c_both', 'a', 'pid'), key('c_a', 'a')], 'public'), d = structuredClone(base)
  d.cols[1].gone = true
  d.fks[0].onDelete = 'SET NULL' // changed first, then the column was deleted
  assert.deepEqual(newDef('public', d, base).ForeignKeys.map((f) => f.Name), ['c_a'])
  d.cols.push({ orig: '', name: 'pid', type: 'text', nullable: true, def: '', pk: false, extra: '' }) // another column of that name is not the one the key was on
  assert.deepEqual(newDef('public', d, base).ForeignKeys.map((f) => f.Name), ['c_a'])
  d.cols.pop()
  d.fks[2].cols = 'pid'
  assert.throws(() => newDef('public', d, base), /Foreign key c_a names a column that is not in the table/)
  d.fks[2] = { ...base.fks[2], orig: '', name: 'new', cols: 'pid' }
  assert.throws(() => newDef('public', d, base), /Foreign key new names a column/)
  const plain = draftOf('c', [col('id'), col('pid')], [], [key('', 'pid')], ''), e = structuredClone(plain) // SQLite: a loaded key without a name
  e.cols[1].gone = true
  assert.deepEqual(newDef('', e, plain).ForeignKeys, [])
})

test('a draft is carried over to the table as it is now: what fits stays, what has no place is named', () => {
  const col = (Name, o = {}) => ({ Name, Type: 'text', Nullable: true, Default: '', HasDef: false, PK: false, Extra: '', ...o })
  const was = draftOf('t', [col('id', { PK: true }), col('a'), col('b'), col('c')], [{ Name: 'ia', Columns: ['a'] }], [{ Name: '', Columns: ['a'], RefTable: 'x', RefColumns: ['id'] }])
  const now = draftOf('t', [col('id', { PK: true }), col('a', { Type: 'varchar' }), col('zz'), col('c', { Nullable: false })], [{ Name: 'ia', Columns: ['a'] }, { Name: 'iz', Columns: ['zz'] }], [{ Name: '', Columns: ['a'], RefTable: 'x', RefColumns: ['id'] }])
  assert.deepEqual(changedMeanwhile(was, now), ['column a is another one', 'column zz is new', 'column c is another one', 'column b is gone', 'index iz is new'])
  assert.deepEqual(changedMeanwhile(was, { ...was, cols: [...was.cols].reverse() }), ['its columns have another order'])
  assert.deepEqual(changedMeanwhile(was, { ...was, name: 't2' }), ['it is called t2 now'])

  const mine = structuredClone(was)
  mine.cols[1].name = 'a2'; mine.cols[2].type = 'int'; mine.cols[3].type = 'json'
  mine.cols.splice(2, 0, { orig: '', name: 'new', type: 'text', nullable: true, def: '', pk: false, extra: '' })
  mine.fks.push({ ...mine.fks[0], refTable: 'y' })
  const r = carryOver(mine, was, now)
  assert.deepEqual(r.d.cols.map((c) => [c.orig, c.name, c.type, c.nullable]), [['id', 'id', 'text', true], ['a', 'a2', 'varchar', true], ['', 'new', 'text', true], ['zz', 'zz', 'text', true], ['c', 'c', 'json', false]])
  assert.deepEqual(r.left, ['column b']); assert.deepEqual(r.both, [])
  assert.deepEqual(r.d.idx.map((x) => x.name), ['ia', 'iz'])
  assert.deepEqual(r.d.fks.map((x) => x.refTable), ['x', 'y'])
  assert.equal(changeCount(r.d, now) > 0, true)

  // both changed the same thing; a column that is to go and is gone is no loss; an unnamed key taken out stays out; moved rows stay moved
  const two = structuredClone(was)
  two.cols[1].type = 'int'; two.cols[2].gone = true; two.fks = []
  const q = carryOver(two, was, now)
  assert.equal(q.d.cols[1].type, 'int'); assert.deepEqual(q.both, ['column a']); assert.deepEqual(q.left, []); assert.deepEqual(q.d.fks, [])
  const three = structuredClone(was)
  three.cols.push(three.cols.shift()) // id last
  assert.deepEqual(carryOver(three, was, now).d.cols.map((c) => c.name), ['a', 'zz', 'c', 'id'])
  // no change of its own: the table as it is now
  assert.deepEqual(carryOver(was, was, now).d, now)
})

test('an index or a foreign key on a column that is gone is not carried over, and is named', () => {
  const was = draftOf('t', [col('id'), col('a'), col('b')], [{ Name: 'i', Columns: ['a'] }], []), now = draftOf('t', [col('id'), col('a')], [{ Name: 'i', Columns: ['a'] }], [])
  const d = structuredClone(was)
  d.idx[0].cols = 'a, b'
  d.idx.push({ orig: '', name: 'x', cols: 'b DESC', unique: false, algorithm: '', condition: '' }, { orig: '', name: 'y', cols: 'a', unique: false, algorithm: '', condition: '' })
  d.fks.push({ orig: '', name: '', cols: 'b', refSchema: '', refTable: 'p', refCols: 'id', onUpdate: 'NO ACTION', onDelete: 'NO ACTION' })
  const r = carryOver(d, was, now)
  assert.deepEqual(r.left, ['index i', 'index x', 'foreign key on b']); assert.deepEqual(r.both, [])
  assert.deepEqual(r.d.idx.map((x) => [x.name, x.cols]), [['i', 'a'], ['y', 'a']]); assert.deepEqual(r.d.fks, [])
  assert.doesNotThrow(() => newDef('', r.d, now))
})
