const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const db = require("../config/db");
const {
  sendAppointmentNotificationEmail,
  sendEmail
} = require("../utils/emailService");

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, "..", "storage", "uploads");
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const roleTable = { patient: "patients", doctor: "doctors", pharmacist: "pharmacists" };

const idForRole = async (userId, role, connection = db) => {
  const table = roleTable[role];
  if (!table) return null;
  const [rows] = await connection.query(`SELECT id FROM ${table} WHERE user_id = ? LIMIT 1`, [userId]);
  return rows[0]?.id || null;
};

const logAction = async (req, action, entityType, entityId, details = {}) => {
  try {
    await db.query(
      "INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?)",
      [req.user?.id || null, action, entityType, entityId || null, JSON.stringify(details)]
    );
  } catch (err) {
    console.error("Audit log error:", err.message);
  }
};

const notify = async (userId, type, title, message) => {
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

const intId = (value) => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);

// List approved active doctors with availability summary
const listDoctors = async (req, res, next) => {
  try {
    const params = [];
    let sql = `SELECT d.id, u.id AS user_id, u.name, u.email, u.phone, d.specialization, d.experience_years, d.bio,
      (SELECT GROUP_CONCAT(CONCAT(DAYNAME(CASE da.day_of_week WHEN 1 THEN '2000-01-02' WHEN 2 THEN '2000-01-03' WHEN 3 THEN '2000-01-04' WHEN 4 THEN '2000-01-05' WHEN 5 THEN '2000-01-06' WHEN 6 THEN '2000-01-07' ELSE '2000-01-08' END), ' ', TIME_FORMAT(da.start_time, '%H:%i'), '-', TIME_FORMAT(da.end_time, '%H:%i')) SEPARATOR ', ') FROM doctor_availability da WHERE da.doctor_id = d.id) AS availability
      FROM doctors d
      JOIN users u ON u.id = d.user_id
      WHERE u.approval_status = 'approved' AND u.status = 'active'`;

    if (req.query.specialization) {
      sql += " AND d.specialization = ?";
      params.push(req.query.specialization);
    }
    sql += " ORDER BY u.name";
    const [rows] = await db.query(sql, params);
    return res.json({ data: rows });
  } catch (error) {
    return next(error);
  }
};

const getDoctor = async (req, res, next) => {
  try {
    const [rows] = await db.query(
      `SELECT d.*, u.name, u.email, u.phone
       FROM doctors d
       JOIN users u ON u.id = d.user_id
       WHERE d.id = ? AND u.approval_status = 'approved'`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ message: "Doctor not found" });
    return res.json({ data: rows[0] });
  } catch (error) {
    return next(error);
  }
};

const getDoctorProfile = async (req, res, next) => {
  try {
    const doctorId = await idForRole(req.user.id, "doctor");
    const [rows] = await db.query(
      "SELECT d.*, u.name, u.email, u.phone FROM doctors d JOIN users u ON u.id = d.user_id WHERE d.id = ?",
      [doctorId]
    );
    if (!rows.length) return res.status(404).json({ message: "Doctor profile not found" });
    return res.json({ data: rows[0] });
  } catch (error) {
    return next(error);
  }
};

const updateDoctorProfile = async (req, res, next) => {
  try {
    const doctorId = await idForRole(req.user.id, "doctor");
    await db.query(
      "UPDATE users SET name = COALESCE(?, name), phone = COALESCE(?, phone) WHERE id = ?",
      [req.body.name, req.body.phone, req.user.id]
    );
    await db.query(
      "UPDATE doctors SET specialization = COALESCE(?, specialization), experience_years = COALESCE(?, experience_years), bio = COALESCE(?, bio), name = COALESCE(?, name) WHERE id = ?",
      [req.body.specialization, req.body.experience_years, req.body.bio, req.body.name, doctorId]
    );
    await logAction(req, "UPDATE", "doctor_profile", doctorId);
    return res.json({ message: "Doctor profile updated" });
  } catch (error) {
    return next(error);
  }
};

// Availability management
const listAvailability = async (req, res, next) => {
  try {
    const doctorId = await idForRole(req.user.id, "doctor");
    const [rows] = await db.query(
      "SELECT * FROM doctor_availability WHERE doctor_id = ? ORDER BY day_of_week, start_time",
      [doctorId]
    );
    return res.json({ data: rows });
  } catch (error) {
    return next(error);
  }
};

const createAvailability = async (req, res, next) => {
  try {
    const doctorId = await idForRole(req.user.id, "doctor");
    const dayOfWeek = Number(req.body.day_of_week);
    const { start_time, end_time, slot_minutes } = req.body;

    if (!doctorId || !dayOfWeek || !start_time || !end_time) {
      return res.status(400).json({ message: "day_of_week, start_time, and end_time are required" });
    }

    const [result] = await db.query(
      "INSERT INTO doctor_availability (doctor_id, day_of_week, start_time, end_time, slot_minutes) VALUES (?, ?, ?, ?, ?)",
      [doctorId, dayOfWeek, start_time, end_time, slot_minutes || 30]
    );
    return res.status(201).json({ data: { id: result.insertId } });
  } catch (error) {
    return next(error);
  }
};

