// api/chat.ts
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { Pool } from "pg";
import { appQuery } from "./_lib/appdb";
import { decryptJSON } from "./_lib/crypto";
import { getUserIdFromReq, getOrCreateTenantForUser } from "./_lib/auth";
import {
  discoverColumns,
  chooseTopCustomers,
  chooseSalesVsExpensesMonthly,
  chooseGenericTimeSeries,
} from "./_lib/semantics";

// ————————————————————————————————————————————————————————————
// Utils
// ————————————————————————————————————————————————————————————
const safeBody = <T = any>(x: any): T => {
  try {
    return (x && typeof x === "object") ? x as T : JSON.parse(String(x || "{}"));
  } catch {
    return {} as T;
  }
};

function parseLastNMonths(text: string): number | undefined {
  const low = text.toLowerCase();
  // en/es con y sin acento
  const m =
    low.match(/last\s+(\d+)\s+months/) ||
    low.match(/últimos?\s+(\d+)\s+meses/) ||
    low.match(/ultimos?\s+(\d+)\s+meses/);
  return m ? Number(m[1]) : undefined;
}

function wantsTopCustomers(text: string): boolean {
  const low = text.toLowerCase();
  return (
    low.includes("most profitable") ||
    low.includes("top customers") ||
    low.includes("best customers") ||
    low.includes("clientes mas rentables") ||
    low.includes("clientes más rentables") ||
    low.includes("mejores clientes") ||
    low.includes("top clientes") ||
    low.includes("clientes que más gastan") ||
    low.includes("clientes que mas gastan")
  );
}

function wantsSalesVsExpenses(text: string): boolean {
  const low = text.toLowerCase();
  const en = low.includes("sales") && low.includes("expenses");
  const es = low.includes("ventas") && low.includes("gastos");
  return en || es;
}

function genSinceDate(lastN?: number): Date | null {
  if (!lastN || !Number.isFinite(lastN)) return null;
  // Aprox. N meses hacia atrás
  return new Date(Date.now() - lastN * 30 * 24 * 3600 * 1000);
}

