// api/_lib/crypto.ts
import { randomBytes, createCipheriv, createDecipheriv } from "crypto";

/**
 * APP_ENC_KEY debe ser una clave base64 de 32 bytes (AES-256).
 * Ejemplo válido: bdRF/FihcuY1viiYxJ+foVoaFGuNilS1IZ14HcUZmCQ=
 */

function getKey(): Buffer {
  const b64 = process.env.APP_ENC_KEY || "";
  const key = Buffer.from(b64, "base64");
  if (key.length !== 32) {
    throw new Error(
      `APP_ENC_KEY inválida. Esperaba 32 bytes en base64, recibí ${key.length}.`
    );
  }
  return key;
}

/** Cifra un objeto JSON y devuelve un Buffer (apto para guardar en TEXT o BYTEA) */
export function encryptJSON(obj: unknown): Buffer {
  const key = getKey();
  const iv = randomBytes(12); // GCM recomienda 12 bytes
  const cipher = createCipheriv("aes-256-gcm", key, iv);

  const plain = Buffer.from(JSON.stringify(obj), "utf8");
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();

  // Guardamos como JSON empaquetado y lo devolvemos como Buffer
  const payload = {
    v: 1,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ct: enc.toString("base64"),
  };
  return Buffer.from(JSON.stringify(payload), "utf8");
}

/** Descifra un Buffer (o string) previamente generado por encryptJSON */
export function decryptJSON(input: Buffer | string): any {
  const str = Buffer.isBuffer(input) ? input.toString("utf8") : input;
  const payload = JSON.parse(str) as {
    v: number;
    iv: string;
    tag: string;
    ct: string;
  };

  if (!payload || payload.v !== 1) throw new Error("Formato de cifrado no soportado");

  const key = getKey();
  const iv = Buffer.from(payload.iv, "base64");
  const tag = Buffer.from(payload.tag, "base64");
  const ct = Buffer.from(payload.ct, "base64");

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);

  const dec = Buffer.concat([decipher.update(ct), decipher.final()]);
  return JSON.parse(dec.toString("utf8"));
}
