import { apiRequest } from "./api";
export const getDoctors = (specialization = "") => apiRequest(`/api/doctors${specialization ? `?specialization=${encodeURIComponent(specialization)}` : ""}`);
export const getDoctor = (id) => apiRequest(`/api/doctors/${id}`);
