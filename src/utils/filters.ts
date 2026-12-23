import type { Filter, FilterSet } from './api'

export const RAW = '\x00raw' // the "column" of a raw condition
export const noValue = (op: string) => op === 'IS NULL' || op === 'IS NOT NULL'

// cleaned is what a filter bar applies: a raw condition without text and a row nobody filled in (it still equals fresh, what a new row
// starts as) are left out. A chosen column with an empty value stays, as in the terminal: city = '' is a question of its own.
export function cleaned(set: FilterSet, fresh: Filter): FilterSet {
  const blank = (f: Filter) => f.Column === fresh.Column && f.Op === fresh.Op && !f.Value && !noValue(f.Op)
  return { ...set, Filters: set.Filters.filter((f) => (f.Column === RAW ? f.Value.trim() : !blank(f))) }
}
