// Pure helpers of the metrics boards (variable panels), tested without a browser.


type PanelLike = { Kind: string; var?: string; default?: string; options?: string[] | null }
const VARIABLE = new Set(['input', 'dropdown'])
export const isVarPanel = (p: { Kind: string }) => VARIABLE.has(p.Kind)

// panelVals gives every input / dropdown panel's variable its starting value: the panel's default, else the board variable's, else the first fixed option.
export function panelVals(vars: { Name: string; Default: string }[], panels: PanelLike[]): Record<string, string> {
  const out: Record<string, string> = Object.fromEntries(vars.map((v) => [v.Name, v.Default]))
  for (const p of panels) if (isVarPanel(p) && p.var) out[p.var] = p.default || out[p.var] || (p.options?.[0] ?? '')
  return out
}

// tableRef is the table an import panel names, on the connection the board runs on: "schema.table" where it has schemas, else a table of its current schema.
export function tableRef(name: string, on: { caps: { Schemas: boolean }; schema: string }) {
  const dot = on.caps.Schemas ? name.indexOf('.') : -1
  return dot > 0 ? { Schema: name.slice(0, dot), Name: name.slice(dot + 1), Kind: 'table' } : { Schema: on.caps.Schemas ? on.schema : '', Name: name, Kind: 'table' }
}

// boardSession is the session a board runs on: the workspace's, or the open one of the connection the board is bound to; '' when that is not open.
export const boardSession = (bound: string, workspace: string, sid: string, open: Record<string, string>) => (!bound || bound === workspace ? sid : open[bound] ?? '')
