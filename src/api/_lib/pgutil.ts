// api/_lib/pgutil.ts
import { Pool } from "pg";

/**
 * Mantenemos un pool por cadena de conexión para reutilizar sockets.
 */
const pools = new Map<string, Pool>();

/**
 * Devuelve una función de consulta tipada para una connection string dada.
 *
 * const q = getQueryFn(connString)
 * const rows = await q("SELECT 1");
 */
export function getQueryFn(connString: string) {
  if (!connString) throw new Error("Missing connection string");

  let pool = pools.get(connString);
  if (!pool) {
    pool = new Pool({
      connectionString: connString,
      ssl: { rejectUnauthorized: false }, // Neon/Render/Supabase suelen requerir SSL
    });
    pools.set(connString, pool);
  }

  return async function q<T = any>(sql: string, params: any[] = []): Promise<T[]> {
    const { rows } = await pool!.query(sql, params);
    return rows as T[];
  };
}

/** Cierra todos los pools (por si lo necesitas en tests, no obligatorio en Vercel) */
export async function closeAllPools() {
  const tasks: Promise<void>[] = [];
  for (const p of pools.values()) tasks.push(p.end());
  pools.clear();
  await Promise.allSettled(tasks);
}
