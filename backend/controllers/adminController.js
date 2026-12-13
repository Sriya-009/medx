const db = require("../config/db");
const { sendAccountApprovalStatusEmail } = require("../utils/emailService");

// Helper to log audit actions
const logAudit = async (adminUserId, action, entityType, entityId, details = {}) => {
  try {
    await db.query(
      "INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?)",
      [adminUserId || null, action, entityType, entityId || null, JSON.stringify(details)]
    );
  } catch (err) {
    console.error("Audit log error:", err.message);
  }
};

// Helper for notifications
const sendNotification = async (userId, type, title, message) => {
  try {
    if (userId) {
      await db.query(
        "INSERT INTO notifications (user_id, type, title, message) VALUES (?, ?, ?, ?)",
        [userId, type, title, message]
      );
    }
  } catch (err) {
    console.error("Notification error:", err.message);
  }
};

// Get all pending signup requests for doctors and pharmacists
const getPendingRequests = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT u.id, u.name, u.email, u.role, u.phone, u.approval_status, u.created_at,
              COALESCE(d.specialization, 'N/A') AS specialization,
              COALESCE(ph.facility, 'N/A') AS facility
       FROM users u
       LEFT JOIN doctors d ON d.user_id = u.id
       LEFT JOIN pharmacists ph ON ph.user_id = u.id
       WHERE u.role IN ('doctor', 'pharmacist') AND u.approval_status = 'pending'
       ORDER BY u.created_at DESC`
    );

    return res.status(200).json({
      message: "Pending requests retrieved",
      data: rows
    });
  } catch (error) {
    console.error("Error fetching pending requests:", error);
    return res.status(500).json({ message: "Server error while fetching pending requests" });
  }
};

// Approve a signup request
const approveRequest = async (req, res) => {
  let connection;
  try {
    const userId = req.body.userId || req.params.id;

    if (!userId) {
      return res.status(400).json({ message: "User ID is required" });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [userRows] = await connection.query(
      "SELECT id, name, email, role FROM users WHERE id = ? LIMIT 1",
      [userId]
    );

    if (userRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ message: "User not found" });
    }

    const user = userRows[0];

    if (user.role !== "doctor" && user.role !== "pharmacist") {
      await connection.rollback();
      return res.status(400).json({ message: "Only doctors and pharmacists can be approved" });
    }

    await connection.query(
      "UPDATE users SET approval_status = 'approved', status = 'active' WHERE id = ?",
      [userId]
    );

    await connection.commit();

    // Audit and Notification
    await logAudit(req.user?.id, "APPROVE_USER", "user", userId, { role: user.role });
    await sendNotification(
      userId,
      "approval",
      "Account Approved",
      `Your account registration as a ${user.role} has been approved. You can now access your portal.`
    );
    if (user.email) {
      await sendAccountApprovalStatusEmail(user.email, {
        name: user.name,
        role: user.role,
        status: "approved"
      });
    }

    return res.status(200).json({
      message: `${user.role.charAt(0).toUpperCase() + user.role.slice(1)} account approved successfully`,
      userId
    });
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch {}
    }
    console.error("Error approving request:", error);
    return res.status(500).json({ message: "Server error while approving request" });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

// Reject a signup request
const rejectRequest = async (req, res) => {
  let connection;
  try {
    const userId = req.body.userId || req.params.id;
    const reason = req.body.reason || "Application requirements not met";

    if (!userId) {
      return res.status(400).json({ message: "User ID is required" });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [userRows] = await connection.query(
      "SELECT id, name, email, role FROM users WHERE id = ? LIMIT 1",
      [userId]
    );

    if (userRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ message: "User not found" });
    }

    const user = userRows[0];

    if (user.role !== "doctor" && user.role !== "pharmacist") {
      await connection.rollback();
      return res.status(400).json({ message: "Only doctors and pharmacists can be rejected" });
    }

    await connection.query(
      "UPDATE users SET approval_status = 'rejected' WHERE id = ?",
      [userId]
    );

    await connection.commit();

    await logAudit(req.user?.id, "REJECT_USER", "user", userId, { role: user.role, reason });
    await sendNotification(
      userId,
      "rejection",
      "Account Registration Rejected",
      `Your registration request as a ${user.role} was not approved. Reason: ${reason}`
    );
    if (user.email) {
      await sendAccountApprovalStatusEmail(user.email, {
        name: user.name,
        role: user.role,
        status: "rejected",
        reason
      });
    }

    return res.status(200).json({
      message: `${user.role.charAt(0).toUpperCase() + user.role.slice(1)} account rejected successfully`,
      userId,
      reason
    });
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch {}
    }
    console.error("Error rejecting request:", error);
    return res.status(500).json({ message: "Server error while rejecting request" });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

// Get all users with their approval status and role info
const getAllUsers = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT u.id, u.name, u.email, u.role, u.phone, u.approval_status, u.status, u.created_at,
              COALESCE(d.specialization, 'General') AS specialization,
              COALESCE(ph.facility, 'N/A') AS facility
       FROM users u
       LEFT JOIN doctors d ON d.user_id = u.id
       LEFT JOIN pharmacists ph ON ph.user_id = u.id
       ORDER BY u.created_at DESC`
    );

    return res.status(200).json({
      message: "Users retrieved",
      data: rows
    });
  } catch (error) {
    console.error("Error fetching users:", error);
    return res.status(500).json({ message: "Server error while fetching users" });
  }
};

