import { useQueryClient } from '@tanstack/react-query'
import type { SessionInfo } from '../../utils/api'
import { sqlParts } from '../../utils/bidi'
import { visible } from '../../utils/visible'

// Sql draws a statement to read, not to edit: characters that hide or reorder text are shown as marks, and right-to-left values and names
// keep their places (utils/bidi.ts). sid: the session it is for, whose dialect says how a string ends.
export function Sql({ text, sid }: { text: string; sid?: string }) {
  const qc = useQueryClient()
  const dialect = sid && qc.getQueryData<SessionInfo>(['session', sid])?.caps.Dialect
  return <>{sqlParts(visible(text), dialect || undefined).map((p, i) => (p.apart ? <bdi key={i}>{p.text}</bdi> : p.text))}</>
}
