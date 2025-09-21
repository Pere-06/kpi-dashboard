// api/keycheck.ts
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { encryptJSON, decryptJSON } from "./_lib/crypto";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Content-Type", "application/json");
  try {
    const hasEnc = !!process.env.APP_ENC_KEY;
    const hasClerk = !!process.env.CLERK_SECRET_KEY;

    // Prueba mínima de cifrado/descifrado
    if (!hasEnc) throw new Error("Missing APP_ENC_KEY");
    const sample = { ok: true, ts: Date.now() };
    const buf = encryptJSON(sample);
    const back = decryptJSON(buf);

    return res.status(200).send(
      JSON.stringify({
        ok: true,
        encKey: hasEnc,
        clerkKey: hasClerk,
        roundtrip: back?.ok === true,
      })
    );
  } catch (e: any) {
    return res.status(200).send(JSON.stringify({ ok: false, error: e?.message || String(e) }));
  }
}
