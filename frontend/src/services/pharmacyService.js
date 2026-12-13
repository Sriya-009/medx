import { apiRequest } from "./api";

export const getInventory = () => apiRequest("/api/inventory");
export const addMedicine = (payload) => apiRequest("/api/medicines", { method: "POST", body: JSON.stringify(payload) });
export const updateInventory = (id, payload) => apiRequest(`/api/inventory/${id}`, { method: "PUT", body: JSON.stringify(payload) });
export const getOrders = () => apiRequest("/api/orders");
export const createOrder = (payload) => apiRequest("/api/orders", { method: "POST", body: JSON.stringify(payload) });
export const updateOrder = (id, payload) => apiRequest(`/api/orders/${id}`, { method: "PUT", body: JSON.stringify(payload) });
export const getInvoices = () => apiRequest("/api/invoices");
export const mockPayment = (payload) => apiRequest("/api/payments/mock", { method: "POST", body: JSON.stringify(payload) });
export const processPayment = (payload) => apiRequest("/api/payments/process", { method: "POST", body: JSON.stringify(payload) });
