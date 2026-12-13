import { apiRequest } from "./api";

export const getUsers = () => apiRequest("/api/admin/users");
export const getDashboard = () => apiRequest("/api/admin/dashboard");
export const getPendingRequests = () => apiRequest("/api/admin/pending-requests");
export const approveUser = (id) => apiRequest(`/api/admin/users/${id}/approve`, { method: "PATCH" });
export const rejectUser = (id, reason) => apiRequest(`/api/admin/users/${id}/reject`, { method: "PATCH", body: JSON.stringify({ reason }) });
export const updateUser = (id, payload) => apiRequest(`/api/admin/users/${id}`, { method: "PUT", body: JSON.stringify(payload) });
export const setUserStatus = (id, status) => apiRequest(`/api/admin/users/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
export const deleteUser = (id) => apiRequest(`/api/admin/users/${id}`, { method: "DELETE" });
export const getAdminAuditLogs = () => apiRequest("/api/admin/audit-logs");
export const getAdminAppointments = () => apiRequest("/api/admin/appointments");
export const getAdminOrders = () => apiRequest("/api/admin/orders");