// Update user details
const updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, role, status, phone } = req.body;

    const [existing] = await db.query("SELECT id, role FROM users WHERE id = ? LIMIT 1", [id]);
    if (!existing.length) {
      return res.status(404).json({ message: "User not found" });
    }

    await db.query(
      "UPDATE users SET name = COALESCE(?, name), email = COALESCE(?, email), role = COALESCE(?, role), status = COALESCE(?, status), phone = COALESCE(?, phone) WHERE id = ?",
      [name, email, role ? role.toLowerCase() : null, status ? status.toLowerCase() : null, phone, id]
    );

    await logAudit(req.user?.id, "UPDATE_USER", "user", id, { name, email, role, status });

    return res.status(200).json({ message: "User details updated successfully" });
  } catch (error) {
    console.error("Error updating user:", error);
    return res.status(500).json({ message: "Server error while updating user" });
  }
};

// Get admin dashboard statistics
const getAdminDashboardStats = async (req, res) => {
  try {
    const queries = [
      "SELECT COUNT(*) total FROM users",
      "SELECT COUNT(*) total FROM patients",
      "SELECT COUNT(*) total FROM doctors WHERE user_id IN (SELECT id FROM users WHERE approval_status = 'approved')",
      "SELECT COUNT(*) total FROM pharmacists WHERE user_id IN (SELECT id FROM users WHERE approval_status = 'approved')",
      "SELECT COUNT(*) total FROM users WHERE approval_status = 'pending'",
      "SELECT COUNT(*) total FROM appointments WHERE DATE(scheduled_at) = CURRENT_DATE",
      "SELECT COUNT(*) total FROM consultations WHERE status IN ('OPEN', 'IN_PROGRESS')",
      "SELECT COUNT(*) total FROM prescriptions",
      "SELECT COUNT(*) total FROM inventory WHERE quantity <= min_quantity",
      "SELECT COALESCE(SUM(total_amount), 0) total FROM orders WHERE status = 'DELIVERED'",
      "SELECT COUNT(*) total FROM orders WHERE status = 'PENDING'"
    ];

    const results = await Promise.all(queries.map((q) => db.query(q)));
    const [
      totalUsers,
      totalPatients,
      totalDoctors,
      totalPharmacists,
      pendingApprovals,
      appointmentsToday,
      activeConsultations,
      totalPrescriptions,
      lowStockMedicines,
      totalRevenue,
      pendingOrders
    ] = results.map(([rows]) => rows[0].total);

    return res.status(200).json({
      data: {
        totalUsers,
        totalPatients,
        totalDoctors,
        totalPharmacists,
        pendingApprovals,
        appointmentsToday,
        activeConsultations,
        totalPrescriptions,
        lowStockMedicines,
        totalRevenue: Number(totalRevenue).toFixed(2),
        pendingOrders
      }
    });
  } catch (error) {
    console.error("Dashboard stats error:", error);
    return res.status(500).json({ message: "Unable to retrieve dashboard statistics" });
  }
};

// Get all appointments for admin view
const getAdminAppointments = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT a.*, pu.name AS patient_name, pu.email AS patient_email,
              du.name AS doctor_name, d.specialization
       FROM appointments a
       JOIN patients p ON p.id = a.patient_id
       JOIN users pu ON pu.id = p.user_id
       JOIN doctors d ON d.id = a.doctor_id
       JOIN users du ON du.id = d.user_id
       ORDER BY a.scheduled_at DESC LIMIT 200`
    );
    return res.status(200).json({ data: rows });
  } catch (error) {
    console.error("Admin appointments error:", error);
    return res.status(500).json({ message: "Unable to retrieve appointments" });
  }
};

// Get all orders for admin view
const getAdminOrders = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT o.*, u.name AS patient_name, u.email AS patient_email
       FROM orders o
       JOIN patients p ON p.id = o.patient_id
       JOIN users u ON u.id = p.user_id
       ORDER BY o.created_at DESC LIMIT 200`
    );
    return res.status(200).json({ data: rows });
  } catch (error) {
    console.error("Admin orders error:", error);
    return res.status(500).json({ message: "Unable to retrieve orders" });
  }
};

module.exports = {
  getPendingRequests,
  approveRequest,
  rejectRequest,
  getAllUsers,
  updateUser,
  getAdminDashboardStats,
  getAdminAppointments,
  getAdminOrders
};
