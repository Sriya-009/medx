const bcrypt = require("bcrypt");
const crypto = require("crypto");
const db = require("../config/db");
const { generateToken } = require("../utils/jwt");
const { sendPasswordResetOtpEmail, sendPasswordResetSuccessEmail } = require("../utils/emailService");

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const passwordPattern = /^.{8,}$/;

const requestPasswordReset = async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const phone = String(req.body.phone || "").trim();

    if (!email && !phone) {
      return res.status(400).json({ message: "Registered email is required" });
    }

    let rows;
    if (email) {
      [rows] = await db.query("SELECT id, email, name FROM users WHERE email = ? LIMIT 1", [email]);
    } else {
      [rows] = await db.query("SELECT id, email, name FROM users WHERE phone = ? LIMIT 1", [phone]);
    }

    if (rows.length > 0) {
      const user = rows[0];
      const otp = crypto.randomInt(100000, 1000000).toString();
      const otpHash = crypto.createHash("sha256").update(otp).digest("hex");

      await db.query(
        "UPDATE users SET reset_token_hash = ?, reset_token_expires_at = DATE_ADD(NOW(), INTERVAL 15 MINUTE), reset_otp_attempts = 0, reset_verified_token = NULL WHERE id = ?",
        [otpHash, user.id]
      );

      // Deliver OTP via configured email provider
      if (user.email) {
        await sendPasswordResetOtpEmail(user.email, otp);
      }
    }

    // Always return constant message to prevent account enumeration
    return res.status(200).json({
      message: "If an account matches, a reset code has been sent."
    });
  } catch (error) {
    console.error("Password reset request error:", error);
    return res.status(500).json({ message: "Unable to start password reset" });
  }
};

const verifyResetOtp = async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const phone = String(req.body.phone || "").trim();
    const otp = String(req.body.otp || "").trim();

    if ((!email && !phone) || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ message: "Valid account identifier and 6-digit OTP are required" });
    }

    let rows;
    if (email) {
      [rows] = await db.query("SELECT id, reset_token_hash, reset_token_expires_at, reset_otp_attempts FROM users WHERE email = ? LIMIT 1", [email]);
    } else {
      [rows] = await db.query("SELECT id, reset_token_hash, reset_token_expires_at, reset_otp_attempts FROM users WHERE phone = ? LIMIT 1", [phone]);
    }

    if (!rows.length) {
      return res.status(400).json({ message: "Invalid or expired reset code" });
    }

    const user = rows[0];

    // Attempt limit check (maximum 5 failed attempts)
    if ((user.reset_otp_attempts || 0) >= 5) {
      await db.query("UPDATE users SET reset_token_hash = NULL, reset_token_expires_at = NULL WHERE id = ?", [user.id]);
      return res.status(400).json({ message: "Too many failed attempts. Please request a new OTP." });
    }

    const now = new Date();
    if (!user.reset_token_expires_at || new Date(user.reset_token_expires_at) < now) {
      return res.status(400).json({ message: "Reset code has expired. Please request a new one." });
    }

    const otpHash = crypto.createHash("sha256").update(otp).digest("hex");
    if (user.reset_token_hash !== otpHash) {
      await db.query("UPDATE users SET reset_otp_attempts = reset_otp_attempts + 1 WHERE id = ?", [user.id]);
      return res.status(400).json({ message: "Invalid reset code" });
    }

    // OTP is valid: issue a secure single-use reset verification token
    const rawResetToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawResetToken).digest("hex");

    await db.query(
      "UPDATE users SET reset_token_hash = NULL, reset_verified_token = ?, reset_token_expires_at = DATE_ADD(NOW(), INTERVAL 15 MINUTE) WHERE id = ?",
      [tokenHash, user.id]
    );

    return res.status(200).json({
      message: "OTP verified successfully. You may now set a new password.",
      resetToken: rawResetToken
    });
  } catch (error) {
    console.error("OTP verification error:", error);
    return res.status(500).json({ message: "Unable to verify OTP" });
  }
};

