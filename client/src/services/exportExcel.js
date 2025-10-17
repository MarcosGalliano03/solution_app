import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import { calcularCostoPedido } from "../utils/orders";

export async function exportPedidosExcel({
  orders = [],
  from,
  to,
  unitCost,
  totales,
  subtotalTotal,
  totalCommissionMP,
  totalCommissionShipping,
  totalNet,
  totalProfit,
  totalBrutoPeriodo,
  ingresosBrutosImpuesto,
  realProfit,
  rentabilidadPct,
  costoPublicidad = 0, // <-- NUEVO
  templatePath = "/template_reporte_tienda_nube.xlsx",
}) {
  const resp = await fetch(templatePath);
  const ab = await resp.arrayBuffer();

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(ab);

  const wsResumen = wb.getWorksheet("Resumen");
  const wsPedidos = wb.getWorksheet("Pedidos");

  // --- RESUMEN (fila 2) ---
  const r = wsResumen.getRow(2);

  // Valores numéricos (usar Number para evitar strings)
  const vTotalBruto = Number(totalBrutoPeriodo || 0);
  const vCostosProd = Number(totales?.total || 0);
  const vPubli = Number(costoPublicidad || 0); // <-- usar el costo real
  const vIIBB = Number(ingresosBrutosImpuesto || 0);
  const vRealProfit = Number(realProfit || 0);
  const vPerfumes = Number(totales?.perfumes || 0);
  const vCombos = Number(totales?.combos || 0);
  const vPerfumero = Number(totales?.costoPerfumero || 0);
  const vComision = Number(totalCommissionMP || 0);
  const vComiEnvio = Number(totalCommissionShipping || 0);
  const vNetoTotal = Number(totalNet || 0);

  // Escribir
  r.getCell(1).value = vTotalBruto;
  r.getCell(2).value = vCostosProd;
  r.getCell(3).value = vPubli; // <-- ya no es 0 hardcodeado
  r.getCell(4).value = vIIBB;
  r.getCell(5).value = vRealProfit;
  r.getCell(6).value = rentabilidadPct; // fracción (0.15 = 15%)
  r.getCell(7).value = vPerfumes;
  r.getCell(8).value = vCombos;
  r.getCell(9).value = vPerfumero;
  r.getCell(10).value = vComision;
  r.getCell(11).value = vComiEnvio;
  r.getCell(12).value = vNetoTotal;
  r.commit();

  // Formatos (miles/decimales) — Excel los muestra según tu región
  const moneyFmt = "#,##0"; // o '#,##0.00' si usás decimales
  wsResumen.getCell("A2").numFmt = moneyFmt;
  wsResumen.getCell("B2").numFmt = moneyFmt;
  wsResumen.getCell("C2").numFmt = moneyFmt; // costo publicidad visible
  wsResumen.getCell("D2").numFmt = moneyFmt;
  wsResumen.getCell("E2").numFmt = moneyFmt;
  wsResumen.getCell("F2").numFmt = "0.0%"; // 1 decimal en porcentaje
  wsResumen.getCell("G2").numFmt = "0";
  wsResumen.getCell("H2").numFmt = "0";
  wsResumen.getCell("I2").numFmt = moneyFmt;
  wsResumen.getCell("J2").numFmt = moneyFmt;
  wsResumen.getCell("K2").numFmt = moneyFmt;
  wsResumen.getCell("L2").numFmt = moneyFmt;

  // --- PERÍODO (fila 4) ---
  const rPeriodo = wsResumen.getRow(4);

  // Guardar como fecha real si es parseable; si no, dejar el string
  const parseFecha = (v) => {
    const d = new Date(v);
    return isNaN(d) ? (v || "") : d;
    // Tip: si from/to ya vienen como Date, ExcelJS los toma directo
  };

  rPeriodo.getCell(1).value = "Desde";
  rPeriodo.getCell(2).value = parseFecha(from);
  rPeriodo.getCell(3).value = "Hasta";
  rPeriodo.getCell(4).value = parseFecha(to);
  rPeriodo.commit();

  // Formato de fecha (dd/mm/aaaa)
  const dateFmt = "dd/mm/yyyy";
  wsResumen.getCell("B4").numFmt = dateFmt;
  wsResumen.getCell("D4").numFmt = dateFmt;

  // --- PEDIDOS ---
  const startRow = 2;
  orders.forEach((o, i) => {
    const c = calcularCostoPedido(o, unitCost);
    const subtotal = Number(o.subtotal || 0);
    const total = Number(o.total || 0);
    const envio = Math.max(total - subtotal, 0);

    const commissionPasarela = Number(o.commission_mp || 0);
    const commissionEnvio = Number(o.commission_shipping || 0);
    const netoTotal = Number(o.net_total || 0);
    const profit = Number(o.profit || 0);
    const margenFrac = Number(o.margin_pct || 0) / 100;

    const row = wsPedidos.getRow(startRow + i);
    row.getCell(1).value = o.id;
    row.getCell(2).value = o.number;
    row.getCell(3).value = o.created_at || "";
    row.getCell(4).value = o.contact_name || "";
    row.getCell(5).value = o.contact_email || "";
    row.getCell(6).value = (o.gateway || "").toLowerCase();
    row.getCell(7).value = o.payment_details?.method || "";
    row.getCell(8).value = o.payment_details?.installments || 0;
    row.getCell(9).value = subtotal;
    row.getCell(10).value = envio;
    row.getCell(11).value = total;
    row.getCell(12).value = Number(c.costoProductoTotal || 0);
    row.getCell(13).value = commissionPasarela;
    row.getCell(14).value = commissionEnvio;
    row.getCell(15).value = netoTotal;
    row.getCell(16).value = profit;
    row.getCell(17).value = margenFrac;
    row.commit();

    // formatos en la fila (moneda / %)
    row.getCell(9).numFmt = moneyFmt;
    row.getCell(10).numFmt = moneyFmt;
    row.getCell(11).numFmt = moneyFmt;
    row.getCell(12).numFmt = moneyFmt;
    row.getCell(13).numFmt = moneyFmt;
    row.getCell(14).numFmt = moneyFmt;
    row.getCell(15).numFmt = moneyFmt;
    row.getCell(16).numFmt = moneyFmt;
    row.getCell(17).numFmt = "0.0%"; // 1 decimal
  });

  const buffer = await wb.xlsx.writeBuffer();
  saveAs(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `reporte_solution_${from}_a_${to}.xlsx`
  );
}