const updateAvailability = async (req, res, next) => {
  try {
    const doctorId = await idForRole(req.user.id, "doctor");
    const [result] = await db.query(
      "UPDATE doctor_availability SET day_of_week = ?, start_time = ?, end_time = ?, slot_minutes = ? WHERE id = ? AND doctor_id = ?",
      [req.body.day_of_week, req.body.start_time, req.body.end_time, req.body.slot_minutes || 30, req.params.id, doctorId]
    );
    if (!result.affectedRows) return res.status(404).json({ message: "Availability slot not found" });
    return res.json({ message: "Availability updated" });
  } catch (error) {
    return next(error);
  }
};

const deleteAvailability = async (req, res, next) => {
  try {
    const doctorId = await idForRole(req.user.id, "doctor");
    await db.query("DELETE FROM doctor_availability WHERE id = ? AND doctor_id = ?", [req.params.id, doctorId]);
    return res.json({ message: "Availability deleted" });
  } catch (error) {
    return next(error);
  }
};

// Appointment helper: check doctor availability window
const doctorHasAvailability = async (doctorId, scheduledAt) => {
  const dayOfWeek = scheduledAt.getDay() + 1; // 1 = Sunday ... 7 = Saturday
  const time = scheduledAt.toTimeString().slice(0, 8);
  const [rows] = await db.query(
    "SELECT id FROM doctor_availability WHERE doctor_id = ? AND day_of_week = ? AND start_time <= ? AND end_time > ? LIMIT 1",
    [doctorId, dayOfWeek, time, time]
  );
  return rows.length > 0;
};

// Appointments
const listAppointments = async (req, res, next) => {
  try {
    const params = [];
    let sql = `SELECT a.*, pu.name AS patient_name, pu.email AS patient_email,
                      du.name AS doctor_name, d.specialization
               FROM appointments a
               JOIN patients p ON p.id = a.patient_id
               JOIN users pu ON pu.id = p.user_id
               JOIN doctors d ON d.id = a.doctor_id
               JOIN users du ON du.id = d.user_id`;

    if (req.user.role === "patient") {
      sql += " WHERE a.patient_id = ?";
      params.push(await idForRole(req.user.id, "patient"));
    } else if (req.user.role === "doctor") {
      sql += " WHERE a.doctor_id = ?";
      params.push(await idForRole(req.user.id, "doctor"));
    }

    sql += " ORDER BY a.scheduled_at DESC";
    const [rows] = await db.query(sql, params);
    return res.json({ data: rows });
  } catch (error) {
    return next(error);
  }
};

const getAppointment = async (req, res, next) => {
  try {
    const [rows] = await db.query(
      `SELECT a.*, pu.name AS patient_name, du.name AS doctor_name, d.specialization
       FROM appointments a
       JOIN patients p ON p.id = a.patient_id
       JOIN users pu ON pu.id = p.user_id
       JOIN doctors d ON d.id = a.doctor_id
       JOIN users du ON du.id = d.user_id
       WHERE a.id = ?`,
      [req.params.id]
    );

    if (!rows.length) return res.status(404).json({ message: "Appointment not found" });

    const row = rows[0];
    const patientId = await idForRole(req.user.id, "patient");
    const doctorId = await idForRole(req.user.id, "doctor");

    if (req.user.role !== "admin" && row.patient_id !== patientId && row.doctor_id !== doctorId) {
      return res.status(403).json({ message: "You do not have access to this appointment" });
    }

    return res.json({ data: row });
  } catch (error) {
    return next(error);
  }
};

