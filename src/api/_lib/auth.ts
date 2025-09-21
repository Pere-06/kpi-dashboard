// api/_lib/auth.ts
import type { VercelRequest } from "@vercel/node";
import { createClerkClient } from "@clerk/backend";
import { appQuery, appExec } from "./appdb";

const clerk = createClerkClient({
  secretKey: process.env.CLERK_SECRET_KEY!,
});

/**
 * Extrae "Bearer <token>" y lo verifica con Clerk.
 * Devuelve el ID del usuario (Clerk user id).
 */
export async function getUserIdFromReq(req: VercelRequest): Promise<string> {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : undefined;
  if (!token) throw new Error("Missing auth token");
  const verified = await clerk.verifyToken(token);
  return verified.sub; // Clerk user id
}

/**
 * Asegura que exista un tenant para el usuario dado (y la fila en users).
 * Si no existe, crea ambos y devuelve tenant_id.
 */
export async function getOrCreateTenantForUser(clerkUserId: string): Promise<string> {
  // ¿Existe el usuario?
  const users = await appQuery<{ tenant_id: string }>(
    "select tenant_id from users where clerk_user_id = $1 limit 1",
    [clerkUserId]
  );

  if (users.length && users[0].tenant_id) {
    return users[0].tenant_id;
  }

  // Crear tenant y user
  const [tenant] = await appQuery<{ id: string }>(
    "insert into tenants (name) values ($1) returning id",
    [`Tenant ${clerkUserId.slice(0, 6)}`]
  );

  await appExec(
    "insert into users (clerk_user_id, tenant_id) values ($1, $2) on conflict (clerk_user_id) do update set tenant_id = excluded.tenant_id",
    [clerkUserId, tenant.id]
  );

  return tenant.id;
}
