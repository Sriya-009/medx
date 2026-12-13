const bcrypt = require("bcrypt");
const db = require("../config/db");

const ensureDefaultAdminUser = async () => {
  try {
    const adminEmail = process.env.ADMIN_EMAIL || "admin1@gmail.com";
    const adminPassword = process.env.ADMIN_PASSWORD || "Admin@Secure2026!";
    const adminName = process.env.ADMIN_NAME || "System Administrator";

    const [rows] = await db.query(
      "SELECT id FROM users WHERE email = ? LIMIT 1",
      [adminEmail]
    );

    if (rows.length > 0) {
      return;
    }

    const hashedPassword = await bcrypt.hash(adminPassword, 12);
    await db.query(
      "INSERT INTO users (name, email, password, role, approval_status, status) VALUES (?, ?, ?, 'admin', 'approved', 'active')",
      [adminName, adminEmail, hashedPassword]
    );

    console.log("Administrator initialized securely via environment configuration");
  } catch (error) {
    console.error("Error during admin initialization:", error.message);
    throw error;
  }
};

module.exports = {
  ensureDefaultAdminUser
};