const resetPassword = async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const phone = String(req.body.phone || "").trim();
    const otp = String(req.body.otp || "").trim();
    const resetToken = String(req.body.resetToken || req.body.reset_token || "").trim();
    const password = String(req.body.password || "");

    if (!passwordPattern.test(password)) {
      return res.status(400).json({ message: "Password must be at least 8 characters long" });
    }

    if (!email && !phone) {
      return res.status(400).json({ message: "Email or phone number is required" });
    }

    let rows;
    if (email) {
      [rows] = await db.query(
        "SELECT id, email, reset_token_hash, reset_verified_token, reset_token_expires_at, reset_otp_attempts FROM users WHERE email = ? LIMIT 1",
        [email]
      );
    } else {
      [rows] = await db.query(
        "SELECT id, email, reset_token_hash, reset_verified_token, reset_token_expires_at, reset_otp_attempts FROM users WHERE phone = ? LIMIT 1",
        [phone]
      );
    }

    if (!rows.length) {
      return res.status(400).json({ message: "Invalid or expired reset session" });
    }

    const user = rows[0];
    const now = new Date();

    if (!user.reset_token_expires_at || new Date(user.reset_token_expires_at) < now) {
      return res.status(400).json({ message: "Password reset session has expired" });
    }

    let isAuthorized = false;

    // Verify via resetToken if provided
    if (resetToken && user.reset_verified_token) {
      const tokenHash = crypto.createHash("sha256").update(resetToken).digest("hex");
      if (user.reset_verified_token === tokenHash) {
        isAuthorized = true;
      }
    }

    // Backwards-compatible direct OTP submission
    if (!isAuthorized && otp && user.reset_token_hash) {
      if ((user.reset_otp_attempts || 0) >= 5) {
        await db.query("UPDATE users SET reset_token_hash = NULL, reset_token_expires_at = NULL WHERE id = ?", [user.id]);
        return res.status(400).json({ message: "Too many failed attempts. Please request a new OTP." });
      }

      const otpHash = crypto.createHash("sha256").update(otp).digest("hex");
      if (user.reset_token_hash === otpHash) {
        isAuthorized = true;
      } else {
        await db.query("UPDATE users SET reset_otp_attempts = reset_otp_attempts + 1 WHERE id = ?", [user.id]);
      }
    }

    if (!isAuthorized) {
      return res.status(400).json({ message: "Invalid or expired reset code" });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await db.query(
      "UPDATE users SET password = ?, reset_token_hash = NULL, reset_verified_token = NULL, reset_token_expires_at = NULL, reset_otp_attempts = 0 WHERE id = ?",
      [passwordHash, user.id]
    );

    if (user.email) {
      await sendPasswordResetSuccessEmail(user.email);
    }

    return res.status(200).json({ message: "Password reset successful" });
  } catch (error) {
    console.error("Password reset error:", error);
    return res.status(500).json({ message: "Unable to reset password" });
  }
};

