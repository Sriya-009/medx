const express = require("express");
const {
  getPendingRequests,
  approveRequest,
  rejectRequest,
  getAllUsers,
  updateUser,
  getAdminDashboardStats,
  getAdminAppointments,
  getAdminOrders
} = require("../controllers/adminController");
const { verifyToken, authorizeRoles } = require("../middleware/authMiddleware");
const db = require("../config/db");

const router = express.Router();

router.use(verifyToken);
router.use(authorizeRoles("admin"));

// Statistics & monitoring
router.get("/dashboard", getAdminDashboardStats);
router.get("/appointments", getAdminAppointments);
router.get("/orders", getAdminOrders);

// Pending requests
router.get("/pending-requests", getPendingRequests);
router.post("/approve-request", approveRequest);
router.patch("/users/:id/approve", (req, res, next) => {
  req.body = req.body || {};
  req.body.userId = req.params.id;
  return approveRequest(req, res, next);
});
router.post("/reject-request", rejectRequest);
router.patch("/users/:id/reject", (req, res, next) => {
  req.body = req.body || {};
  req.body.userId = req.params.id;
  return rejectRequest(req, res, next);
});

// User management
router.get("/users", getAllUsers);

router.get("/users/:id", async (req, res, next) => {
  try {
    const [rows] = await db.query(
      "SELECT id, name, email, role, phone, approval_status, status, created_at FROM users WHERE id = ?",
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ message: "User not found" });
    return res.json({ data: rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.put("/users/:id", updateUser);

router.patch("/users/:id/status", async (req, res, next) => {
  try {
    const status = String(req.body.status || "").toLowerCase();
    if (!["active", "inactive"].includes(status)) {
      return res.status(400).json({ message: "Status must be active or inactive" });
    }
    const [result] = await db.query("UPDATE users SET status = ? WHERE id = ?", [status, req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ message: "User not found" });
    return res.json({ message: `User status set to ${status}` });
  } catch (error) {
    return next(error);
  }
});

router.delete("/users/:id", async (req, res, next) => {
  try {
    const [result] = await db.query("DELETE FROM users WHERE id = ? AND role <> 'admin'", [req.params.id]);
    if (!result.affectedRows) {
      return res.status(404).json({ message: "User not found or admin cannot be deleted" });
    }
    return res.json({ message: "User deleted successfully" });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