const createAppointment = async (req, res, next) => {
  let connection;
  try {
    const doctorId = intId(req.body.doctor_id);
    const scheduledAt = new Date(req.body.scheduled_at);

    if (!doctorId || Number.isNaN(scheduledAt.getTime())) {
      return res.status(400).json({ message: "doctor_id and valid scheduled_at are required" });
    }

    const patientId = await idForRole(req.user.id, "patient");
    if (!patientId) {
      return res.status(403).json({ message: "Patient profile required" });
    }

    const [doctorRows] = await db.query(
      `SELECT d.id, u.id AS user_id, u.name, u.email
       FROM doctors d
       JOIN users u ON u.id = d.user_id
       WHERE d.id = ? AND u.approval_status = 'approved' AND u.status = 'active'`,
      [doctorId]
    );

    if (!doctorRows.length) {
      return res.status(400).json({ message: "Active and approved doctor not found" });
    }

    const doctorUser = doctorRows[0];

    // Check doctor availability slot
    if (!(await doctorHasAvailability(doctorId, scheduledAt))) {
      return res.status(400).json({ message: "Appointment time is outside the doctor's available hours" });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    // Prevent duplicate and overlapping bookings using transaction lock
    const [existing] = await connection.query(
      "SELECT id FROM appointments WHERE doctor_id = ? AND scheduled_at = ? AND status <> 'CANCELLED' LIMIT 1 FOR UPDATE",
      [doctorId, scheduledAt]
    );

    if (existing.length) {
      await connection.rollback();
      return res.status(409).json({ message: "Doctor is already booked for that time" });
    }

    // Check patient's own overlapping appointment
    const [patientExisting] = await connection.query(
      "SELECT id FROM appointments WHERE patient_id = ? AND scheduled_at = ? AND status <> 'CANCELLED' LIMIT 1 FOR UPDATE",
      [patientId, scheduledAt]
    );

    if (patientExisting.length) {
      await connection.rollback();
      return res.status(409).json({ message: "You already have another appointment booked for this time" });
    }

    const [result] = await connection.query(
      "INSERT INTO appointments (patient_id, doctor_id, scheduled_at, type, notes, status) VALUES (?, ?, ?, ?, ?, 'CONFIRMED')",
      [patientId, doctorId, scheduledAt, req.body.type || "Consultation", req.body.notes || null]
    );

    await connection.commit();

    await logAction(req, "CREATE", "appointment", result.insertId, { doctorId, scheduledAt });

    // In-app notifications
    await notify(doctorUser.user_id, "appointment", "New Appointment Booked", `A patient booked an appointment for ${scheduledAt.toLocaleString()}`);
    await notify(req.user.id, "appointment", "Appointment Confirmed", `Your appointment with Dr. ${doctorUser.name} is confirmed for ${scheduledAt.toLocaleString()}`);

    // Email notifications
    if (doctorUser.email) {
      await sendAppointmentNotificationEmail(doctorUser.email, {
        title: "New Appointment Booked",
        patientName: req.user.name || "Patient",
        doctorName: doctorUser.name,
        scheduledAt: scheduledAt.toLocaleString(),
        status: "CONFIRMED",
        notes: req.body.notes
      });
    }

    return res.status(201).json({ data: { id: result.insertId }, message: "Appointment booked successfully" });
  } catch (error) {
    if (connection) {
      try { await connection.rollback(); } catch {}
    }
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ message: "Doctor is already booked for that time" });
    }
    return next(error);
  } finally {
    if (connection) connection.release();
  }
};

const updateAppointment = async (req, res, next) => {
  let connection;
  try {
    const [rows] = await db.query(
      `SELECT a.*, pu.id AS patient_user_id, pu.email AS patient_email, pu.name AS patient_name,
              du.id AS doctor_user_id, du.email AS doctor_email, du.name AS doctor_name
       FROM appointments a
       JOIN patients p ON p.id = a.patient_id
       JOIN users pu ON pu.id = p.user_id
       JOIN doctors d ON d.id = a.doctor_id
       JOIN users du ON du.id = d.user_id
       WHERE a.id = ?`,
      [req.params.id]
    );

    if (!rows.length) return res.status(404).json({ message: "Appointment not found" });

    const row = rows[0];
    const patientId = await idForRole(req.user.id, "patient");
    const doctorId = await idForRole(req.user.id, "doctor");

    if (req.user.role !== "admin" && row.patient_id !== patientId && row.doctor_id !== doctorId) {
      return res.status(403).json({ message: "You do not have permission to modify this appointment" });
    }

    const status = req.body.status || row.status;
    let scheduledAt = row.scheduled_at;

    if (req.body.scheduled_at) {
      scheduledAt = new Date(req.body.scheduled_at);
      if (Number.isNaN(scheduledAt.getTime())) {
        return res.status(400).json({ message: "Invalid scheduled_at date" });
      }

      if (!(await doctorHasAvailability(row.doctor_id, scheduledAt))) {
        return res.status(400).json({ message: "Rescheduled time is outside doctor's available hours" });
      }

      // Check conflict
      connection = await db.getConnection();
      await connection.beginTransaction();

      const [conflict] = await connection.query(
        "SELECT id FROM appointments WHERE doctor_id = ? AND scheduled_at = ? AND id <> ? AND status <> 'CANCELLED' LIMIT 1 FOR UPDATE",
        [row.doctor_id, scheduledAt, req.params.id]
      );

      if (conflict.length) {
        await connection.rollback();
        return res.status(409).json({ message: "Doctor is already booked for that new time" });
      }

      await connection.query(
        "UPDATE appointments SET status = ?, scheduled_at = ?, notes = ? WHERE id = ?",
        [status, scheduledAt, req.body.notes ?? row.notes, req.params.id]
      );
      await connection.commit();
    } else {
      await db.query(
        "UPDATE appointments SET status = ?, notes = ? WHERE id = ?",
        [status, req.body.notes ?? row.notes, req.params.id]
      );
    }

    await logAction(req, "UPDATE", "appointment", req.params.id, { status, scheduledAt });

    // Notifications
    const notifyTitle = req.body.scheduled_at ? "Appointment Rescheduled" : `Appointment ${status}`;
    const notifyMsg = `Appointment #${req.params.id} has been updated to: ${status} for ${scheduledAt.toLocaleString()}`;

    await notify(row.patient_user_id, "appointment", notifyTitle, notifyMsg);
    await notify(row.doctor_user_id, "appointment", notifyTitle, notifyMsg);

    if (row.patient_email) {
      await sendAppointmentNotificationEmail(row.patient_email, {
        title: notifyTitle,
        patientName: row.patient_name,
        doctorName: row.doctor_name,
        scheduledAt: scheduledAt.toLocaleString(),
        status
      });
    }

    return res.json({ message: "Appointment updated successfully" });
  } catch (error) {
    if (connection) {
      try { await connection.rollback(); } catch {}
    }
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ message: "Doctor is already booked for that time" });
    }
    return next(error);
  } finally {
    if (connection) connection.release();
  }
};

