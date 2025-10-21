import { useMemo, useState } from "react";
import logo from "./assets/solutions_logo.jpg";
import "./App.css";

import { useOrders } from "./hooks/useOrders";
import { arNumber } from "./utils/format";
import { acumularCostos, mapOrders } from "./utils/orders";
import { exportPedidosExcel } from "./services/exportExcel";
import { toCents } from "./utils/money";

function App() {
  // Fecha de hoy (YYYY-MM-DD) para inputs de rango
  const today = useMemo(() => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }, []);

  // Estados de filtros y parámetros
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [costPerProduct, setCostPerProduct] = useState(10974);
  const [commissionPct, setCommissionPct] = useState(8.8);
  const [costoDePublicidad, setCostoDePublicidad] = useState(0);
  const [showAdvertisingShippingWarning, setShowAdvertisingShippingWarning] =
    useState(true);

  // Datos crudos desde la API
  const { data, isLoading } = useOrders(from, to);
  const orders = data?.orders || [];

  // Pedidos enriquecidos con costos + comisiones (en centavos para exactitud)
  const ordersEnriquecidos = useMemo(
    () =>
      mapOrders(
        orders,
        Number(costPerProduct) || 0,
        Number(commissionPct) || 0
      ),
    [orders, costPerProduct, commissionPct]
  );

  // Subtotal (producto) del período (en pesos)
  const subtotalTotal = useMemo(
    () => orders.reduce((acc, o) => acc + Number(o.subtotal || 0), 0),
    [orders]
  );

  // Costos de producto (tu métrica actual)
  const totales = useMemo(
    () => acumularCostos(orders, Number(costPerProduct) || 0),
    [orders, costPerProduct]
  );

  // Totales derivados (en centavos → luego se muestra /100)
  const totalCommissionMPCents = useMemo(
    () =>
      ordersEnriquecidos.reduce(
        (acc, o) => acc + (o._commission_mp_cents || 0),
        0
      ),
    [ordersEnriquecidos]
  );
  const totalCommissionMP = (totalCommissionMPCents / 100).toFixed(2);

  const totalCommissionShippingCents = useMemo(
    () =>
      ordersEnriquecidos.reduce(
        (a, o) => a + (o._commission_shipping_cents || 0),
        0
      ),
    [ordersEnriquecidos]
  );

  const totalProfitCents = useMemo(
    () => ordersEnriquecidos.reduce((a, o) => a + (o._profit_cents || 0), 0),
    [ordersEnriquecidos]
  );

  const totalNetCents = useMemo(
    () => ordersEnriquecidos.reduce((a, o) => a + (o._net_total_cents || 0), 0),
    [ordersEnriquecidos]
  );

  // Suma de TOTAL (ingresos brutos cobrados)
  const totalBrutoPeriodo = useMemo(
    () => orders.reduce((acc, o) => acc + Number(o.total || 0), 0),
    [orders]
  );

  // Impuesto a Ingresos Brutos = 3% de los ingresos brutos
  const ingresosBrutosImpuesto = useMemo(
    () => (totalBrutoPeriodo * 0.03).toFixed(2),
    [totalBrutoPeriodo]
  );

  // Base de ingresos brutos (suma de TOTAL de todos los pedidos) en centavos
  const totalBrutoPeriodoCents = useMemo(
    () => orders.reduce((acc, o) => acc + toCents(o.total || 0), 0),
    [orders]
  );

  // Ingresos Brutos (3%) en centavos
  const ingresosBrutosImpuestoCents = useMemo(
    () => Math.round(totalBrutoPeriodoCents * 0.03),
    [totalBrutoPeriodoCents]
  );

  // Costo de publicidad en centavos
  const costoPublicidadCents = useMemo(
    () => Math.round((Number(costoDePublicidad) || 0) * 100),
    [costoDePublicidad]
  );

  // Ganancia real en centavos
  const realProfitCents = useMemo(
    () => totalProfitCents - costoPublicidadCents - ingresosBrutosImpuestoCents,
    [totalProfitCents, costoPublicidadCents, ingresosBrutosImpuestoCents]
  );

  // 6) Rentabilidad (%) = (ganancia real * 100) / ingresos brutos
  const rentabilidadRealPct = useMemo(() => {
    if (totalBrutoPeriodoCents <= 0) return 0;
    return (realProfitCents * 100) / totalBrutoPeriodoCents;
  }, [realProfitCents, totalBrutoPeriodoCents]);

  // Exportar a Excel (pasamos los pedidos enriquecidos y los totales)
  const descargarExcel = () =>
    exportPedidosExcel({
      orders: ordersEnriquecidos,
      from,
      to,
      unitCost: Number(costPerProduct) || 0,
      totales,
      subtotalTotal,
      totalCommissionMP,
      totalCommissionShipping: (totalCommissionShippingCents / 100).toFixed(2),
      totalNet: (totalNetCents / 100).toFixed(2),
      totalProfit: (totalProfitCents / 100).toFixed(2),
      totalBrutoPeriodo: (totalBrutoPeriodoCents / 100).toFixed(2),
      ingresosBrutosImpuesto: (ingresosBrutosImpuestoCents / 100).toFixed(2),
      realProfit: (realProfitCents / 100).toFixed(2),
      rentabilidadPct: rentabilidadRealPct, // ya es número (ej 41.13)
      costoPublicidad: Number(costoDePublicidad) || 0, // <-- NUEVO
    });

  // Pedidos con envío gratis (API flag o total-subtotal ~ 0)
  const freeShippingOrders = useMemo(
    () =>
      orders.filter((o) => {
        const flag = Boolean(o?.free_shipping_config?.cart_has_free_shipping);
        const total = Number(o?.total || 0);
        const subtotal = Number(o?.subtotal || 0);
        const envioCobrado = Math.max(total - subtotal, 0);
        return flag || envioCobrado < 0.005; // ~ 0 pesos
      }),
    [orders]
  );

  const freeShippingIDs = useMemo(
    () => freeShippingOrders.map((o) => o.number),
    [freeShippingOrders]
  );

  // Copiar IDs al portapapeles
  const copiarIDsFree = async () => {
    try {
      await navigator.clipboard.writeText(freeShippingIDs.join(", "));
      alert("IDs copiados");
    } catch {
      // fallback silencioso
    }
  };

  const handleDescargarExcel = () => {
    if (!costoDePublicidad || Number(costoDePublicidad) === 0) {
      const continuar = window.confirm(
        "El costo de publicidad es 0. ¿Desea continuar con la descarga del Excel?"
      );
      if (!continuar) return;
    }
    descargarExcel();
  };

  return (
    <div className="divAppContainer">
      {freeShippingOrders.length > 0 && showAdvertisingShippingWarning && (
        <div
          style={{
            background: "#FFF7D6",
            border: "1px solid #E6C200",
            color: "#4B3E00",
            padding: "8px 12px",
            borderRadius: 8,
            margin: "8px 0",
            maxWidth: 900,
          }}
        >
          <strong>⚠️ Envío gratis detectado:</strong>{" "}
          {freeShippingOrders.length} pedido(s). IDs:{" "}
          <strong style={{ fontFamily: "monospace", fontSize: 14 }}>
            {freeShippingIDs.join(", ")}
          </strong>
          <button
            onClick={copiarIDsFree}
            style={{
              marginLeft: 10,
              padding: "4px 8px",
              borderRadius: 6,
              border: "1px solid #E6C200",
              background: "#FFEFA3",
              cursor: "pointer",
            }}
            title="Copiar IDs"
          >
            Copiar IDs
          </button>
          <div style={{ fontSize: 12, marginTop: 4 }}>
            Nota: cuando el cliente tiene envío gratis, el costo real de la
            etiqueta no se está restando del profit (la API no lo provee).
          </div>
          <button
            onClick={() => setShowAdvertisingShippingWarning(false)}
            style={{
              cursor: "pointer",
              border: "none",
              background: "transparent",
              marginLeft: "90%",
            }}
          >
            Cerrar
          </button>
        </div>
      )}
      <div className="logoAndName">
        <h1>Pedidos Tienda Nube</h1>
        <img src={logo} alt="logo" />
      </div>

      <div style={{ display: "flex", gap: 20 }} className="divContenedorInfo">
        <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
          <input
            type="date"
            value={from}
            max={today}
            onChange={(e) => setFrom(e.target.value)}
          />
          <input
            type="date"
            value={to}
            max={today}
            onChange={(e) => setTo(e.target.value)}
          />
          <div className="costoProd">
            <input
              type="number"
              value={costPerProduct}
              onChange={(e) => setCostPerProduct(e.target.value)}
              placeholder="Costo por perfume"
            />
          </div>
          <div className="comisionMP">
            <input
              type="number"
              value={commissionPct}
              step="0.1"
              min="0"
              max="30"
              onChange={(e) => setCommissionPct(parseFloat(e.target.value))}
              placeholder="% Comisión MP"
              title="Porcentaje de comisión de Mercado Pago"
            />
          </div>
          <div className="costoPublicidad">
            <input
              type="number"
              value={costoDePublicidad}
              onChange={(e) => setCostoDePublicidad(parseFloat(e.target.value))}
              placeholder="Costo de Publicidad"
            />
          </div>
        </div>

        <div className="resumen">
          <h4>Facturacion: ${arNumber(totalBrutoPeriodo) || 0}</h4>
          <h4>Cantidad: {data?.totalOrders || 0}</h4>
          <h4>Subtotal: $ {arNumber(subtotalTotal)}</h4>
          <h4>Perfumes totales: {arNumber(totales.perfumes)}</h4>
          <h4>Combos: {arNumber(totales.combos)}</h4>
          <h4>Costo perfumes: $ {arNumber(totales.costoPerfumes)}</h4>
          <h4>Costo perfumeros: $ {arNumber(totales.costoPerfumero)}</h4>
          <h4>Costo producto total: $ {arNumber(totales.total)}</h4>
          <h4>
            Comisión MP total ({commissionPct}%): $
            {arNumber(Number(totalCommissionMP))}
          </h4>
          <h4>
            Comisión “del envío” total: $
            {arNumber(totalCommissionShippingCents / 100)}
          </h4>
          <h4>Neto total del período: $ {arNumber(totalNetCents / 100)}</h4>
          <h4>Profit total: $ {arNumber(totalProfitCents / 100)}</h4>
          <h4>
            Ingresos Brutos (3%): ${" "}
            {arNumber(ingresosBrutosImpuestoCents / 100)}
          </h4>
          <h4>Ganancia real: $ {arNumber(realProfitCents / 100)}</h4>
        </div>

        <button onClick={handleDescargarExcel}>Descargar Excel</button>
      </div>

      {isLoading ? (
        <p>Cargando…</p>
      ) : (
        <table border="1" cellPadding="6" style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th>ID</th>
              <th>Nº</th>
              <th>Cliente</th>
              <th>Email</th>
              <th>Total</th>
              <th>SubTotal</th>
              <th>Costo Producto</th>
              <th>Comisión</th>
            </tr>
          </thead>
          <tbody>
            {ordersEnriquecidos.map((o) => {
              const costoProd = o._costoProducto; // ya viene del mapper
              return (
                <tr key={o.id}>
                  <td>{o.id}</td>
                  <td>{o.number}</td>
                  <td>{o.contact_name}</td>
                  <td>{o.contact_email}</td>
                  <td>$ {arNumber(o.total)}</td>
                  <td>$ {arNumber(o.subtotal)}</td>
                  <td>$ {arNumber(costoProd)}</td>
                  <td>$ {arNumber(Number(o.commission_mp))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default App;
