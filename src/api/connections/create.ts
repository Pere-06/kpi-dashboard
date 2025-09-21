// api/connections/create.ts
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { Pool } from "pg";
import { encryptJSON } from "../_lib/crypto";
import { appExec } from "../_lib/appdb";
import { getUserIdFromReq, getOrCreateTenantForUser } from "../_lib/auth";

type Body = {
  name?: string;             // etiqueta visible: "Mi Postgres de Ventas"
  kind?: "postgres";         // por ahora solo postgres
  connectionString?: string; // cadena completa
};

const safeBody = <T = any>(x: any): T => {
  try { return (x && typeof x === "object") ? x as T : JSON.parse(String(x || "{}")); }
  catch { return {} as T; }
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Content-Type", "application/json");
  if (req.method !== "POST") {
    return res.status(405).send(JSON.stringify({ error: "method_not_allowed" }));
  }

  try {
    // 1) Auth → user / tenant
    const userId = await getUserIdFromReq(req);
    const tenantId = await getOrCreateTenantForUser(userId);

    // 2) Body
    const body = safeBody<Body>(req.body);
    const name = (body.name || "Postgres").trim();
    const kind = body.kind || "postgres";
    const cs = (body.connectionString || "").trim();

    if (!cs) throw new Error("Missing connectionString");

    // 3) Test de conexión (rápido)
    const testPool = new Pool({ connectionString: cs, ssl: { rejectUnauthorized: false } });
    try {
      await testPool.query("select 1");
    } finally {
      try { await testPool.end(); } catch {}
    }

    // 4) Guardar cifrado y activar esta conexión (desactivar anteriores)
    const payload = encryptJSON({ connectionString: cs });
    await appExec("update connections set is_active=false where tenant_id=$1", [tenantId]);
    await appExec(
      `insert into connections (tenant_id, kind, name, config_json_encrypted, is_active)
       values ($1, $2, $3, $4, true)`,
      [tenantId, kind, name, payload.toString("utf8")]
    );

    return res.status(200).send(JSON.stringify({ ok: true }));
  } catch (e: any) {
    return res.status(200).send(JSON.stringify({ ok: false, error: e?.message || String(e) }));
  }
}