const deleteAppointment = async (req, res, next) => {
  try {
    const [rows] = await db.query(
      `SELECT a.*, pu.id AS patient_user_id, du.id AS doctor_user_id
       FROM appointments a
       JOIN patients p ON p.id = a.patient_id
       JOIN users pu ON pu.id = p.user_id
       JOIN doctors d ON d.id = a.doctor_id
       JOIN users du ON du.id = d.user_id
       WHERE a.id = ?`,
      [req.params.id]
    );

    if (!rows.length) return res.status(404).json({ message: "Appointment not found" });

    const patientId = await idForRole(req.user.id, "patient");
    const doctorId = await idForRole(req.user.id, "doctor");

    if (req.user.role !== "admin" && rows[0].patient_id !== patientId && rows[0].doctor_id !== doctorId) {
      return res.status(403).json({ message: "You do not have permission to cancel this appointment" });
    }

    await db.query("UPDATE appointments SET status = 'CANCELLED' WHERE id = ?", [req.params.id]);
    await logAction(req, "CANCEL", "appointment", req.params.id);

    await notify(rows[0].patient_user_id, "appointment", "Appointment Cancelled", `Appointment #${req.params.id} was cancelled.`);
    await notify(rows[0].doctor_user_id, "appointment", "Appointment Cancelled", `Appointment #${req.params.id} was cancelled.`);

    return res.json({ message: "Appointment cancelled" });
  } catch (error) {
    return next(error);
  }
};

// Medical Records
const listRecords = async (req, res, next) => {
  try {
    let sql = `SELECT mr.*, pu.name AS patient_name, du.name AS doctor_name, d.specialization
               FROM medical_records mr
               JOIN patients p ON p.id = mr.patient_id
               JOIN users pu ON pu.id = p.user_id
               LEFT JOIN doctors d ON d.id = mr.doctor_id
               LEFT JOIN users du ON du.id = d.user_id`;
    const params = [];

    if (req.user.role === "patient") {
      sql += " WHERE mr.patient_id = ?";
      params.push(await idForRole(req.user.id, "patient"));
    } else if (req.user.role === "doctor") {
      const docId = await idForRole(req.user.id, "doctor");
      sql += " WHERE mr.doctor_id = ? OR EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id = mr.patient_id AND a.doctor_id = ?)";
      params.push(docId, docId);
    }

    sql += " ORDER BY mr.record_date DESC";
    const [rows] = await db.query(sql, params);
    return res.json({ data: rows });
  } catch (error) {
    return next(error);
  }
};

const createRecord = async (req, res, next) => {
  try {
    const patientId = intId(req.body.patient_id);
    const doctorId = await idForRole(req.user.id, "doctor");

    if (!patientId || !doctorId) {
      return res.status(400).json({ message: "patient_id and doctor authorization are required" });
    }

    const [result] = await db.query(
      "INSERT INTO medical_records (patient_id, doctor_id, diagnosis, symptoms, notes, record_date) VALUES (?, ?, ?, ?, ?, COALESCE(?, CURRENT_DATE))",
      [patientId, doctorId, req.body.diagnosis || null, req.body.symptoms || null, req.body.notes || null, req.body.record_date || null]
    );

    await logAction(req, "CREATE", "medical_record", result.insertId);

    // Notify patient
    const [pat] = await db.query("SELECT user_id FROM patients WHERE id = ?", [patientId]);
    if (pat[0]?.user_id) {
      await notify(pat[0].user_id, "record", "New Medical Record Added", "Your doctor added a new entry to your medical records.");
    }

    return res.status(201).json({ data: { id: result.insertId }, message: "Medical record created" });
  } catch (error) {
    return next(error);
  }
};

const updateRecord = async (req, res, next) => {
  try {
    const doctorId = await idForRole(req.user.id, "doctor");
    const [result] = await db.query(
      "UPDATE medical_records SET diagnosis = ?, symptoms = ?, notes = ? WHERE id = ? AND doctor_id = ?",
      [req.body.diagnosis || null, req.body.symptoms || null, req.body.notes || null, req.params.id, doctorId]
    );

    if (!result.affectedRows) {
      return res.status(404).json({ message: "Record not found or not authorized to edit" });
    }

    await logAction(req, "UPDATE", "medical_record", req.params.id);
    return res.json({ message: "Medical record updated" });
  } catch (error) {
    return next(error);
  }
};

