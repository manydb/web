import './utils/legacy' // first: moves settings saved under the earlier name
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Outlet, RouterProvider, createRootRoute, createRoute, createRouter } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import './styles.css'
import { api, ApiError, initToken, type Meta } from './utils/api'
import { applyTheme, notifyCfg } from './utils/theme'
import { Connections } from './routes/Connections'
import { SqlViewer, Workspace, viewerCode, workspaceCode } from './components/parts'
import { Loading, PATIENCE } from './components/shell/Part'
import { Lock } from './components/shell/Lock'
import { parseFilter } from './utils/links'
import { choose } from './utils/going'
import { warm } from './utils/warm'
import { Prompts } from './components/shell/Dialogs'
import { Approvals } from './components/shell/Approvals'
import { Boundary, Failed } from './components/shell/Boundary'
import { applyPaneSizes } from './components/shell/Splitter'

applyPaneSizes() // the pane sizes dragged in an earlier visit
initToken() // must run before the router reads the URL, so the token never stays in the address bar
// the printed address opened in a tab that shows manydb already changes the fragment only, which loads nothing: start again with its token
window.addEventListener('hashchange', () => { if (/[#&]token=/.test(location.hash)) location.reload() })

// networkMode: manydb and the database are often on this machine, so a laptop without a network must not put requests on hold
const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: false, networkMode: 'always' }, mutations: { networkMode: 'always' } } })
// the start page has its list: the workspace's code (and the SQL editor's, which it cannot open without) comes in the quiet that follows, so Connect finds it there
const listed = qc.getQueryCache().subscribe(({ query }) => { if (query.queryKey[0] !== 'conns' || query.state.status !== 'success') return; listed(); warm(workspaceCode.get) })

const root = createRootRoute({ component: function Root() {
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => api<Meta>('GET', '/meta'), staleTime: Infinity })
  if (meta.data) { applyTheme(meta.data.theme, meta.data.web); notifyCfg.on = !!meta.data.web?.notifications }
  // the login ended while a page was open: the page waits, hidden, so unsent changes and SQL survive signing in again
  const [out, setOut] = useState(false)
  useEffect(() => { const h = () => setOut(true); window.addEventListener('manydb:signin', h); return () => window.removeEventListener('manydb:signin', h) }, [])
  const back = () => { setOut(false); void qc.refetchQueries({ predicate: (q) => q.state.status === 'error' }) }
  if (!meta.data && meta.error instanceof ApiError && meta.error.status === 401 && meta.error.body.login) return <Login onDone={() => meta.refetch()} />
  // no token (a copied link opened in a fresh browser tab): nothing below can load, so say how to get in instead of mounting pages that poll the API
  if (meta.error instanceof ApiError && meta.error.status === 401) return (
    <div className="max-w-[560px] mx-auto mt-[18vh] px-4 flex flex-col gap-3">
      <h1 className="m-0 text-display leading-[1.1] tracking-[-.02em] font-semibold text-balance">This link needs the access token</h1>
      <p className="m-0 text-body leading-relaxed text-ink-2">Open the address that <code>manydb --frontend</code> printed, then open this link in the same browser.</p>
    </div>
  )
  return <>{out && <Login again onDone={back} />}<div className="h-full" hidden={out} inert={out}><Lock ready={!!meta.data || !!meta.error} on={!!meta.data?.security?.passcode} afterMins={meta.data?.security?.lockAfterMins ?? 0}><Outlet /><Boundary name="This question" dialog><Prompts /></Boundary><Boundary name="The approval of an MCP request" dialog><Approvals /></Boundary></Lock></div></>
} })

