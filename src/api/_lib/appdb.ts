// api/_lib/appdb.ts
import { Pool } from "pg";

/**
 * Conecta a la DB de la APP (Neon) usando DATABASE_URL.
 * Aquí guardamos tenants, usuarios y conexiones cifradas.
 */
export const appPool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }, // Neon y muchos PaaS requieren SSL
});

/** SELECTs sencillos */
export async function appQuery<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const { rows } = await appPool.query(sql, params);
  return rows as T[];
}

/** INSERT/UPDATE/DELETE (devuelve rowCount) */
export async function appExec(sql: string, params: any[] = []): Promise<number> {
  const { rowCount } = await appPool.query(sql, params);
  return rowCount || 0;
}

/**
 * Crea el esquema mínimo si no existe.
 * Úsalo desde /api/dbcheck para inicializar en un click.
 */
export async function ensureAppSchema() {
  const ddl = `
    -- UUIDs (Neon suele permitirlo)
    CREATE EXTENSION IF NOT EXISTS pgcrypto;

    CREATE TABLE IF NOT EXISTS tenants (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      clerk_user_id TEXT UNIQUE NOT NULL,
      tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_users_clerk ON users(clerk_user_id);

    CREATE TABLE IF NOT EXISTS connections (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,                     -- 'postgres' por ahora
      name TEXT NOT NULL,
      config_json_encrypted TEXT NOT NULL,    -- salida de encryptJSON(...)
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_conn_tenant ON connections(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_conn_active ON connections(tenant_id, is_active);
  `;
  await appPool.query(ddl);
}