// Consultations & WebRTC
const requestConsultation = async (req, res, next) => {
  try {
    const appointmentId = intId(req.body.appointment_id);
    const patientId = await idForRole(req.user.id, "patient");

    if (!appointmentId || !patientId) {
      return res.status(400).json({ message: "Valid appointment_id is required" });
    }

    const [rows] = await db.query(
      "SELECT * FROM appointments WHERE id = ? AND patient_id = ? AND status IN ('CONFIRMED', 'REQUESTED')",
      [appointmentId, patientId]
    );

    if (!rows.length) {
      return res.status(404).json({ message: "Confirmed appointment not found" });
    }

    const appt = rows[0];

    const [result] = await db.query(
      `INSERT INTO consultations (appointment_id, patient_id, doctor_id, status, notes, started_at)
       VALUES (?, ?, ?, 'REQUESTED', ?, NOW())
       ON DUPLICATE KEY UPDATE status = 'REQUESTED', notes = COALESCE(VALUES(notes), notes)`,
      [appointmentId, patientId, appt.doctor_id, req.body.notes || "Consultation requested by patient"]
    );

    const consultationId = result.insertId || (await db.query("SELECT id FROM consultations WHERE appointment_id = ?", [appointmentId]))[0][0]?.id;

    // Notify doctor
    const [doc] = await db.query("SELECT user_id FROM doctors WHERE id = ?", [appt.doctor_id]);
    if (doc[0]?.user_id) {
      await notify(doc[0].user_id, "consultation", "Consultation Request", `A patient requested a consultation for appointment #${appointmentId}.`);
    }

    return res.status(201).json({ data: { id: consultationId }, message: "Consultation requested successfully" });
  } catch (error) {
    return next(error);
  }
};

const createConsultation = async (req, res, next) => {
  try {
    const appointmentId = intId(req.body.appointment_id);
    const doctorId = await idForRole(req.user.id, "doctor");

    const [rows] = await db.query(
      "SELECT * FROM appointments WHERE id = ? AND doctor_id = ? AND status IN ('CONFIRMED','REQUESTED')",
      [appointmentId, doctorId]
    );

    if (!rows.length) return res.status(404).json({ message: "Appointment not found or not authorized" });

    const [result] = await db.query(
      `INSERT INTO consultations (appointment_id, patient_id, doctor_id, status, notes, started_at)
       VALUES (?, ?, ?, 'OPEN', ?, NOW())
       ON DUPLICATE KEY UPDATE status = 'OPEN', notes = COALESCE(VALUES(notes), notes), started_at = COALESCE(started_at, NOW())`,
      [appointmentId, rows[0].patient_id, doctorId, req.body.notes || null]
    );

    const consultId = result.insertId || (await db.query("SELECT id FROM consultations WHERE appointment_id = ?", [appointmentId]))[0][0]?.id;

    // Notify patient
    const [pat] = await db.query("SELECT user_id FROM patients WHERE id = ?", [rows[0].patient_id]);
    if (pat[0]?.user_id) {
      await notify(pat[0].user_id, "consultation", "Consultation Room Ready", "Your doctor has opened the consultation session. You may now join.");
    }

    return res.status(201).json({ data: { id: consultId }, message: "Consultation session established" });
  } catch (error) {
    return next(error);
  }
};

const acceptConsultation = async (req, res, next) => {
  try {
    const doctorId = await idForRole(req.user.id, "doctor");
    const [rows] = await db.query("SELECT * FROM consultations WHERE id = ? AND doctor_id = ?", [req.params.id, doctorId]);
    if (!rows.length) return res.status(404).json({ message: "Consultation not found or unauthorized" });

    await db.query("UPDATE consultations SET status = 'OPEN', started_at = COALESCE(started_at, NOW()) WHERE id = ?", [req.params.id]);

    const [pat] = await db.query("SELECT user_id FROM patients WHERE id = ?", [rows[0].patient_id]);
    if (pat[0]?.user_id) {
      await notify(pat[0].user_id, "consultation", "Consultation Accepted", "Your doctor accepted your consultation session.");
    }

    return res.json({ message: "Consultation accepted and opened" });
  } catch (error) {
    return next(error);
  }
};

const rejectConsultation = async (req, res, next) => {
  try {
    const doctorId = await idForRole(req.user.id, "doctor");
    const [rows] = await db.query("SELECT * FROM consultations WHERE id = ? AND doctor_id = ?", [req.params.id, doctorId]);
    if (!rows.length) return res.status(404).json({ message: "Consultation not found or unauthorized" });

    await db.query("UPDATE consultations SET status = 'REJECTED' WHERE id = ?", [req.params.id]);

    const [pat] = await db.query("SELECT user_id FROM patients WHERE id = ?", [rows[0].patient_id]);
    if (pat[0]?.user_id) {
      await notify(pat[0].user_id, "consultation", "Consultation Declined", "Your consultation request was declined by the doctor.");
    }

    return res.json({ message: "Consultation rejected" });
  } catch (error) {
    return next(error);
  }
};

