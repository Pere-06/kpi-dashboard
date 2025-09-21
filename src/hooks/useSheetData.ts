// src/hooks/useSheetData.ts
import { useEffect, useState } from "react";

type VentasRow = {
  fecha?: string | Date | null;
  canal?: string | null;
  ventas?: number | null;
  gastos?: number | null;
  mes?: string | null;
};
type ClientesRow = { fecha?: string | Date | null };
type SerieBarPoint = { mes: string; ventas: number; gastos: number };
type Kpis = {
  ventasMes: number;
  deltaVentas: number;
  nuevosMes: number;
  deltaNuevos: number;
  ticketMedio: number;
  deltaTicket: number;
};
type Return = {
  ventas: VentasRow[];
  clientes: ClientesRow[];
  serieBar: SerieBarPoint[];
  kpis: Kpis | null;
  loading: boolean;
  err: Error | string | null;
};

const ym = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

const safeJSON = <T,>(txt: string): T | null => {
  try {
    return JSON.parse(txt) as T;
  } catch {
    return null;
  }
};

export function useSheetData(): Return {
  const [state, setState] = useState<Return>({
    ventas: [],
    clientes: [],
    serieBar: [],
    kpis: null,
    loading: true,
    err: null,
  });

  useEffect(() => {
    const ventasUrl = import.meta.env.VITE_VENTAS_URL as string | undefined;
    const clientesUrl = import.meta.env.VITE_CLIENTES_URL as string | undefined;

    // Si no hay URLs, no hacemos fetch (evita <!doctype ...> y el error JSON)
    if (!ventasUrl || !clientesUrl) {
      setState((s) => ({
        ...s,
        loading: false,
        err: null,
        ventas: [],
        clientes: [],
        serieBar: [],
        kpis: null,
      }));
      return;
    }

    let off = false;
    (async () => {
      try {
        const [rv, rc] = await Promise.all([fetch(ventasUrl), fetch(clientesUrl)]);
        const ventasRaw = safeJSON<any[]>(await rv.text());
        const clientesRaw = safeJSON<any[]>(await rc.text());
        if (!ventasRaw || !clientesRaw) throw new Error("Bad JSON in ventas/clientes URL");

        const ventas: VentasRow[] = ventasRaw.map((v) => {
          const fecha = v.fecha ? new Date(v.fecha) : null;
          const mes = fecha ? ym(fecha) : v.mes ?? null;
          return { ...v, fecha, mes };
        });

        const clientes: ClientesRow[] = clientesRaw.map((c) => ({
          ...c,
          fecha: c.fecha ? new Date(c.fecha) : null,
        }));

        const by = new Map<string, { ventas: number; gastos: number }>();
        for (const r of ventas) {
          if (!r?.mes) continue;
          const x = by.get(r.mes) || { ventas: 0, gastos: 0 };
          x.ventas += Number(r.ventas || 0);
          x.gastos += Number(r.gastos || 0);
          by.set(r.mes, x);
        }
        const serieBar: SerieBarPoint[] = Array.from(by.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([mes, v]) => ({ mes, ventas: v.ventas, gastos: v.gastos }));

        const last = serieBar.at(-1);
        const prev = serieBar.at(-2);
        const ventasMes = last?.ventas ?? 0;
        const deltaVentas = prev ? ((ventasMes - prev.ventas) / (prev.ventas || 1)) * 100 : 0;
        const nuevosMes = clientes.filter((c) => c.fecha && ym(c.fecha as Date) === last?.mes).length;
        const prevNuevos = clientes.filter((c) => c.fecha && ym(c.fecha as Date) === prev?.mes).length;
        const deltaNuevos = prev ? ((nuevosMes - prevNuevos) / (prevNuevos || 1)) * 100 : 0;
        const ticketMedio = ventasMes / Math.max(1, nuevosMes);

        if (!off) {
          setState({
            ventas,
            clientes,
            serieBar,
            kpis: { ventasMes, deltaVentas, nuevosMes, deltaNuevos, ticketMedio, deltaTicket: 0 },
            loading: false,
            err: null,
          });
        }
      } catch (e: any) {
        if (!off) {
          setState((s) => ({
            ...s,
            loading: false,
            err: e?.message || String(e),
            ventas: [],
            clientes: [],
            serieBar: [],
            kpis: null,
          }));
        }
      }
    })();

    return () => {
      off = true;
    };
  }, []);

  return state;
}
