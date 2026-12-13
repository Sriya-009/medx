import { apiRequest, API_BASE_URL, TOKEN_KEY } from "./api";

export const getFiles = () => apiRequest("/api/files");

export const uploadFile = (file, patientId) => {
  const formData = new FormData();
  formData.append("file", file);
  if (patientId) formData.append("patient_id", patientId);
  return apiRequest("/api/files/upload", { method: "POST", body: formData });
};

export const deleteFile = (id) => apiRequest(`/api/files/${id}`, { method: "DELETE" });

export const downloadFileBlob = async (id, fileName) => {
  const token = localStorage.getItem(TOKEN_KEY);
  const response = await fetch(`${API_BASE_URL}/api/files/${id}/download`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });

  if (!response.ok) {
    throw new Error("Failed to download file");
  }

  const blob = await response.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName || `file-${id}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
};

