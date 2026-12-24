// The text box of the cell editor for a value with thousands of lines. CodeMirror draws only the lines in view; a <textarea> lays out all
// of them and freezes the page. Also for a value that a <textarea> would show as another one (hardToType): here the characters that reorder
// text are a dot, and a right-to-left key and its value keep their places. Loaded when it is first needed.
import { useState } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { EditorView } from '@codemirror/view'
import { cmTheme } from '../query/cmtheme'
import { hasRtl } from '../../utils/bidi'
import { jsonBidi, textBidi } from '../query/bidi'

const OFF = { lineNumbers: false, foldGutter: false, highlightActiveLine: false, highlightActiveLineGutter: false, autocompletion: false, closeBrackets: false, bracketMatching: false, highlightSpecialChars: false, indentOnInput: false, highlightSelectionMatches: false }

export default function LongText({ label, value, readOnly, low, json, onChange }: { label: string; value: string; readOnly: boolean; low?: boolean; json?: boolean; onChange: (t: string) => void }) {
  const [dir] = useState(() => (!json && hasRtl(/\p{L}/u.exec(value)?.[0] ?? '') ? 'rtl' : 'ltr')) // by its first letter, as dir="auto"; decided once, because only the lines in view are in the page
  return <CodeMirror value={value} height={low ? undefined : '50vh'} minHeight={low ? 'min(250px, 40vh)' : undefined} maxHeight={low ? '60vh' : undefined} theme={cmTheme} autoFocus readOnly={readOnly} indentWithTab={false} basicSetup={OFF} onChange={onChange}
    className="font-mono text-body border border-rule-2 rounded-lg overflow-hidden focus-within:border-ink focus-within:outline-[3px] focus-within:outline-[color-mix(in_srgb,var(--ink)_22%,transparent)]" extensions={[json ? jsonBidi : textBidi, EditorView.lineWrapping, EditorView.contentAttributes.of({ 'aria-label': label, dir })]} />
}