// [web] password: the page asks for it before anything else; the server answers with a session cookie.
function Login({ onDone, again }: { onDone: () => void; again?: boolean }) {
  useEffect(() => { // over an open page: none of its shortcuts may run
    if (!again) return
    const root = document.documentElement.dataset, was = root.locked
    root.locked = '1'
    return () => { if (was === undefined) delete root.locked; else root.locked = was }
  }, [again])
  const [pw, setPw] = useState(''), [err, setErr] = useState('')
  const go = async () => { try { await api('POST', '/login', { Password: pw }); onDone() } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } }
  return (
    <form className="max-w-[360px] mx-auto mt-[18vh] px-4 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); go() }}>
      <h1 className="m-0 text-display leading-[1.1] tracking-[-.02em] font-semibold text-balance">{again ? 'Sign in again' : 'Sign in'}</h1>
      {again && <p className="m-0 text-body text-ink-2">Your sign-in has ended. Your tabs and unsent changes are kept.</p>}
      <input type="password" autoFocus aria-label="Password" placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} />
      {err && <div className="text-del" role="alert">{err}</div>}
      <button className="btn-primary" type="submit" disabled={!pw}>Sign in</button>
    </form>
  )
}
// the pages in a script of their own: the page before stays until the script is there. Workspace and SqlViewer say it when it does not come.
const after = (code: { get: () => Promise<unknown> }) => ({ loader: () => code.get().then(() => null, () => null), staleTime: Infinity, pendingComponent: Loading, pendingMs: PATIENCE, pendingMinMs: 0 })
const home = createRoute({ getParentRoute: () => root, path: '/', component: Connections })
const session = createRoute({
  getParentRoute: () => root, path: '/s/$sessionId', ...after(workspaceCode),
  component: function SessionPage() { return <Workspace sid={session.useParams().sessionId} key={session.useParams().sessionId} /> },
})
// deep links: /s/<sid>/t/<schema>/<table>?db=<database>&filter=<json FilterSet> opens a table, /s/<sid>/q/<saved query path> opens a saved query
const tableLinkRoute = createRoute({
  getParentRoute: () => root, path: '/s/$sessionId/t/$schema/$table', validateSearch: (s: Record<string, unknown>) => ({ filter: s.filter as unknown, db: s.db === undefined ? undefined : String(s.db) }), ...after(workspaceCode),
  component: function TablePage() {
    const p = tableLinkRoute.useParams(), { filter, db } = tableLinkRoute.useSearch()
    return <Workspace sid={p.sessionId} key={p.sessionId} target={{ kind: 't', schema: p.schema, table: p.table, database: db, filter: parseFilter(filter) }} />
  },
})
const queryLinkRoute = createRoute({
  getParentRoute: () => root, path: '/s/$sessionId/q/$', ...after(workspaceCode),
  component: function QueryPage() {
    const p = queryLinkRoute.useParams() as { sessionId: string; _splat?: string; '*'?: string }
    return <Workspace sid={p.sessionId} key={p.sessionId} target={{ kind: 'q', path: p._splat ?? p['*'] ?? '' }} />
  },
})
const viewer = createRoute({ getParentRoute: () => root, path: '/sql', ...after(viewerCode), component: SqlViewer })
const router = createRouter({ routeTree: root.addChildren([home, session, tableLinkRoute, queryLinkRoute, viewer]),
  // the last resort, for what no Boundary inside the page has caught
  defaultErrorComponent: ({ error, reset }) => <Failed name="This page" note="Try again, or reload it: the tabs and the typed SQL come back." error={error} again={reset} /> })
router.subscribe('onBeforeNavigate', (e) => { if (e.pathChanged) choose() }) // another page, however it was reached: a slow answer for an earlier choice no longer goes anywhere
declare module '@tanstack/react-router' { interface Register { router: typeof router } }

// one React root per page: a hot update in development re-runs this module, and a second createRoot on the same element would stack a second app (and its key listeners) on the first
const el = document.getElementById('root') as HTMLElement & { _root?: ReturnType<typeof createRoot> }
;(el._root ??= createRoot(el)).render(
  <StrictMode><QueryClientProvider client={qc}><RouterProvider router={router} /></QueryClientProvider></StrictMode>,
)
