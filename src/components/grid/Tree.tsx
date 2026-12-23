import { useState } from 'react'
import { jsonTree, type JsonNode } from '../../utils/jsonText'
// Tree view of document values (MongoDB, Redis, DynamoDB, Elasticsearch).


export function Tree({ docs }: { docs: string[] }) {
  return <div className="flex-1 overflow-auto px-5 py-[18px] text-small font-mono" data-ctx="tree">{docs.map((d, i) => <Node key={i} k={`#${i + 1}`} v={jsonTree(d) ?? { leaf: JSON.stringify(d) }} open={docs.length <= 10} />)}</div>
}
function Node({ k, v, open }: { k: string; v: JsonNode; open?: boolean }) {
  const [shown, setShown] = useState(!!open) // a closed branch renders nothing inside it, so a large document costs only what is opened
  if ('leaf' in v) return <div className="pl-4"><span className="text-ink-2">{k}: </span><span className={v.leaf[0] === '"' ? 'text-new' : 'text-edit'}>{v.leaf}</span></div>
  return (
    <details open={open} onToggle={(e) => setShown(e.currentTarget.open)} className="pl-4"><summary className="cursor-pointer"><span className="text-ink-2">{k} </span>{v.list ? `[${v.items.length}]` : `{${v.items.length}}`}</summary>
      {shown && v.items.map(([ek, ev], i) => <Node key={i} k={ek} v={ev} />)}</details>
  )
}