const listConsultations = async (req, res, next) => {
  try {
    let sql = `SELECT c.*, pu.name AS patient_name, du.name AS doctor_name, d.specialization,
                      a.scheduled_at, a.type AS appointment_type
               FROM consultations c
               JOIN patients p ON p.id = c.patient_id
               JOIN users pu ON pu.id = p.user_id
               JOIN doctors d ON d.id = c.doctor_id
               JOIN users du ON du.id = d.user_id
               JOIN appointments a ON a.id = c.appointment_id`;
    const params = [];

    if (req.user.role === "doctor") {
      sql += " WHERE c.doctor_id = ?";
      params.push(await idForRole(req.user.id, "doctor"));
    } else if (req.user.role === "patient") {
      sql += " WHERE c.patient_id = ?";
      params.push(await idForRole(req.user.id, "patient"));
    }

    sql += " ORDER BY c.started_at DESC";
    const [rows] = await db.query(sql, params);
    return res.json({ data: rows });
  } catch (error) {
    return next(error);
  }
};

const consultationAccess = async (consultationId, user) => {
  if (user.role === "admin") return true;
  const roleId = await idForRole(user.id, user.role);
  const column = user.role === "doctor" ? "doctor_id" : user.role === "patient" ? "patient_id" : null;
  if (!column || !roleId) return false;
  const [rows] = await db.query(`SELECT id FROM consultations WHERE id = ? AND ${column} = ?`, [consultationId, roleId]);
  return rows.length > 0;
};

const sendConsultationMessage = async (req, res, next) => {
  try {
    if (!req.body.message?.trim()) {
      return res.status(400).json({ message: "Message cannot be empty" });
    }

    if (!(await consultationAccess(req.params.id, req.user))) {
      return res.status(403).json({ message: "Consultation access denied" });
    }

    const [result] = await db.query(
      "INSERT INTO consultation_messages (consultation_id, sender_user_id, message) VALUES (?, ?, ?)",
      [req.params.id, req.user.id, req.body.message.trim()]
    );

    const [rows] = await db.query(
      "SELECT m.*, u.name AS sender_name FROM consultation_messages m JOIN users u ON u.id = m.sender_user_id WHERE m.id = ?",
      [result.insertId]
    );

    return res.status(201).json({ data: rows[0] });
  } catch (error) {
    return next(error);
  }
};

const listConsultationMessages = async (req, res, next) => {
  try {
    if (!(await consultationAccess(req.params.id, req.user))) {
      return res.status(403).json({ message: "Consultation access denied" });
    }

    const [rows] = await db.query(
      "SELECT m.*, u.name AS sender_name, u.role AS sender_role FROM consultation_messages m JOIN users u ON u.id = m.sender_user_id WHERE m.consultation_id = ? ORDER BY m.created_at ASC",
      [req.params.id]
    );

    return res.json({ data: rows });
  } catch (error) {
    return next(error);
  }
};

const updateConsultation = async (req, res, next) => {
  try {
    const [rows] = await db.query("SELECT * FROM consultations WHERE id = ?", [req.params.id]);
    if (!rows.length) return res.status(404).json({ message: "Consultation not found" });

    if (!(await consultationAccess(req.params.id, req.user))) {
      return res.status(403).json({ message: "Consultation access denied" });
    }

    const status = req.body.status || rows[0].status;
    const notes = req.body.notes !== undefined ? req.body.notes : rows[0].notes;
    const endedAt = status === "CLOSED" ? new Date() : rows[0].ended_at;

    await db.query(
      "UPDATE consultations SET status = ?, notes = ?, ended_at = ? WHERE id = ?",
      [status, notes, endedAt, req.params.id]
    );

    return res.json({ message: "Consultation updated successfully" });
  } catch (error) {
    return next(error);
  }
};

// WebRTC Signaling Endpoints
const sendConsultationSignal = async (req, res, next) => {
  try {
    const { signal_type, signal_data } = req.body;
    if (!signal_type || !signal_data) {
      return res.status(400).json({ message: "signal_type and signal_data are required" });
    }

    if (!(await consultationAccess(req.params.id, req.user))) {
      return res.status(403).json({ message: "Consultation access denied" });
    }

    const [result] = await db.query(
      "INSERT INTO consultation_signals (consultation_id, sender_user_id, signal_type, signal_data) VALUES (?, ?, ?, ?)",
      [req.params.id, req.user.id, signal_type, JSON.stringify(signal_data)]
    );

    return res.status(201).json({ data: { id: result.insertId } });
  } catch (error) {
    return next(error);
  }
};

