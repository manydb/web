import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseSync } from 'vite'

// React counts the hooks of a render: one that is called below an early return, or inside a condition or a loop, is missing from
// some renders, and the page is replaced by an error (React error 300). No linter runs here, so this looks for them.

const isFn = (n) => /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(n.type)
const BRANCH = /^(IfStatement|ConditionalExpression|LogicalExpression|ForStatement|ForOfStatement|ForInStatement|WhileStatement|DoWhileStatement|SwitchCase|CatchClause)$/
const kids = (n) => Object.values(n).flat().filter((v) => v && typeof v.type === 'string').sort((a, b) => a.start - b.start)
const hook = (n) => n.type === 'CallExpression' && /^use([A-Z]|$)/.test(n.callee.name ?? (n.callee.object?.name === 'React' ? n.callee.property.name : '') ?? '')

function misplaced(code) {
  const found = [], { program, errors } = parseSync('x.tsx', code)
  assert.deepEqual(errors, [])
  const line = (n) => code.slice(0, n.start).split('\n').length
  const visit = (n, at) => {
    if (isFn(n)) { const inner = { branch: false, left: 0 }; kids(n).forEach((k) => visit(k, inner)); return }
    if (hook(n) && (at.branch || at.left)) found.push(`line ${line(n)}: ${n.callee.name ?? n.callee.property.name}${at.left ? ` below the return of line ${at.left}` : ' in a condition or a loop'}`)
    const was = at.branch
    kids(n).forEach((k, i) => { at.branch = was || (BRANCH.test(n.type) && !(i === 0 && /^(If|Conditional|Logical)/.test(n.type))); visit(k, at) }) // what is tested first always runs
    at.branch = was
    if (n.type === 'ReturnStatement' && !at.left) at.left = line(n)
  }
  visit(program, { branch: false, left: 0 })
  return found
}

test('the check sees a hook that is not called in every render', () => {
  assert.deepEqual(misplaced('function A() {\n  const [a] = useState(0)\n  if (a) { const f = () => { return 1 }; return f() }\n  useThing(a)\n}'), ['line 4: useThing below the return of line 3'])
  assert.deepEqual(misplaced('const A = (p: { a: boolean }) => { if (p.a) useThing() }'), ['line 1: useThing in a condition or a loop'])
  assert.deepEqual(misplaced('function A() { const b = useOne() ?? 2; const f = () => { return 1 }; useTwo(f); return <B x={b} /> }'), [])
})

test('every hook is called in every render', () => {
  for (const f of readdirSync('src', { recursive: true }).filter((f) => /\.tsx?$/.test(f))) assert.deepEqual(misplaced(readFileSync(join('src', f), 'utf8')), [], f)
})
