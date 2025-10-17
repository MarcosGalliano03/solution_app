import axios from "axios";
export const api = axios.create({ baseURL: "http://localhost:4000" });
export const getOrders = (from, to) =>
  api.get("/api/orders", { params: { from, to } }).then((r) => r.data);
