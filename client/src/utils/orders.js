// utils/orders.js
import { toCents, fromCents, pctOfCents } from "./money";

export const PERFUMERO_COST = 849;

export function detectarCantidadPerfumes(name) {
  if (!name) return null;
  const m = String(name || "")
    .toLowerCase()
    .match(/(\d+)\s*perfume/);
  return m ? parseInt(m[1], 10) : null;
}

export function esCombo(name) {
  return /\bcombo\b/i.test(name || "");
}

export function perfumesPorItem(productName) {
  const n = detectarCantidadPerfumes(productName);
  if (n) return n;
  if (esCombo(productName)) return 2; // default si dice "Combo" y no aclara cantidad
  return 1;
}

/** Calcula costos para **un pedido** dado un costo unitario por perfume */
export function calcularCostoPedido(order, unitCost) {
  let perfumes = 0;
  let combos = 0;

  (order?.products || []).forEach((p) => {
    const qty = Number(p.quantity || 1);
    const cantPerfumes = perfumesPorItem(p.name) * qty;
    perfumes += cantPerfumes;
    if (esCombo(p.name)) combos += qty;
  });

  const costoPerfumes = perfumes * (Number(unitCost) || 0);
  const costoPerfumero = combos * PERFUMERO_COST;
  const costoProductoTotal = costoPerfumes + costoPerfumero;

  return {
    perfumes,
    combos,
    costoPerfumes,
    costoPerfumero,
    costoProductoTotal,
  };
}

/** Agrega costos totales para un arreglo de pedidos */
export function acumularCostos(orders = [], unitCost) {
  let perfumes = 0,
    combos = 0,
    costoPerfumes = 0,
    costoPerfumero = 0,
    total = 0;

  orders.forEach((o) => {
    const c = calcularCostoPedido(o, unitCost);
    perfumes += c.perfumes;
    combos += c.combos;
    costoPerfumes += c.costoPerfumes;
    costoPerfumero += c.costoPerfumero;
    total += c.costoProductoTotal;
  });

  return { perfumes, combos, costoPerfumes, costoPerfumero, total };
}

/* =========================
   COMISIONES POR PASARELA
   ========================= */

/**
 * Devuelve el % de comisión aplicable al pedido según gateway y payment_details.
 * - Mercado Pago: usa mpDefaultPct (tu input en UI)
 * - Pago Nube:
 *   - wire_transfer => 1.2%
 *   - credit_card installments === 1 => 5.2%
 *   - credit_card installments > 1 => 14.17%
 * - Otros: 0%
 */
function getCommissionPctForOrder(order, mpDefaultPct = 8.8) {
  const gw = String(order?.gateway || "").toLowerCase();

  if (gw === "mercado-pago") {
    return Number(mpDefaultPct) || 0;
  }

  if (gw === "pago-nube") {
    const method = String(order?.payment_details?.method || "").toLowerCase();
    const installments = Number(order?.payment_details?.installments || 0);

    if (method === "wire_transfer") return 1.2; // transferencia / depósito
    if (method === "credit_card") {
      if (installments > 1) return 13.04; // tarjeta CON cuotas (1-3 => igual %)
      return 5.06; // tarjeta SIN cuotas
    }
    return 0;
  }

  return 0;
}

/**
 * Enriquecer pedido con:
 * - Costos de producto
 * - Comisión de la pasarela (sobre TOTAL), desglose “del envío”
 * - Netos, Profit y Margen
 * Asumimos Cs = S (el costo real del envío es exactamente total - subtotal).
 */
export function enriquecerPedido(order, unitCost, commissionPct = 0) {
  const c = calcularCostoPedido(order, unitCost);

  const P_cents = toCents(order?.subtotal || 0); // producto
  const T_cents = toCents(order?.total || 0); // total
  const S_cents = Math.max(T_cents - P_cents, 0); // envío cobrado (y costo real Cs)

  const pct = Number(commissionPct) || 0;

  // Comisión sobre TOTAL (producto + envío) y desglose “del envío”
  const commission_total_cents = pct > 0 ? pctOfCents(T_cents, pct) : 0;
  const commission_shipping_cents = pct > 0 ? pctOfCents(S_cents, pct) : 0;

  // Netos informativos
  const net_total_cents = T_cents - commission_total_cents;
  const net_product_cents = P_cents - (pct > 0 ? pctOfCents(P_cents, pct) : 0);
  const net_shipping_cents = S_cents - commission_shipping_cents;

  const costoProductoCents = toCents(c.costoProductoTotal);

  // Profit con Cs = S
  const profit_cents = net_total_cents - costoProductoCents - S_cents;
  const margin_pct = T_cents > 0 ? (profit_cents / T_cents) * 100 : 0;

  return {
    ...order,

    // Costos del producto
    _perfumes: c.perfumes,
    _combos: c.combos,
    _costoProducto: c.costoProductoTotal,
    _costoProducto_cents: costoProductoCents,

    // Envío (S = Cs)
    _shipping_amount_cents: S_cents,
    shipping_amount: fromCents(S_cents),

    // Comisión de la pasarela (mantenemos nombres para compatibilidad con tu UI)
    _commission_mp_cents: commission_total_cents,
    commission_mp: fromCents(commission_total_cents),

    // “Mordida” específica del envío
    _commission_shipping_cents: commission_shipping_cents,
    commission_shipping: fromCents(commission_shipping_cents),

    // Netos
    _net_total_cents: net_total_cents,
    net_total: fromCents(net_total_cents),
    _net_product_cents: net_product_cents,
    net_product: fromCents(net_product_cents),
    _net_shipping_cents: net_shipping_cents,
    net_shipping: fromCents(net_shipping_cents),

    // Ganancia y margen
    _profit_cents: profit_cents,
    profit: fromCents(profit_cents),
    margin_pct: Number(margin_pct.toFixed(2)),
  };
}

/**
 * Mapea los pedidos aplicando el % correcto por pedido.
 * - Para MP usa el % que venga como 3er argumento (tu input).
 * - Para Pago Nube, decide según payment_details (wire_transfer / credit_card / installments).
 */
export function mapOrders(orders = [], unitCost, mpCommissionPct = 8.8) {
  return orders.map((o) => {
    const pct = getCommissionPctForOrder(o, mpCommissionPct);
    return enriquecerPedido(o, unitCost, pct);
    // Nota: si querés exponer el % aplicado en la fila:
    // return { ...enriquecerPedido(o, unitCost, pct), _applied_commission_pct: pct };
  });
}

/* ======= (Opcional) versión vieja específica de MP, no se usa ya ======= */
/** Mantengo por compatibilidad si en algún lado lo llamabas directo */
export function calcularComisionMP(order, pct = 8.8) {
  const gateway = (order?.gateway || "").toLowerCase();
  if (gateway !== "mercado-pago")
    return { commission_mp_cents: 0, commission_mp: "0.00" };

  const totalCents = toCents(order?.total || 0);
  const commissionCents = pctOfCents(totalCents, Number(pct) || 0);
  return {
    commission_mp_cents: commissionCents,
    commission_mp: fromCents(commissionCents),
  };
}
