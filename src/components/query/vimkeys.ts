// The Vim key bindings of the SQL editor, loaded only when they are switched on (useVim).
import { Vim, vim } from '@replit/codemirror-vim'

// the engine ships :<n> (go to line), :noh and visual mode / counts; :w :wq :q :q! are ours and reach the visible query tab through this event.
// shortcut: the ex commands are global to the vim engine, so they are registered once and the tab that is shown answers.
const go = (name: string) => window.dispatchEvent(new CustomEvent('manydb:vim-ex', { detail: { name } }))
Vim.defineEx('write', 'w', () => go('w'))
Vim.defineEx('wq', undefined, () => go('wq'))
Vim.defineEx('xit', 'x', () => go('wq'))
Vim.defineEx('quit', 'q', (_cm, p) => go(String(p?.argString ?? '').trim().startsWith('!') ? 'q!' : 'q'))

export { vim }
