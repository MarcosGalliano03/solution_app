// server.js
import express from "express";
import cors from "cors";
import fetch from "node-fetch";
import "dotenv/config";

const app = express();
app.use(cors());
app.use(express.json());

// ---------- Helpers de fechas (zona horaria AR -03:00) ----------
function addDays(dateStr, days) {
  const d = new Date(dateStr + "T00:00:00-03:00");
  d.setDate(d.getDate() + days);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

// boundaries half-open [start, end)
function arRangeStart(from) {
  return new Date(`${from}T00:00:00-03:00`).getTime();
}
function arRangeEnd(toInclusive) {
  const toNext = addDays(String(toInclusive), 1);
  return new Date(`${toNext}T00:00:00-03:00`).getTime();
}

// Normaliza/parsea created_at de la API a epoch ms (acepta formatos con y sin zona)
function toEpochMsAR(isoLike) {
  // Si viene con "Z" u offset, Date lo interpreta bien.
  // Si viniera sin zona, igualmente compararemos en epoch (UTC) contra límites ya puestos con -03:00.
  return new Date(isoLike).getTime();
}

app.get("/api/orders", async (req, res) => {
  try {
    const {
      from,
      to,
      status = "paid",
      per_page = 200,
      page = 1,
      fields = "",      // ej: "id,number,total,created_at,paid_at"
      include_fulfillments = "1", // NUEVO: para poder activar/desactivar fácil
    } = req.query;

    const base = `https://api.tiendanube.com/v1/${process.env.TN_STORE_ID}/orders`;
    const url = new URL(base);

    if (from) url.searchParams.set("created_at_min", `${from}T00:00:00-03:00`);
    if (to) {
      const toNext = addDays(String(to), 1);
      url.searchParams.set("created_at_max", `${toNext}T00:00:00-03:00`);
    }

    url.searchParams.set("payment_status", String(status));
    url.searchParams.set("per_page", String(per_page));
    url.searchParams.set("page", String(page));
    if (fields) url.searchParams.set("fields", String(fields));

    // >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
    // CLAVE: agregamos los fulfillments embebidos en la order
    if (include_fulfillments === "1") {
      url.searchParams.set("aggregates", "fulfillment_orders");
    }
    // <<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<

    const r = await fetch(url.toString(), {
      headers: {
        Authentication: `bearer ${process.env.TN_TOKEN}`,
        "User-Agent": process.env.TN_USER_AGENT,
        Accept: "application/json",
      },
    });

    if (!r.ok) {
      const text = await r.text().catch(() => "");
      return res.status(r.status).json({
        error: "TN fetch failed",
        status: r.status,
        details: text,
        requested: url.toString(),
      });
    }

    const apiData = await r.json();

    // ---------- Filtro server-side estricto por created_at en AR ----------
    let filtered = apiData;
    if (from && to) {
      const start = arRangeStart(String(from));
      const end = arRangeEnd(String(to));
      filtered = (Array.isArray(apiData) ? apiData : []).filter((o) => {
        const createdAt =
          o.created_at ||
          o.created_at_iso ||
          o.created_at_utc ||
          o.created_at_date ||
          o.created_at_time ||
          "";
        const t = toEpochMsAR(createdAt);
        return Number.isFinite(t) && t >= start && t < end;
      });
    }

    // ====== EXTRA: mapear costo real de envío por pedido usando fulfillments ======
    // merchant_cost = lo que te cobra el carrier (costo real del envío)
    function toCents(n) {
      const s = typeof n === "string" ? n.replace(/[^\d.-]/g, "") : String(n ?? 0);
      const [i, d = ""] = s.split(".");
      const cents = parseInt(i || "0", 10) * 100 + parseInt((d + "00").slice(0, 2), 10);
      return Number.isNaN(cents) ? 0 : cents;
    }

    const enriched = filtered.map((o) => {
      // sumamos merchant_cost de todos los fulfillments (por si hay múltiples envíos)
      let shipping_cost_cents = 0;

      if (Array.isArray(o.fulfillments)) {
        o.fulfillments.forEach((f) => {
          const mc = f?.shipping?.merchant_cost?.value; // Money.value
          if (mc != null) shipping_cost_cents += toCents(mc);
        });
      }

      // Para info/debug también traigo el "consumer_original_cost" si el shipping fue gratis
      // (sirve para ver cuánto habría pagado el cliente)
      let consumer_original_cost_cents = 0;
      if (Array.isArray(o.fulfillments)) {
        o.fulfillments.forEach((f) => {
          const foc = f?.shipping?.extras?.free_shipping_info?.consumer_original_cost?.value;
          if (foc != null) consumer_original_cost_cents += toCents(foc);
        });
      }

      // Si no vino merchant_cost (envío manual/no integrado), podés fallbackear a lo cobrado:
      // const subtotalC = toCents(o.subtotal || 0);
      // const totalC = toCents(o.total || 0);
      // const cobradoCents = Math.max(totalC - subtotalC, 0);
      // if (!shipping_cost_cents) shipping_cost_cents = cobradoCents;

      return {
        ...o,
        _fulfillment_shipping_cost_cents: shipping_cost_cents,
        _fulfillment_shipping_cost: (shipping_cost_cents / 100).toFixed(2),
        _fulfillment_consumer_original_shipping_cents: consumer_original_cost_cents,
        _fulfillment_consumer_original_shipping: (consumer_original_cost_cents / 100).toFixed(2),
      };
    });
    // ===============================================================================

    const totalOrdersHeader =
      Number(r.headers.get("X-Total-Count")) ||
      (Array.isArray(apiData) ? apiData.length : 0);

    const totalOrders = enriched.length;
    const pages = Math.ceil(totalOrders / Number(per_page));

    const firstCreated = enriched.length > 0 ? enriched[0].created_at || "" : null;
    const lastCreated =
      enriched.length > 0 ? enriched[enriched.length - 1].created_at || "" : null;

    res.json({
      orders: enriched,    // <<< devolvemos la lista ya con el costo real de envío
      totalOrders,
      pages,
      per_page: Number(per_page),
      currentPage: Number(page),
      debug: {
        requested: url.toString(),
        api_count: Array.isArray(apiData) ? apiData.length : 0,
        header_total: totalOrdersHeader,
        firstCreated,
        lastCreated,
        server_range: { from, to },
      },
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "TN fetch failed" });
  }
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`API lista en http://localhost:${PORT}`);
});