const signup = async (req, res) => {
  let connection;

  try {
    const { name, email, password, role, phone, specialization } = req.body;

    if (!name || !email || !password || !emailPattern.test(String(email).trim())) {
      return res.status(400).json({ message: "Valid name, email, and password are required" });
    }

    if (!passwordPattern.test(password)) {
      return res.status(400).json({ message: "Password must be at least 8 characters" });
    }

    const normalizedRole = String(role || "patient").trim().toLowerCase();
    const allowedRoles = new Set(["patient", "doctor", "pharmacist"]);
    const roleToStore = allowedRoles.has(normalizedRole) ? normalizedRole : "patient";
    const phoneToStore = phone ? String(phone).trim() : null;
    const specializationToStore = specialization ? String(specialization).trim() : null;

    if (roleToStore === "doctor" && !specializationToStore) {
      return res.status(400).json({ message: "Specialization is required for doctor registration" });
    }

    const approvalStatus = roleToStore === "patient" ? "approved" : "pending";

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [existingUsers] = await connection.query(
      "SELECT id FROM users WHERE email = ? LIMIT 1",
      [email]
    );

    if (existingUsers.length > 0) {
      await connection.rollback();
      return res.status(409).json({ message: "Email already registered" });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const [insertResult] = await connection.query(
      "INSERT INTO users (name, email, password, role, phone, approval_status, status) VALUES (?, ?, ?, ?, ?, ?, 'active')",
      [name, email, hashedPassword, roleToStore, phoneToStore, approvalStatus]
    );

    const userId = insertResult.insertId;

    // Gracefully insert into corresponding role table matching existing columns
    if (roleToStore === "patient") {
      try {
        await connection.query(
          "INSERT INTO patients (user_id, name, email) VALUES (?, ?, ?)",
          [userId, name, email]
        );
      } catch (err) {
        await connection.query(
          "INSERT INTO patients (user_id) VALUES (?)",
          [userId]
        );
      }
    } else if (roleToStore === "doctor") {
      try {
        await connection.query(
          "INSERT INTO doctors (user_id, name, email, specialization) VALUES (?, ?, ?, ?)",
          [userId, name, email, specializationToStore]
        );
      } catch (err) {
        await connection.query(
          "INSERT INTO doctors (user_id, specialization) VALUES (?, ?)",
          [userId, specializationToStore]
        );
      }
    } else if (roleToStore === "pharmacist") {
      try {
        await connection.query(
          "INSERT INTO pharmacists (user_id, name, email) VALUES (?, ?, ?)",
          [userId, name, email]
        );
      } catch (err) {
        await connection.query(
          "INSERT INTO pharmacists (user_id) VALUES (?)",
          [userId]
        );
      }
    }

    await connection.commit();

    const user = {
      id: userId,
      name,
      email,
      role: roleToStore,
      phone: phoneToStore,
      approval_status: approvalStatus
    };

    if (roleToStore === "doctor") {
      user.specialization = specializationToStore;
    }

    const token = approvalStatus === "approved" ? generateToken(user) : null;

    return res.status(201).json({
      message: approvalStatus === "approved"
        ? "Signup successful! Redirecting to dashboard..."
        : "Account created. Waiting for admin approval.",
      token,
      user,
      approval_status: approvalStatus
    });
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch {
        // No-op
      }
    }

    if (error && error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ message: "Email already registered" });
    }

    console.error("Signup error:", error);
    return res.status(500).json({ message: "Database error during signup" });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const [rows] = await db.query(
      "SELECT id, name, email, password, role, approval_status, status FROM users WHERE email = ? LIMIT 1",
      [String(email).trim().toLowerCase()]
    );

    if (rows.length === 0) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const userFromDb = rows[0];

    if (userFromDb.status === "inactive") {
      return res.status(403).json({ message: "Your account is deactivated. Please contact administrator." });
    }

    const isPasswordValid = await bcrypt.compare(password, userFromDb.password);

    if (!isPasswordValid) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    if (userFromDb.approval_status === "rejected") {
      return res.status(403).json({ message: "Your account has been rejected. Please contact administrator." });
    }

    if (userFromDb.approval_status === "pending") {
      return res.status(403).json({ message: "Your account is pending admin approval. Please wait." });
    }

    const user = {
      id: userFromDb.id,
      name: userFromDb.name,
      email: userFromDb.email,
      role: userFromDb.role || "patient",
      approval_status: userFromDb.approval_status
    };

    const token = generateToken(user);

    return res.status(200).json({
      message: "Login successful",
      token,
      user
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ message: "Server error during login" });
  }
};

module.exports = {
  signup,
  login,
  requestPasswordReset,
  verifyResetOtp,
  resetPassword
};
