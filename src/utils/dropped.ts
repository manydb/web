// A file dropped where nothing takes files: without this the browser leaves the page for it, or opens it in a tab of its own.
import { useEffect, useRef } from 'react'

// importable: what the import dialog reads, in its file field, dropped on it, or dropped on a table. DATA_FILES names the kinds.
export const importable = (name: string) => /\.(csv|tsv|txt|json|sql|parquet|pq|gz)$/i.test(name)
export const DATA_FILES = 'CSV, JSON, SQL or Parquet file'

const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
const fileField = (e: DragEvent) => e.target instanceof HTMLInputElement && e.target.type === 'file' // takes the file itself

// useDropped calls take with a file that was dropped anywhere on the page, unless the part under the pointer has taken it
// (preventDefault). blocked: a dialog is in front, and nothing behind it takes files.
export function useDropped(take: (f: File) => void, blocked: () => boolean) {
  const now = useRef({ take, blocked }); now.current = { take, blocked }
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.defaultPrevented || !hasFiles(e) || fileField(e)) return
      e.preventDefault()
      if (now.current.blocked()) e.dataTransfer!.dropEffect = 'none'
    }
    const drop = (e: DragEvent) => {
      if (e.defaultPrevented || !hasFiles(e) || fileField(e)) return
      e.preventDefault()
      const f = e.dataTransfer!.files[0]
      if (f && !now.current.blocked()) now.current.take(f)
    }
    window.addEventListener('dragover', over); window.addEventListener('drop', drop)
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop) }
  }, [])
}
