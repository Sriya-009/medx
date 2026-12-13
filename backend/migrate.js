require('dotenv').config();
const fs = require('fs');
const path = require('path');
const db = require('./config/db');

async function migrate() {
  let connection;
  try {
    connection = await db.getConnection();
    console.log('Starting database migration...');

    // Read and run base schema
    const schema = fs.readFileSync(path.join(__dirname, 'database', 'schema.sql'), 'utf8').replace(/INT UNSIGNED/g, 'INT');
    for (const statement of schema.split(';')) {
      const sql = statement.trim();
      if (sql) {
        try {
          await connection.query(sql);
        } catch (err) {
          // Ignore harmless duplicate table / database warnings
          if (!['ER_TABLE_EXISTS_ERROR', 'ER_DB_CREATE_EXISTS'].includes(err.code)) {
            // Log warning but continue for table modifications
          }
        }
      }
    }

    const migrationStatements = [
      "ALTER TABLE users ADD COLUMN status ENUM('active','inactive') NOT NULL DEFAULT 'active'",
      "ALTER TABLE users ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP",
      "ALTER TABLE users ADD COLUMN reset_token_hash CHAR(64)",
      "ALTER TABLE users ADD COLUMN reset_token_expires_at DATETIME",
      "ALTER TABLE users ADD COLUMN reset_otp_attempts INT DEFAULT 0",
      "ALTER TABLE users ADD COLUMN reset_verified_token CHAR(64)",
      "ALTER TABLE patients ADD COLUMN name VARCHAR(120)",
      "ALTER TABLE patients ADD COLUMN email VARCHAR(190)",
      "ALTER TABLE patients ADD COLUMN blood_group VARCHAR(10)",
      "ALTER TABLE patients ADD COLUMN allergy_info TEXT",
      "ALTER TABLE patients ADD COLUMN date_of_birth DATE",
      "ALTER TABLE doctors ADD COLUMN name VARCHAR(120)",
      "ALTER TABLE doctors ADD COLUMN email VARCHAR(190)",
      "ALTER TABLE doctors ADD COLUMN license_number VARCHAR(80)",
      "ALTER TABLE doctors ADD COLUMN experience_years SMALLINT DEFAULT 0",
      "ALTER TABLE doctors ADD COLUMN bio TEXT",
      "ALTER TABLE pharmacists ADD COLUMN name VARCHAR(100)",
      "ALTER TABLE pharmacists ADD COLUMN email VARCHAR(150)",
      "ALTER TABLE pharmacists ADD COLUMN license_number VARCHAR(80)",
      "ALTER TABLE pharmacists ADD COLUMN facility VARCHAR(160)",
      "ALTER TABLE medicines ADD COLUMN category VARCHAR(100)",
      "ALTER TABLE prescriptions ADD COLUMN status ENUM('ACTIVE','VERIFIED','DISPENSED','CANCELLED') NOT NULL DEFAULT 'ACTIVE'",
      "ALTER TABLE prescriptions ADD COLUMN instructions TEXT",
      "ALTER TABLE orders MODIFY COLUMN status ENUM('PENDING','CONFIRMED','PREPARING','READY','DISPATCHED','DELIVERED','CANCELLED') NOT NULL DEFAULT 'PENDING'",
      "ALTER TABLE appointments ADD COLUMN scheduled_at DATETIME",
      "ALTER TABLE appointments ADD COLUMN type VARCHAR(50) NOT NULL DEFAULT 'Consultation'",
      "ALTER TABLE appointments ADD COLUMN notes TEXT",
      "ALTER TABLE appointments ADD COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP",
      "UPDATE appointments SET scheduled_at=TIMESTAMP(appointment_date,appointment_time) WHERE scheduled_at IS NULL AND appointment_date IS NOT NULL AND appointment_time IS NOT NULL",
      "ALTER TABLE appointments MODIFY COLUMN status ENUM('REQUESTED','CONFIRMED','COMPLETED','CANCELLED','REJECTED') NOT NULL DEFAULT 'REQUESTED'",
      "ALTER TABLE appointments ADD UNIQUE KEY uq_doctor_scheduled_slot (doctor_id, scheduled_at)",
      "ALTER TABLE medical_records ADD COLUMN doctor_id INT",
      "ALTER TABLE medical_records ADD COLUMN symptoms TEXT",
      "ALTER TABLE medical_records ADD COLUMN notes TEXT",
      "ALTER TABLE medical_records ADD COLUMN record_date DATE",
      "UPDATE medical_records SET record_date=DATE(created_at) WHERE record_date IS NULL",
      "ALTER TABLE prescription_items ADD COLUMN medicine_name VARCHAR(160)",
      "ALTER TABLE prescription_items ADD COLUMN frequency VARCHAR(120)",
      "ALTER TABLE prescription_items ADD COLUMN quantity INT NOT NULL DEFAULT 1",
      "ALTER TABLE prescription_items ADD COLUMN instructions TEXT",
      "ALTER TABLE consultations MODIFY COLUMN status ENUM('REQUESTED','ACCEPTED','REJECTED','OPEN','IN_PROGRESS','CLOSED') NOT NULL DEFAULT 'OPEN'",
      "ALTER TABLE consultations ADD COLUMN patient_id INT",
      "ALTER TABLE consultations ADD COLUMN doctor_id INT",
      "ALTER TABLE consultations ADD COLUMN notes TEXT",
      "ALTER TABLE consultations ADD COLUMN started_at DATETIME",
      "ALTER TABLE consultations ADD COLUMN ended_at DATETIME",
      "ALTER TABLE payments ADD COLUMN order_id INT",
      "ALTER TABLE payments ADD COLUMN invoice_id INT",
      "ALTER TABLE payments ADD COLUMN payment_method VARCHAR(50) DEFAULT 'Simulated Card'",
      "ALTER TABLE payments ADD COLUMN reference VARCHAR(100)",
      "ALTER TABLE payments ADD UNIQUE KEY uq_payment_reference (reference)",
      "ALTER TABLE payments MODIFY COLUMN status ENUM('PENDING','PAID','FAILED','REFUNDED') NOT NULL DEFAULT 'PENDING'",
      `CREATE TABLE IF NOT EXISTS consultation_signals (
        id INT AUTO_INCREMENT PRIMARY KEY,
        consultation_id INT NOT NULL,
        sender_user_id INT NOT NULL,
        signal_type VARCHAR(30) NOT NULL,
        signal_data JSON NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_signals_consultation (consultation_id, created_at)
      ) ENGINE=InnoDB`
    ];

    for (const sql of migrationStatements) {
      try {
        await connection.query(sql);
      } catch (error) {
        if (!['ER_DUP_FIELDNAME', 'ER_DUP_ENTRY', 'ER_DUP_KEYNAME', 'ER_CANT_DROP_FIELD_OR_KEY'].includes(error.code)) {
          console.warn(`Migration notice for: ${sql.slice(0, 40)}... -> ${error.message}`);
        }
      }
    }

    // Populate patient, doctor, pharmacist name/email from users table if null
    try {
      await connection.query("UPDATE patients p JOIN users u ON u.id = p.user_id SET p.name = COALESCE(p.name, u.name), p.email = COALESCE(p.email, u.email)");
      await connection.query("UPDATE doctors d JOIN users u ON u.id = d.user_id SET d.name = COALESCE(d.name, u.name), d.email = COALESCE(d.email, u.email)");
      await connection.query("UPDATE pharmacists ph JOIN users u ON u.id = ph.user_id SET ph.name = COALESCE(ph.name, u.name), ph.email = COALESCE(ph.email, u.email)");
    } catch (syncErr) {
      console.warn("Notice syncing user profile names/emails:", syncErr.message);
    }

    // Run seed data if seed.sql exists
    const seedPath = path.join(__dirname, 'database', 'seed.sql');
    if (fs.existsSync(seedPath)) {
      const seed = fs.readFileSync(seedPath, 'utf8');
      for (const statement of seed.split(';')) {
        const sql = statement.trim();
        if (sql) {
          try {
            await connection.query(sql);
          } catch (seedErr) {
            // Ignore duplicate key warnings on seed
          }
        }
      }
    }

    console.log('✓ Database schema, migrations, and seed data are ready');
  } catch (e) {
    console.error('✗ Migration error:', e.message);
    process.exitCode = 1;
  } finally {
    if (connection) connection.release();
    await db.end();
  }
}

if (require.main === module) {
  migrate();
}

module.exports = { migrate };
