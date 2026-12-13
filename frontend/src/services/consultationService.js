import { apiRequest } from "./api";

export const getConsultations = () => apiRequest("/api/consultations");
export const requestConsultation = (payload) => apiRequest("/api/consultations/request", { method: "POST", body: JSON.stringify(payload) });
export const createConsultation = (payload) => apiRequest("/api/consultations", { method: "POST", body: JSON.stringify(payload) });
export const acceptConsultation = (id) => apiRequest(`/api/consultations/${id}/accept`, { method: "PATCH" });
export const rejectConsultation = (id) => apiRequest(`/api/consultations/${id}/reject`, { method: "PATCH" });
export const updateConsultation = (id, payload) => apiRequest(`/api/consultations/${id}`, { method: "PUT", body: JSON.stringify(payload) });
export const getConsultationMessages = (id) => apiRequest(`/api/consultations/${id}/messages`);
export const sendConsultationMessage = (id, message) => apiRequest(`/api/consultations/${id}/messages`, { method: "POST", body: JSON.stringify({ message }) });
export const sendConsultationSignal = (id, signal_type, signal_data) => apiRequest(`/api/consultations/${id}/signal`, { method: "POST", body: JSON.stringify({ signal_type, signal_data }) });
export const getConsultationSignals = (id, sinceId = 0) => apiRequest(`/api/consultations/${id}/signal?since_id=${sinceId}`);

