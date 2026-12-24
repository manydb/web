// The engine's db.SystemTables: what is in these schemas, by dialect, is the server's own and is only read here. No edits, no other structure, no drop.
const SYSTEM: Record<string, RegExp> = {
  postgres: /^(pg_.*|information_schema|crdb_internal)$/,
  duckdb: /^(information_schema|pg_catalog)$/,
  mssql: /^(INFORMATION_SCHEMA|sys)$/,
  snowflake: /^INFORMATION_SCHEMA$/,
}
export const systemTables = (dialect: string, schema?: string): boolean =>
  !/^pg_temp/.test(schema ?? '') && !!SYSTEM[dialect]?.test(schema ?? '') // a temporary table is the user's

// db.SystemNote: why a change is not offered
export const systemNote = (schema: string): string => `${schema} belongs to the server: its tables are only read here`

// systemCaps is caps for an object of schema: on one of the server's own tables what would change it is left out, as on an engine that cannot do it
export const systemCaps = <T extends { Dialect: string }>(caps: T, schema?: string): T =>
  systemTables(caps.Dialect, schema) ? { ...caps, NoEdit: true, NoDesign: true, NoDrop: true, NoBulkUpdate: true } : caps

// The answer of GET /schemas. system: the server's own schemas, only with [sidebar] load_system_schemas; schemas never has them
export type Schemas = { schemas: string[] | null; system?: string[] | null }
