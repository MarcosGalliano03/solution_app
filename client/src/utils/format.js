// utils/format.js
export const arNumber = (n) => Number(n || 0).toLocaleString("es-AR");

export const productsToText = (products = []) =>
  products.map((p) => `${p.name} x${p.quantity} @ ${p.price}`).join(" | ");