const getConsultationSignals = async (req, res, next) => {
  try {
    if (!(await consultationAccess(req.params.id, req.user))) {
      return res.status(403).json({ message: "Consultation access denied" });
    }

    const sinceId = Number(req.query.since_id) || 0;
    const [rows] = await db.query(
      "SELECT * FROM consultation_signals WHERE consultation_id = ? AND sender_user_id <> ? AND id > ? ORDER BY id ASC LIMIT 50",
      [req.params.id, req.user.id, sinceId]
    );

    const formatted = rows.map((r) => ({
      ...r,
      signal_data: typeof r.signal_data === "string" ? JSON.parse(r.signal_data) : r.signal_data
    }));

    return res.json({ data: formatted });
  } catch (error) {
    return next(error);
  }
};

// Medical Document Management (Files)
const listFiles = async (req, res, next) => {
  try {
    let sql = `SELECT f.*, u.name AS uploaded_by_name, pu.name AS patient_name
               FROM file_metadata f
               JOIN users u ON u.id = f.uploaded_by
               JOIN patients p ON p.id = f.patient_id
               JOIN users pu ON pu.id = p.user_id`;
    const params = [];

    if (req.user.role === "patient") {
      const patientId = await idForRole(req.user.id, "patient");
      sql += " WHERE f.patient_id = ?";
      params.push(patientId);
    } else if (req.user.role === "doctor") {
      const doctorId = await idForRole(req.user.id, "doctor");
      sql += ` WHERE f.patient_id IN (
        SELECT DISTINCT a.patient_id FROM appointments a WHERE a.doctor_id = ?
      ) OR f.uploaded_by = ?`;
      params.push(doctorId, req.user.id);
    }

    sql += " ORDER BY f.created_at DESC";
    const [rows] = await db.query(sql, params);
    return res.json({ data: rows });
  } catch (error) {
    return next(error);
  }
};

const uploadMedicalFile = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "No file uploaded or file type is not supported" });
    }

    let patientId;
    if (req.user.role === "patient") {
      patientId = await idForRole(req.user.id, "patient");
    } else {
      patientId = intId(req.body.patient_id);
    }

    if (!patientId) {
      // Remove temporary file on validation failure
      if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      return res.status(400).json({ message: "Valid patient_id is required" });
    }

    // Verify doctor has authorization for this patient
    if (req.user.role === "doctor") {
      const doctorId = await idForRole(req.user.id, "doctor");
      const [authAppt] = await db.query(
        "SELECT id FROM appointments WHERE patient_id = ? AND doctor_id = ? LIMIT 1",
        [patientId, doctorId]
      );
      if (!authAppt.length) {
        if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
        return res.status(403).json({ message: "Doctor is not authorized for this patient's records" });
      }
    }

    const storageKey = path.basename(req.file.path);

    const [result] = await db.query(
      "INSERT INTO file_metadata (patient_id, uploaded_by, file_name, mime_type, file_size, storage_key) VALUES (?, ?, ?, ?, ?, ?)",
      [patientId, req.user.id, req.file.originalname, req.file.mimetype, req.file.size, storageKey]
    );

    await logAction(req, "UPLOAD", "medical_file", result.insertId, { fileName: req.file.originalname, size: req.file.size });

    return res.status(201).json({
      data: {
        id: result.insertId,
        fileName: req.file.originalname,
        mimeType: req.file.mimetype,
        fileSize: req.file.size
      },
      message: "Medical file uploaded securely"
    });
  } catch (error) {
    if (req.file?.path && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch {}
    }
    return next(error);
  }
};

const downloadMedicalFile = async (req, res, next) => {
  try {
    const [rows] = await db.query("SELECT * FROM file_metadata WHERE id = ?", [req.params.id]);
    if (!rows.length) return res.status(404).json({ message: "File not found" });

    const file = rows[0];

    // Authorization check
    if (req.user.role === "patient") {
      const patientId = await idForRole(req.user.id, "patient");
      if (file.patient_id !== patientId) {
        return res.status(403).json({ message: "Access denied to this file" });
      }
    } else if (req.user.role === "doctor") {
      const doctorId = await idForRole(req.user.id, "doctor");
      const [authAppt] = await db.query(
        "SELECT id FROM appointments WHERE patient_id = ? AND doctor_id = ? LIMIT 1",
        [file.patient_id, doctorId]
      );
      if (!authAppt.length && file.uploaded_by !== req.user.id) {
        return res.status(403).json({ message: "Doctor is not authorized to download this file" });
      }
    }

    const safeStorageKey = path.basename(file.storage_key);
    const filePath = path.join(UPLOAD_DIR, safeStorageKey);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ message: "File binary not found on secure storage" });
    }

    await logAction(req, "DOWNLOAD", "medical_file", file.id, { fileName: file.file_name });

    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(file.file_name)}"`);
    res.setHeader("Content-Type", file.mime_type || "application/octet-stream");
    return res.sendFile(filePath);
  } catch (error) {
    return next(error);
  }
};

