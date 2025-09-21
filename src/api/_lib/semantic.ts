// api/_lib/semantics.ts

/** Info mínima de columna */
export type ColInfo = { table_name: string; column_name: string; data_type: string };

/** Diccionarios de sinónimos habituales para detectar semántica */
const AMOUNT  = ["amount","importe","total_amount","total","revenue","ventas","monto","price","subtotal","net_amount"];
const CUSTOMER= ["customer_id","cliente_id","client_id","user_id","customer","cliente","usuario","account_id","buyer_id"];
const DATECOL = ["created_at","date","fecha","order_date","timestamp","ts","datetime","paid_at","purchased_at","billing_date","period_start"];
const EXPENSE = ["expense","expenses","gastos","cost","coste","costo","cogs","cost_of_goods_sold"];

/** Util: nombre en minúsculas sin comillas */
function norm(s: string) { return String(s || "").toLowerCase().replace(/["']/g, ""); }
function match(name: string, list: string[]) { return list.includes(norm(name)); }

/** Lee columnas del esquema (por defecto public) */
export async function discoverColumns(
  q: (s: string, p?: any[]) => Promise<any[]>,
  schema = "public"
): Promise<ColInfo[]> {
  return await q<ColInfo>(
    `SELECT table_name, column_name, data_type
     FROM information_schema.columns
     WHERE table_schema = $1
     ORDER BY table_name, ordinal_position`,
    [schema]
  );
}

/** Devuelve un mapa tabla -> columnas */
export function groupByTable(cols: ColInfo[]): Map<string, ColInfo[]> {
  const by = new Map<string, ColInfo[]>();
  for (const c of cols) {
    const t = c.table_name;
    const arr = by.get(t) || [];
    arr.push(c);
    by.set(t, arr);
  }
  return by;
}

/** Elige una tabla que tenga "importe" + "cliente" (+fecha opcional) */
export function chooseTopCustomers(cols: ColInfo[]) {
  const by = groupByTable(cols);
  for (const [table, arr] of by) {
    const amount = arr.find(c => match(c.column_name, AMOUNT));
    const cust   = arr.find(c => match(c.column_name, CUSTOMER));
    const date   = arr.find(c => match(c.column_name, DATECOL));
    if (amount && cust) {
      return { table, amount: amount.column_name, customer: cust.column_name, date: date?.column_name };
    }
  }
  return null;
}

/** Elige una tabla que tenga "ventas" + "gastos" + "fecha" para agregados mensuales */
export function chooseSalesVsExpensesMonthly(cols: ColInfo[]) {
  const by = groupByTable(cols);
  for (const [table, arr] of by) {
    const sales = arr.find(
      c => match(c.column_name, AMOUNT) ||
           ["ventas","revenue","sales"].includes(norm(c.column_name))
    );
    const exp   = arr.find(c => match(c.column_name, EXPENSE));
    const date  = arr.find(c => match(c.column_name, DATECOL));
    if (sales && exp && date) {
      return { table, sales: sales.column_name, expenses: exp.column_name, date: date.column_name };
    }
  }
  return null;
}

/** Elige cualquier columna fecha para hacer series temporales cuando no hay términos fuertes */
export function chooseGenericTimeSeries(cols: ColInfo[]) {
  const by = groupByTable(cols);
  for (const [table, arr] of by) {
    const amount = arr.find(c => match(c.column_name, AMOUNT));
    const date   = arr.find(c => match(c.column_name, DATECOL));
    if (amount && date) {
      return { table, amount: amount.column_name, date: date.column_name };
    }
  }
  return null;
}
