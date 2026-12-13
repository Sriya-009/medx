import { apiRequest } from "./api";
export const getAppointments = () => apiRequest("/api/appointments");
export const createAppointment = (payload) => apiRequest("/api/appointments", { method: "POST", body: JSON.stringify(payload) });
export const updateAppointment = (id, payload) => apiRequest(`/api/appointments/${id}`, { method: "PUT", body: JSON.stringify(payload) });
export const cancelAppointment = (id) => apiRequest(`/api/appointments/${id}`, { method: "DELETE" });
