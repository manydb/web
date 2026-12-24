// Run: node --test tests/bidi.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { apart, hardToType, ownWay, sqlParts } from '../src/utils/bidi.ts'

const cut = (s, dialect) => {
  const l = sqlParts(s, dialect)
  assert.equal(l.map((p) => p.text).join(''), s) // nothing is lost: a copy is the statement
  return l.filter((p) => p.apart).map((p) => p.text)
}

test('#268: every right-to-left value and name of a statement is drawn apart', () => {
  assert.deepEqual(cut(`insert into p (first, last) values ('אמא', 'אבא');`), ['אמא', 'אבא'])
  assert.deepEqual(cut(`UPDATE "אנשים" SET "الاسم" = 'משה 12, 5!' WHERE "שם" = 'O''Brien דוד';`), ['אנשים', 'الاسم', 'משה 12, 5!', 'שם', `O''Brien דוד`])
  assert.deepEqual(cut('select שם, `الاسم` from t where גיל = 5 -- שלום, עולם\nand x = 1'), ['שם', 'الاسم', 'גיל', 'שלום, עולם'])
  assert.deepEqual(cut('/* הערה,\n שורה */ select 1'), ['הערה,\n שורה']) // the signs of the comment stay where they are
  assert.deepEqual(cut(`{"שם": "דוד", "n": 5}`, 'mongo'), ['שם', 'דוד'])
})
test('#268: a statement without right-to-left text stays one piece', () => {
  assert.deepEqual(sqlParts(`select 'a', "b" -- c`), [{ text: `select 'a', "b" -- c`, apart: false }])
})
test('#268: a backslash never puts two values into one piece', () => {
  assert.deepEqual(cut(`('א\\', 'ב')`, 'sqlite'), ['א\\', 'ב'])
  assert.deepEqual(cut(`('א\\'', 'ב')`, 'mysql'), [`א\\'`, 'ב'])
  assert.deepEqual(cut(`(E'א\\'', 'ב')`, 'postgres'), [`א\\'`, 'ב'])
  assert.deepEqual(cut(`('א\\', 'ב')`), ['א\\', 'ב'])
  assert.deepEqual(cut(`('ג\\'ורג', 'ב')`), [`ג\\'ורג`, 'ב'])
})
test('#268: a long text with an open quote is cut in a moment', () => {
  const t = performance.now()
  cut(`'` + `א\\'`.repeat(100_000)); cut(`"א ` + `''`.repeat(100_000), 'mysql')
  assert.ok(performance.now() - t < 2000)
})
test('#268: a value inside a plain string', () => {
  assert.equal(apart('דוד'), '\u2068דוד\u2069'); assert.equal(apart('Dave'), 'Dave')
})
test('#305: which values turn as a whole, and which a plain text box would show as another value', () => {
  assert.deepEqual(['عربي (1) x', 'x דוד', 'a b', '{"שם": 1}', '["א"]'].map(ownWay), [true, true, false, false, false])
  assert.deepEqual(['pay \u202e001\u202c to bob', '\u2067a', '{"שם": "דוד"}', 'שלום', '{"a": 1}', 'a\u200db'].map(hardToType), [true, true, true, false, false, false])
})
