// api/connections/list.ts
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { appQuery } from "../_lib/appdb";
import { getUserIdFromReq, getOrCreateTenantForUser } from "../_lib/auth";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Content-Type", "application/json");
  if (req.method !== "GET") {
    return res.status(405).send(JSON.stringify({ error: "method_not_allowed" }));
  }

  try {
    const userId = await getUserIdFromReq(req);
    const tenantId = await getOrCreateTenantForUser(userId);

    const rows = await appQuery<{ id: string; name: string; kind: string; is_active: boolean; created_at: string }>(
      `select id, name, kind, is_active, created_at
       from connections
       where tenant_id=$1
       order by created_at desc`,
      [tenantId]
    );

    return res.status(200).send(JSON.stringify({ ok: true, connections: rows }));
  } catch (e: any) {
    return res.status(200).send(JSON.stringify({ ok: false, error: e?.message || String(e) }));
  }
}