// ————————————————————————————————————————————————————————————
// Handler
// ————————————————————————————————————————————————————————————
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Content-Type", "application/json");

  if (req.method !== "POST") {
    return res.status(405).send(JSON.stringify({ error: "method_not_allowed" }));
  }

  let pool: Pool | null = null;

  try {
    // 1) Auth → user
    const clerkUserId = await getUserIdFromReq(req);

    // 2) Tenant para el usuario (autocreación si no existe)
    const tenantId = await getOrCreateTenantForUser(clerkUserId);

    // 3) Conexión activa (o fallback de dev)
    const rowsConn = await appQuery<{ config_json_encrypted: string | Buffer }>(
      "select config_json_encrypted from connections where tenant_id = $1 and is_active = true order by created_at desc limit 1",
      [tenantId]
    );

    let connectionString: string | null = null;
    if (rowsConn.length) {
      // guardamos encryptJSON(...) como TEXT (JSON) → devolvemos string
      const payload = rowsConn[0].config_json_encrypted;
      const { connectionString: cs } = decryptJSON(
        typeof payload === "string" ? Buffer.from(payload, "utf8") : (payload as Buffer)
      ) as { connectionString: string };
      connectionString = cs;
    } else if (process.env.EXTERNAL_PG_URL) {
      // Fallback de desarrollo / demo
      connectionString = process.env.EXTERNAL_PG_URL!;
    }

    if (!connectionString) {
      return res
        .status(200)
        .send(JSON.stringify({ reply: "Connect a data source first.", charts: [] }));
    }

    pool = new Pool({ connectionString, ssl: { rejectUnauthorized: false } });
    const q = async <T = any>(sql: string, params: any[] = []) => {
      const { rows } = await pool!.query(sql, params);
      return rows as T[];
    };

    // 4) Leer mensaje y parámetros
    type Msg = { role: "user" | "assistant"; content: string };
    const body = safeBody<{
      messages?: Msg[];
      mesActivo?: string | null;
      mesesDisponibles?: string[];
      lang?: "es" | "en";
      maxCharts?: number;
    }>(req.body);

    const lang = body.lang || "en";
    const lastText =
      (Array.isArray(body.messages) && body.messages.length
        ? String(body.messages.at(-1)?.content || "")
        : "").trim();

    const lastN = parseLastNMonths(lastText);
    const since = genSinceDate(lastN);

    // 5) Descubrir esquema externo
    const cols = await discoverColumns(q, "public");

    // 6) Intent → SQL
    const charts: Array<{ spec: any; fields: string[]; rows: any[] }> = [];
    let reply = lang === "en" ? "Got it." : "Entendido.";

    if (wantsTopCustomers(lastText)) {
      const pick = chooseTopCustomers(cols);
      if (!pick) {
        reply += lang === "en"
          ? " I couldn't find (amount + customer) columns."
          : " No encuentro columnas de (importe + cliente).";
      } else {
        const sql = `
          SELECT ${pick.customer} AS label, SUM(${pick.amount}) AS value
          FROM ${pick.table}
          ${since && pick.date ? `WHERE ${pick.date} >= $1` : ""}
          GROUP BY ${pick.customer}
          ORDER BY value DESC
          LIMIT 10
        `;
        const rows = await q(sql, since && pick.date ? [since] : []);
        charts.push({
          spec: {
            type: "bar",
            x: "label",
            y: "value",
            title: lang === "en" ? "Top customers by total spent" : "Clientes más rentables",
          },
          fields: ["label", "value"],
          rows,
        });
      }
    } else if (wantsSalesVsExpenses(lastText)) {
      const pick = chooseSalesVsExpensesMonthly(cols);
      if (!pick) {
        reply += lang === "en"
          ? " I couldn't find (sales + expenses + date) columns."
          : " No encuentro (ventas + gastos + fecha).";
      } else {
        const sql = `
          SELECT to_char(date_trunc('month', ${pick.date}), 'YYYY-MM') AS label,
                 SUM(${pick.sales})    AS sales,
                 SUM(${pick.expenses}) AS expenses
          FROM ${pick.table}
          ${since ? `WHERE ${pick.date} >= $1` : ""}
          GROUP BY 1
          ORDER BY 1
        `;
        const rows = await q(sql, since ? [since] : []);
        charts.push({
          spec: {
            type: "line",
            x: "label",
            ys: ["sales", "expenses"],
            title: lang === "en" ? "Sales vs Expenses" : "Ventas vs Gastos",
          },
          fields: ["label", "sales", "expenses"],
          rows,
        });
      }
    } else {
      // Serie temporal genérica (importe vs tiempo)
      const pick = chooseGenericTimeSeries(cols);
      if (!pick) {
        reply =
          lang === "en"
            ? 'Tell me, e.g., "most profitable customers last 3 months" or "sales vs expenses last 6 months".'
            : 'Pídeme, p. ej., "clientes más rentables últimos 3 meses" o "ventas vs gastos últimos 6 meses".';
      } else {
        const sql = `
          SELECT to_char(date_trunc('month', ${pick.date}), 'YYYY-MM') AS label,
                 SUM(${pick.amount}) AS value
          FROM ${pick.table}
          ${since ? `WHERE ${pick.date} >= $1` : ""}
          GROUP BY 1
          ORDER BY 1
        `;
        const rows = await q(sql, since ? [since] : []);
        charts.push({
          spec: {
            type: "line",
            x: "label",
            y: "value",
            title: lang === "en" ? "Monthly totals" : "Totales mensuales",
          },
          fields: ["label", "value"],
          rows,
        });
      }
    }

    // 7) Responder
    return res.status(200).send(JSON.stringify({ reply, charts }));
  } catch (e: any) {
    const msg = e?.message || String(e);
    return res.status(200).send(JSON.stringify({ reply: `Error: ${msg}`, charts: [] }));
  } finally {
    // Importante en serverless: cerrar el pool si lo abrimos
    try { await pool?.end(); } catch {}
  }
}
