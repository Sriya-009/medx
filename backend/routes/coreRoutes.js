
const express = require("express");
const {
  verifyToken,
  authorizeRoles
} = require("../middleware/authMiddleware");

const upload = require("../middleware/uploadMiddleware");
const core = require("../controllers/coreController");
const pharmacy = require("../controllers/pharmacyController");

const router = express.Router();

// All routes in this file require authentication.
// Public routes such as registration, login, and health check
// should be registered separately in server.js.

// Authentication middleware
router.use(verifyToken);

// =====================================================
// Doctor Catalog & Profiles
// =====================================================

router.get("/doctors", core.listDoctors);
router.get("/doctors/:id", core.getDoctor);

router.get(
  "/doctor/profile",
  authorizeRoles("doctor"),
  core.getDoctorProfile
);

router.put(
  "/doctor/profile",
  authorizeRoles("doctor"),
  core.updateDoctorProfile
);

// =====================================================
// Doctor Availability
// =====================================================

router.get(
  "/doctor/availability",
  authorizeRoles("doctor"),
  core.listAvailability
);

router.post(
  "/doctor/availability",
  authorizeRoles("doctor"),
  core.createAvailability
);

router.put(
  "/doctor/availability/:id",
  authorizeRoles("doctor"),
  core.updateAvailability
);

router.delete(
  "/doctor/availability/:id",
  authorizeRoles("doctor"),
  core.deleteAvailability
);

// =====================================================
// Appointments
// =====================================================

router.get("/appointments", core.listAppointments);

router.post(
  "/appointments",
  authorizeRoles("patient"),
  core.createAppointment
);

router.get("/appointments/:id", core.getAppointment);
router.put("/appointments/:id", core.updateAppointment);
router.delete("/appointments/:id", core.deleteAppointment);

// =====================================================
// Medical Records
// =====================================================

router.get("/medical-records", core.listRecords);

router.post(
  "/medical-records",
  authorizeRoles("doctor"),
  core.createRecord
);

router.put(
  "/medical-records/:id",
  authorizeRoles("doctor"),
  core.updateRecord
);

// =====================================================
// Virtual Consultations & WebRTC
// =====================================================

router.post(
  "/consultations/request",
  authorizeRoles("patient"),
  core.requestConsultation
);

router.post(
  "/consultations",
  authorizeRoles("doctor"),
  core.createConsultation
);

router.patch(
  "/consultations/:id/accept",
  authorizeRoles("doctor"),
  core.acceptConsultation
);

router.patch(
  "/consultations/:id/reject",
  authorizeRoles("doctor"),
  core.rejectConsultation
);

router.get("/consultations", core.listConsultations);
router.put("/consultations/:id", core.updateConsultation);

router.post(
  "/consultations/:id/messages",
  core.sendConsultationMessage
);

router.get(
  "/consultations/:id/messages",
  core.listConsultationMessages
);

router.post(
  "/consultations/:id/signal",
  core.sendConsultationSignal
);

router.get(
  "/consultations/:id/signal",
  core.getConsultationSignals
);

// =====================================================
// Medical Document Management
// =====================================================

router.get("/files", core.listFiles);

router.post(
  "/files/upload",
  upload.single("file"),
  core.uploadMedicalFile
);

router.post("/files/metadata", core.createFileMetadata);

router.get(
  "/files/:id/download",
  core.downloadMedicalFile
);

router.delete("/files/:id", core.deleteMedicalFile);

// =====================================================
// Prescriptions
// =====================================================

router.get("/prescriptions", pharmacy.listPrescriptions);

router.post(
  "/prescriptions",
  authorizeRoles("doctor"),
  pharmacy.createPrescription
);

router.put(
  "/prescriptions/:id",
  authorizeRoles("doctor", "pharmacist"),
  pharmacy.updatePrescription
);

// =====================================================
// Inventory & Medicines
// =====================================================

router.get("/inventory", pharmacy.listInventory);

router.post(
  "/medicines",
  authorizeRoles("admin", "pharmacist"),
  pharmacy.createMedicine
);

router.put(
  "/inventory/:id",
  authorizeRoles("admin", "pharmacist"),
  pharmacy.updateInventory
);

// =====================================================
// Orders
// =====================================================

router.get("/orders", pharmacy.listOrders);

router.post(
  "/orders",
  authorizeRoles("patient"),
  pharmacy.createOrder
);

router.put(
  "/orders/:id",
  authorizeRoles("admin", "pharmacist", "patient"),
  pharmacy.updateOrder
);

// =====================================================
// Invoices & Payments
// =====================================================

router.get(
  "/invoices",
  authorizeRoles("patient", "admin"),
  pharmacy.listInvoices
);

router.post(
  "/payments/mock",
  authorizeRoles("patient"),
  pharmacy.mockPayment
);

router.post(
  "/payments/process",
  authorizeRoles("patient"),
  pharmacy.mockPayment
);

// =====================================================
// Pharmacist Profile & Transactions
// =====================================================

router.get(
  "/pharmacist/profile",
  authorizeRoles("pharmacist"),
  pharmacy.getPharmacistProfile
);

router.put(
  "/pharmacist/profile",
  authorizeRoles("pharmacist"),
  pharmacy.updatePharmacistProfile
);

router.get(
  "/pharmacist/transactions",
  authorizeRoles("pharmacist", "admin"),
  pharmacy.listTransactions
);

// =====================================================
// Notifications
// =====================================================

router.get("/notifications", core.listNotifications);

router.patch(
  "/notifications/read-all",
  core.markAllNotifications
);

router.patch(
  "/notifications/:id/read",
  core.markNotification
);

// =====================================================
// Admin Dashboard & Audit Logs
// =====================================================

router.get(
  "/admin/dashboard",
  authorizeRoles("admin"),
  core.dashboard
);

router.get(
  "/admin/audit-logs",
  authorizeRoles("admin"),
  core.listAuditLogs
);

module.exports = router;
