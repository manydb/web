// The parts of the app that most sessions never open, each in a script of its own (see part). They are drawn like any other
// component. Import them from here: a static import of the file itself puts the part back into the script every page loads.
import { once } from '../utils/once'
import { part } from './shell/Part'

// the two pages behind the connections page; both need the SQL editor's code, which the connections page does not
export const workspaceCode = once(() => import('../routes/Workspace'))
export const Workspace = part('The workspace', () => workspaceCode.get().then((m) => m.Workspace))
export const Help = part('The key bindings', () => workspaceCode.get().then((m) => m.Help), true) // for the connections page; the workspace has its own at hand
export const viewerCode = once(() => import('./query/SqlViewer'))
export const SqlViewer = part('The SQL viewer', () => viewerCode.get().then((m) => m.SqlViewer))

// tabs of a workspace
export const AssistantTab = part('The assistant', () => import('./assistant/AssistantTab').then((m) => m.AssistantTab))
export const BuilderTab = part('The query builder', () => import('./query/BuilderTab').then((m) => m.BuilderTab))
export const DiagramTab = part('The diagram', () => import('./diagram/DiagramTab').then((m) => m.DiagramTab))
export const MetricsTab = part('The metrics boards', () => import('./boards/MetricsTab').then((m) => m.MetricsTab))
export const ChartView = part('The chart', () => import('./query/Chart').then((m) => m.ChartView)) // in a query tab, in the place of the rows

// dialogs
export const AuditDialog = part('The audit log', () => import('./admin/AuditDialog').then((m) => m.AuditDialog), true)
export const BackupDialog = part('Backup and restore', () => import('./admin/BackupDialog').then((m) => m.BackupDialog), true)
export const DataDiffDialog = part('The data diff', () => import('./tools/DataDiffDialog').then((m) => m.DataDiffDialog), true)
export const McpDialog = part('The MCP dialog', () => import('./admin/McpDialog').then((m) => m.McpDialog), true)
export const PluginsDialog = part('The plugins dialog', () => import('./admin/PluginsDialog').then((m) => m.PluginsDialog), true)
export const ProcessDialog = part('The process list', () => import('./tools/ProcessDialog').then((m) => m.ProcessDialog), true)
export const PublishDialog = part('The publish dialog', () => import('./admin/SharedDialog').then((m) => m.PublishDialog), true)
export const SchedulesDialog = part('The scheduled queries', () => import('./admin/SchedulesDialog').then((m) => m.SchedulesDialog), true)
export const SchemaDiffDialog = part('The schema diff', () => import('./tools/SchemaDiffDialog').then((m) => m.SchemaDiffDialog), true)
export const SettingsDialog = part('The settings', () => import('./admin/SettingsDialog').then((m) => m.SettingsDialog), true)
export const SharedDialog = part('The shared folders', () => import('./admin/SharedDialog').then((m) => m.SharedDialog), true)
export const UsersDialog = part('Users and rights', () => import('./admin/UsersDialog').then((m) => m.UsersDialog), true)

// the text box of the cell editor for a very long value
export const LongText = part('The editor for long values', () => import('./grid/LongText').then((m) => m.default))
