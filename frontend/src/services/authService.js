import { apiRequest } from "./api";

export const login = (payload) => apiRequest("/api/auth/login", { method: "POST", body: JSON.stringify(payload) });
export const signup = (payload) => apiRequest("/api/auth/signup", { method: "POST", body: JSON.stringify(payload) });
export const requestPasswordReset = (payload) => apiRequest("/api/auth/password-reset/request", { method: "POST", body: JSON.stringify(payload) });
export const verifyResetOtp = (payload) => apiRequest("/api/auth/password-reset/verify", { method: "POST", body: JSON.stringify(payload) });
export const resetPassword = (payload) => apiRequest("/api/auth/password-reset/confirm", { method: "POST", body: JSON.stringify(payload) });
