// AI assistant tab, with the saved-chat history drawer.
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, stream, type Chat, type ChatSummary, type Meta } from '../../utils/api'
import { copyText } from '../../utils/copy'
import { latest } from '../../utils/latest'
import { confirm } from '../shell/Dialogs'
import { chatTitle } from '../../utils/chats'
import { Select } from '../shell/Select'
import { msg } from '../shell/ui'
import { Icon } from '../shell/Icon'
import { removes } from '../shell/Layer'

type Block = { sql: string; readOnly: boolean }
type Msg = { role: 'user' | 'assistant'; content: string; blocks?: Block[] }

// split a reply into prose and fenced code so sql blocks get their buttons
function parts(content: string): { code: boolean; text: string }[] {
  return content.split(/(```[^\n]*\n[\s\S]*?```)/g).filter(Boolean).map((t) => {
    const m = /^```([^\n]*)\n([\s\S]*?)```$/.exec(t)
    return m ? { code: true, text: m[2].trim() } : { code: false, text: t.replace(/^\s*\n|\s+$/g, '') } // the blank lines around a fence: the block has its own margin
  }).filter((p) => p.code || p.text)
}

// first: the assistant action that opened this tab (assistant_history), done once it is on screen
export function AssistantTab({ sid, onRun, notify, first }: { sid: string; onRun: (sql: string) => void; notify: (m: string) => void; first?: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => api<Meta>('GET', '/meta'), staleTime: Infinity }).data
  const [models, setModels] = useState<string[]>([])
  const [provider, setProvider] = useState('') // "" = the default provider; the others are [ai.providers.<name>]
  const [model, setModelState] = useState(() => { try { return localStorage.getItem('manydb-ai-model') ?? '' } catch { return '' } })
  const setModel = (m: string) => { setModelState(m); try { localStorage.setItem('manydb-ai-model', m) } catch { /* private mode */ } }
  const providerNow = useRef(provider); providerNow.current = provider
  const loadModels = async () => { try { const { models } = await api<{ models: string[] }>('GET', '/assistant/models' + (provider ? `?provider=${encodeURIComponent(provider)}` : '')); if (providerNow.current === provider) setModels(models) } catch (e) { if (providerNow.current === provider) setErr(msg(e)) } }
  const pick = (v: string) => { setProvider(v); setModels([]); setModel('') } // a model name belongs to its provider
  const ctrl = useRef<AbortController | null>(null)
  const [draft, setDraft] = useState('') // the part of the answer that has arrived
  const end = useRef<HTMLDivElement>(null)
  const stick = useRef(true) // the view follows the answer until the user scrolls up
  const root = useRef<HTMLDivElement>(null)
  const [chatId, setChatId] = useState('') // '' until the first exchange is saved
  const [hist, setHist] = useState(first === 'assistant_history') // the history drawer; a new chat and a cleared one are what a new tab is
  const chatBase = `/sessions/${sid}/chats`
  // the whole chat is saved after every exchange; the server keeps it under the connection, shared with the terminal
  // talk is the chat on screen. Its saves go one after the other and to its own number, which the server gives with the first one: by then
  // another chat may be on screen, and must not be written over it
  const talk = useRef<{ id: string; saving: Promise<void> }>({ id: '', saving: Promise.resolve() })
  const show = (id: string) => { talk.current = { id, saving: Promise.resolve() }; opens.current.start(); setChatId(id) }
  const opens = useRef(latest())
  const save = (list: Msg[], of: typeof talk.current) => { of.saving = of.saving.then(() => saveNow(list, of)) }
  const saveNow = async (list: Msg[], of: typeof talk.current) => {
    if (!list.length) return
    try {
      if (!of.id) { of.id = (await api<Chat>('POST', chatBase)).ID; if (talk.current === of) setChatId(of.id) }
      const at = of.id
      const now = new Date().toISOString()
      await api('PUT', `${chatBase}/${encodeURIComponent(at)}`, { ID: at, Title: chatTitle(list), Updated: now, Messages: list.map((m) => ({ Role: m.role, Content: m.content, At: now })) })
    } catch (e) { setErr('The chat could not be saved: ' + msg(e)) }
  }
  const newChat = () => { ctrl.current?.abort(); ctrl.current = null; setMsgs([]); show(''); setErr(''); setText('') }
  const clearChat = () => { ctrl.current?.abort(); ctrl.current = null; setMsgs([]); setErr(''); if (chatId) api('PUT', `${chatBase}/${encodeURIComponent(chatId)}`, { ID: chatId, Title: '', Messages: [] }).catch(() => {}) }
  const open = async (id: string) => {
    const wanted = opens.current.start() // until another chat is opened or begun, or a question is asked in this one
    try {
      const c = await api<Chat>('GET', `${chatBase}/${encodeURIComponent(id)}`)
      if (!wanted()) return
      ctrl.current?.abort(); ctrl.current = null; setMsgs((c.Messages ?? []).map((m) => ({ role: m.Role === 'user' ? 'user' : 'assistant', content: m.Content, blocks: m.blocks }))); show(c.ID); setHist(false); setErr('')
    } catch (e) { if (wanted()) setErr(msg(e)) }
  }
  // the keymap's assistant_* actions, answered only by the tab that is on screen
  const acts = useRef({ newChat, clearChat, openHist: () => setHist(true) }); acts.current = { newChat, clearChat, openHist: () => setHist(true) }
  useEffect(() => {
    const h = (e: Event) => {
      if (e.defaultPrevented || !root.current || root.current.offsetParent === null) return
      const a = (e as CustomEvent).detail.action
      if (a === 'assistant_new') { e.preventDefault(); acts.current.newChat() } else if (a === 'assistant_clear') { e.preventDefault(); acts.current.clearChat() } else if (a === 'assistant_history') { e.preventDefault(); acts.current.openHist() }
    }
    window.addEventListener('manydb:action', h)
    return () => window.removeEventListener('manydb:action', h)
  }, [])
  useEffect(() => { stick.current = true; end.current?.scrollIntoView?.({ block: 'end' }) }, [msgs.length, busy])
  useEffect(() => { if (stick.current) end.current?.scrollIntoView?.({ block: 'end' }) }, [draft])
  useEffect(() => () => ctrl.current?.abort(), [])
  const send = async () => {
    const t = text.trim(); if (!t || busy) return
    setText(''); chat([...msgs, { role: 'user', content: t }])
  }
  // resend: everything after that user message is dropped and the model answers again
  const resend = (i: number) => { if (!busy) chat(msgs.slice(0, i + 1)) }
  const chat = async (next: Msg[]) => {
    setMsgs(next); setBusy(true); setErr(''); setDraft('')
    const of = talk.current; opens.current.start()
    const mine = ctrl.current = new AbortController()
    let got = '', done: { reply: string; blocks: Block[]; error?: string } | undefined
    const keep = (content: string, blocks?: Block[]) => { const all: Msg[] = [...next, { role: 'assistant', content, blocks }]; setMsgs(all); save(all, of) }
    try {
      await stream('POST', `/sessions/${sid}/assistant/stream`, { messages: next.map(({ role, content }) => ({ role, content })), model: model || undefined, provider: provider || undefined }, (name, data) => {
        if (ctrl.current !== mine) return
        if (name === 'text') setDraft(got += data.text); else if (name === 'done') done = data
      }, mine.signal)
      if (ctrl.current !== mine) return
      const error = done ? done.error : 'The connection closed before the answer was complete', reply = done?.reply ?? got
      if (error && !reply.trim()) throw new Error(error)
      keep(reply, done?.blocks)
      if (error) setErr(`${error}. The answer so far is kept.`)
    } catch (e) {
      if (ctrl.current !== mine) return // the chat was replaced meanwhile
      const why = e instanceof DOMException && e.name === 'AbortError' ? 'Stopped.' : msg(e)
      if (got.trim()) { keep(got); setErr(`${why} The answer so far is kept.`) } else setErr(why)
    } finally { setBusy(false); setDraft('') }
  }
  const run = async (m: Msg, sql: string) => {
    const b = m.blocks?.find((x) => x.sql === sql)
    if (!b?.readOnly && !(await confirm('This statement changes data or structure. Open it in a query tab and run it?', undefined, 'Open and run'))) return
    onRun(sql)
  }
  return (
    <div ref={root} className="flex-1 min-h-0 flex flex-col relative">
      <div className="toolbar bg-canvas">
        <button onClick={newChat} title="Start a new chat (the current one stays in History)">New chat</button>
        <button onClick={clearChat} disabled={!msgs.length} title="Empty this chat">Clear chat</button>
        <button onClick={() => setHist(true)} aria-haspopup="dialog">History…</button>
      </div>
      <div className="flex-1 min-h-0 overflow-auto overscroll-contain p-3 flex flex-col gap-3" onScroll={(e) => { const s = e.currentTarget; stick.current = s.scrollHeight - s.scrollTop - s.clientHeight < 40 }}>
        {msgs.length === 0 && <div className="max-w-[56ch] text-ink-2 text-title leading-normal">Ask about this database. Write @table to send that table&apos;s definition along, for example: how many orders per day in @orders.</div>}
        {msgs.map((m, i) => (
          <div key={i} className={`group max-w-[90ch] ${m.role === 'user' ? 'self-end flex flex-col items-end' : ''}`}>
            <div className={m.role === 'user' ? 'max-w-full bg-soft px-3 py-2 rounded-lg' : ''}>
            {parts(m.content).map((p, j) => p.code ? (
              <div key={j} className="my-2 border border-rule bg-panel rounded-lg">
                <pre className="m-0 p-2.5 overflow-auto text-small whitespace-pre-wrap">{p.text}</pre>
                {m.role === 'assistant' && <div className="flex items-center gap-1 px-1.5 py-1 border-t border-hair">
                  <button className="btn-ghost" onClick={() => copyText(p.text).then(() => notify('Copied'), (e) => notify(String(e)))}>Copy</button>
                  <button className="btn-ghost" onClick={() => run(m, p.text)}>Run</button>
                  {m.blocks?.find((x) => x.sql === p.text)?.readOnly === false && <span className="chip self-center ml-1">changes data</span>}
                </div>}
              </div>) : <p key={j} className="m-0 whitespace-pre-wrap">{p.text}</p>)}
            </div>
            <div className="flex gap-1 mt-1 -mx-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 max-[760px]:opacity-100">
              <button className="btn-ghost" onClick={() => copyText(m.content).then(() => notify('Copied the message'), (e) => notify(String(e)))}>Copy</button>
              {m.role === 'user' && <button className="btn-ghost" disabled={busy} onClick={() => resend(i)}>Resend</button>}
              <button className="btn-ghost" disabled={busy} onClick={removes(() => setMsgs(msgs.filter((_, j) => j !== i)))}>Delete</button>
            </div>
          </div>))}
        {busy && draft && <div className="max-w-[90ch]">{parts(draft).map((p, j) => p.code ? <pre key={j} className="my-2 p-2.5 overflow-auto text-small whitespace-pre-wrap border border-rule bg-panel rounded-lg">{p.text}</pre> : <p key={j} className="m-0 whitespace-pre-wrap">{p.text}</p>)}</div>}
        {busy && <div className="text-ink-2">{draft ? 'Answering…' : 'Thinking…'}</div>}
        {err && <div className="text-del">{err}</div>}
        <div ref={end} />
      </div>
      <div className="toolbar bg-canvas">
        {!!meta?.ai?.providers?.length && <label className="flex items-center gap-1.5 text-small text-ink-2">Provider
          <Select look="bar" aria-label="Provider" value={provider} onChange={pick} options={[{ value: '', label: `Default${meta.ai.provider ? ` (${meta.ai.provider})` : ''}` }, ...meta.ai.providers]} /></label>}
        <label className="flex items-center gap-1.5 text-small text-ink-2">Model
          <Select look="bar" aria-label="Model" value={model} onChange={setModel} options={[{ value: '', label: `Default${meta?.ai?.model ? ` (${meta.ai.model})` : ''}` }, ...(model && !models.includes(model) ? [model] : []), ...models]} /></label>
        <button className="btn-ghost" onClick={loadModels} title="Ask the provider which models it offers">List models</button>
      </div>
      <div className="toolbar bg-canvas items-end">
        <textarea className="flex-1 min-w-0 h-16 bg-canvas resize-none font-sans text-body" aria-label="Message" placeholder="Ask a question. Ctrl/Cmd+Enter sends." value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send() } }} />
        {busy ? <button className="btn-danger" onClick={() => ctrl.current?.abort()} aria-label="Stop the answer">Stop</button> : <button className="btn-primary" disabled={!text.trim()} onClick={send}>Send</button>}
      </div>
      {hist && <ChatHistory base={chatBase} current={chatId} onOpen={open} onClose={() => setHist(false)} onDeleted={(id) => { if (id === chatId) newChat() }} />}
    </div>
  )
}

