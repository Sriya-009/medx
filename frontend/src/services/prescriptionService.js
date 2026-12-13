import { apiRequest } from "./api";
export const getPrescriptions = () => apiRequest("/api/prescriptions");
export const createPrescription = (payload) => apiRequest("/api/prescriptions", { method: "POST", body: JSON.stringify(payload) });
export const updatePrescription = (id, payload) => apiRequest(`/api/prescriptions/${id}`, { method: "PUT", body: JSON.stringify(payload) });
