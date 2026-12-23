import type { MenuItem } from '../../utils/contextmenu'
import { TabMenu } from '../shell/TabMenu'

export type Entry = MenuItem & { disabled?: boolean }

// a line sets the row actions of a long menu apart, and the ones on the whole table. Only in a menu that is long already:
// TabMenu folds by the number of entries, and a line must not be what folds a short one
const LONG = 10
const line = (items: Entry[], i: number) => items.length > LONG && i > 0 && (items[i].action === 'add_row' || items[i].action === 'bulk_update' || items[i - 1].action === 'delete_rows')

// ItemMenu is the context menu of the grid, results and column headers (items come from meta.menus).
// It is the shared TabMenu, so a long list folds into submenus the same way and the keys work the same way.
export function ItemMenu({ x, y, items, label, onPick, onClose }: { x: number; y: number; items: Entry[]; label: string; onPick: (it: Entry) => void; onClose: () => void }) {
  return <TabMenu x={x} y={y} label={label} onClose={onClose} items={items.flatMap((it, i): [string, () => void, string?][] => [...(line(items, i) ? [['-', () => {}] as [string, () => void]] : []), [it.label, () => onPick(it), it.disabled ? it.why || 'Only in the terminal UI' : undefined]])} />
}
