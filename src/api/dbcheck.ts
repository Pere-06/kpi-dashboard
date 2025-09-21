// api/dbcheck.ts
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { ensureAppSchema } from "./_lib/appdb";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Content-Type", "application/json");
  try {
    await ensureAppSchema();
    return res.status(200).send(JSON.stringify({ ok: true }));
  } catch (e: any) {
    return res.status(200).send(JSON.stringify({ ok: false, error: e?.message || String(e) }));
  }
}
