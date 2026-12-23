import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, findObjects, type DbObject, type SessionInfo } from '../utils/api'
import { asksServer, atLimit, isCut, withFound } from '../utils/cutlist'

const NONE: DbObject[] = []

// useCutList is for an object list that can leave names out (Redis keys past the first 10,000): it says whether the list
// cached under listKey is cut, and searches the server for text when it is. What is found joins the cached list, so a found
// key opens, pins and marks like a listed one. A new text cancels the search for the one before. The terminal's finder does the same.
export function useCutList(sid: string, info: SessionInfo, listKey: readonly unknown[], list: DbObject[] | undefined, text: string, limit = 1000) {
  const qc = useQueryClient(), want = text.trim()
  const totalQ = useQuery({ queryKey: ['objects', sid, info.database, 'total'], queryFn: ({ signal }) => api<{ total: number }>('GET', `/sessions/${sid}/objects/total`, undefined, signal), enabled: atLimit(info.caps, list), gcTime: 0 })
  const cut = isCut(info.caps, list, totalQ.isPending ? 0 : totalQ.data?.total)
  const ask = !!list && asksServer(info.caps, cut, want)
  const [rested, setRested] = useState('')
  useEffect(() => { if (!ask) return setRested(''); const t = setTimeout(() => setRested(want), 200); return () => clearTimeout(t) }, [want, ask])
  const found = useQuery({ queryKey: ['objects', sid, info.database, 'find', rested, limit], queryFn: ({ signal }) => findObjects(sid, rested, limit, signal), enabled: ask && rested === want && want !== '', gcTime: 0 })
  const hits = ask && rested === want ? found.data : undefined
  // list: a reload drops what was found before; isFetching: hits from before the reload may name keys that are gone
  useEffect(() => { if (hits?.Objects.length && !found.isFetching) qc.setQueryData<DbObject[]>(listKey, (l) => l && withFound(l, hits.Objects)) }, [hits, list, found.isFetching]) // eslint-disable-line
  const busy = ask && (rested !== want || found.isFetching)
  return {
    cut, total: totalQ.data?.total, busy, hits: hits?.Objects ?? NONE, refetch: () => { void totalQ.refetch(); if (ask && rested === want) void found.refetch() },
    note: busy ? 'Searching all keys…' : !ask ? '' : found.error ? `The search failed: ${found.error.message}` : hits?.Partial ? 'The search was stopped before every key was looked at. Type more, or the whole name.' : hits?.More ? `Only the first ${limit.toLocaleString()} matches are here. Type more of the name.` : '',
  }
}