// The chat history drawer: search over titles and messages, load or delete a saved chat.
function ChatHistory({ base, current, onOpen, onClose, onDeleted }: { base: string; current: string; onOpen: (id: string) => void; onClose: () => void; onDeleted: (id: string) => void }) {
  const [q, setQ] = useState(''), [list, setList] = useState<ChatSummary[] | null>(null), [err, setErr] = useState('')
  useEffect(() => {
    let here = true // the answer to what was typed before does not replace the list
    const t = setTimeout(() => {
      api<ChatSummary[] | { chats: ChatSummary[] }>('GET', base + (q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''))
        .then((r) => { if (here) { setList((Array.isArray(r) ? r : r.chats) ?? []); setErr('') } }, (e) => { if (here) setErr(msg(e)) })
    }, 200)
    return () => { here = false; clearTimeout(t) }
  }, [q, base])
  const del = async (c: ChatSummary) => {
    if (!(await confirm(`Delete the chat "${c.Title || 'untitled'}"?`, undefined, 'Delete'))) return
    try { await api('DELETE', `${base}/${encodeURIComponent(c.ID)}`); setList((l) => l && l.filter((x) => x.ID !== c.ID)); onDeleted(c.ID) } catch (e) { setErr(msg(e)) }
  }
  return (
    <aside className="absolute right-0 top-0 bottom-0 w-[min(360px,100%)] max-[760px]:w-full z-20 bg-panel border-l border-rule flex flex-col motion-safe:animate-fade" role="dialog" aria-modal="true" aria-label="Chat history" onKeyDown={(e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      else if (e.key === 'Tab') { // keep Tab inside the drawer: the chat behind it is covered
        const l = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input, [tabindex="0"]')], at = document.activeElement
        if (!l.length) return
        if (e.shiftKey && at === l[0]) { e.preventDefault(); l[l.length - 1].focus() } else if (!e.shiftKey && at === l[l.length - 1]) { e.preventDefault(); l[0].focus() }
      }
    }}>
      <h2 className="m-0 px-2.5 pt-2.5 text-title">Chat history</h2>
      <div className="flex items-center gap-2 p-2.5 border-b border-rule">
        <label className="flex-1 min-w-0 flex items-center gap-1.5 h-7 px-2 rounded-md bg-canvas border border-rule text-ink-3 focus-within:border-ink"><Icon n="search" /><input autoFocus className="flex-1 min-w-0 border-0 bg-transparent p-0 font-sans text-body text-ink focus-visible:outline-none" type="search" aria-label="Search chats" placeholder="Search chats" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <button className="btn-ghost btn-icon" onClick={onClose} aria-label="Close history" title="Close (Esc)"><Icon n="x" /></button>
      </div>
      <div className="flex-1 min-h-0 overflow-auto overscroll-contain">
        {err && <div className="p-2.5 text-del">{err}</div>}
        {list === null && !err && <div className="p-2.5 text-ink-2">Loading…</div>}
        {list?.length === 0 && <div className="p-2.5 text-ink-2">{q.trim() ? 'No chat matches.' : 'No saved chats yet.'}</div>}
        {list?.map((c) => (
          <div key={c.ID} className={`flex items-center gap-1 px-2.5 py-1 border-b border-hair ${c.ID === current ? 'bg-tint' : ''}`}>
            <button className="btn-still flex-1 min-w-0 px-1.5 text-left font-normal bg-transparent hover:bg-hover" onClick={() => onOpen(c.ID)} title="Open this chat">
              <div className="truncate">{c.Title || 'untitled'}</div>
              <div className="text-ink-2 text-caption">{c.Count} message{c.Count === 1 ? '' : 's'}, {new Date(c.Updated).toLocaleString()}</div>
            </button>
            <button className="btn-ghost btn-danger" aria-label={`Delete chat ${c.Title}`} onClick={() => del(c)}>Delete</button>
          </div>))}
      </div>
    </aside>
  )
}