const deleteMedicalFile = async (req, res, next) => {
  try {
    const [rows] = await db.query("SELECT * FROM file_metadata WHERE id = ?", [req.params.id]);
    if (!rows.length) return res.status(404).json({ message: "File not found" });

    const file = rows[0];
    const patientId = req.user.role === "patient" ? await idForRole(req.user.id, "patient") : null;

    if (req.user.role !== "admin" && file.uploaded_by !== req.user.id && file.patient_id !== patientId) {
      return res.status(403).json({ message: "You are not authorized to delete this file" });
    }

    const safeStorageKey = path.basename(file.storage_key);
    const filePath = path.join(UPLOAD_DIR, safeStorageKey);
    if (fs.existsSync(filePath)) {
      try { fs.unlinkSync(filePath); } catch {}
    }

    await db.query("DELETE FROM file_metadata WHERE id = ?", [req.params.id]);
    await logAction(req, "DELETE", "medical_file", req.params.id);

    return res.json({ message: "Medical file deleted successfully" });
  } catch (error) {
    return next(error);
  }
};

// Fallback metadata creator for backwards compatibility
const createFileMetadata = async (req, res, next) => {
  try {
    const patientId = intId(req.body.patient_id);
    const doctorId = await idForRole(req.user.id, "doctor");
    if (!patientId || !doctorId || !req.body.file_name || !Number.isInteger(Number(req.body.file_size))) {
      return res.status(400).json({ message: "File metadata is incomplete" });
    }

    const [authorized] = await db.query(
      "SELECT id FROM appointments WHERE patient_id = ? AND doctor_id = ? LIMIT 1",
      [patientId, doctorId]
    );
    if (!authorized.length) {
      return res.status(403).json({ message: "Patient is not authorized for this doctor" });
    }

    const [result] = await db.query(
      "INSERT INTO file_metadata (patient_id, uploaded_by, file_name, mime_type, file_size, storage_key) VALUES (?, ?, ?, ?, ?, ?)",
      [patientId, req.user.id, req.body.file_name, req.body.mime_type || null, req.body.file_size, req.body.storage_key || null]
    );

    return res.status(201).json({ data: { id: result.insertId }, message: "File metadata saved" });
  } catch (error) {
    return next(error);
  }
};

// Notifications
const listNotifications = async (req, res, next) => {
  try {
    const [rows] = await db.query(
      "SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100",
      [req.user.id]
    );
    const unreadCount = rows.filter((r) => !r.is_read).length;
    return res.json({ data: rows, unread_count: unreadCount });
  } catch (error) {
    return next(error);
  }
};

const markNotification = async (req, res, next) => {
  try {
    await db.query(
      "UPDATE notifications SET is_read = TRUE WHERE id = ? AND user_id = ?",
      [req.params.id, req.user.id]
    );
    return res.json({ message: "Notification marked read" });
  } catch (error) {
    return next(error);
  }
};

const markAllNotifications = async (req, res, next) => {
  try {
    await db.query("UPDATE notifications SET is_read = TRUE WHERE user_id = ?", [req.user.id]);
    return res.json({ message: "All notifications marked as read" });
  } catch (error) {
    return next(error);
  }
};

// Admin Dashboard & Audit Logs
const dashboard = async (req, res, next) => {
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
      "SELECT COUNT(*) total FROM inventory WHERE quantity <= min_quantity"
    ];

    const values = await Promise.all(queries.map((q) => db.query(q)));
    const [
      totalUsers,
      totalPatients,
      totalDoctors,
      totalPharmacists,
      pendingApprovals,
      appointmentsToday,
      activeConsultations,
      totalPrescriptions,
      lowStockMedicines
    ] = values.map(([rows]) => rows[0].total);

    return res.json({
      data: {
        totalUsers,
        totalPatients,
        totalDoctors,
        totalPharmacists,
        pendingApprovals,
        appointmentsToday,
        activeConsultations,
        totalPrescriptions,
        lowStockMedicines
      }
    });
  } catch (error) {
    return next(error);
  }
};

const listAuditLogs = async (req, res, next) => {
  try {
    const [rows] = await db.query(
      "SELECT a.*, u.name AS user_name, u.role AS user_role FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.created_at DESC LIMIT 200"
    );
    return res.json({ data: rows });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  listDoctors,
  getDoctor,
  getDoctorProfile,
  updateDoctorProfile,
  listAvailability,
  createAvailability,
  updateAvailability,
  deleteAvailability,
  listAppointments,
  getAppointment,
  createAppointment,
  updateAppointment,
  deleteAppointment,
  listRecords,
  createRecord,
  updateRecord,
  requestConsultation,
  createConsultation,
  acceptConsultation,
  rejectConsultation,
  listConsultations,
  updateConsultation,
  sendConsultationMessage,
  listConsultationMessages,
  sendConsultationSignal,
  getConsultationSignals,
  listFiles,
  uploadMedicalFile,
  downloadMedicalFile,
  deleteMedicalFile,
  createFileMetadata,
  listNotifications,
  markNotification,
  markAllNotifications,
  dashboard,
  listAuditLogs,
  idForRole,
  logAction,
  notify
};
