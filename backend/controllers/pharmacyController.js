const crypto = require("crypto");
const db = require("../config/db");
const { idForRole, logAction, notify } = require("./coreController");
const {
  sendPrescriptionNotificationEmail,
  sendOrderNotificationEmail
} = require("../utils/emailService");

// Prescriptions
const listPrescriptions = async (req, res, next) => {
  try {
    const params = [];
    let sql = `SELECT p.*, pu.name AS patient_name, pu.email AS patient_email,
                      du.name AS doctor_name, d.specialization,
                      pi.id AS item_id, pi.medicine_name, pi.dosage, pi.frequency,
                      pi.duration, pi.quantity, pi.instructions AS item_instructions
               FROM prescriptions p
               JOIN patients pa ON pa.id = p.patient_id
               JOIN users pu ON pu.id = pa.user_id
               JOIN doctors d ON d.id = p.doctor_id
               JOIN users du ON du.id = d.user_id
               LEFT JOIN prescription_items pi ON pi.prescription_id = p.id`;

    if (req.user.role === "patient") {
      sql += " WHERE p.patient_id = ?";
      params.push(await idForRole(req.user.id, "patient"));
    } else if (req.user.role === "doctor") {
      sql += " WHERE p.doctor_id = ?";
      params.push(await idForRole(req.user.id, "doctor"));
    }

    sql += " ORDER BY p.created_at DESC";
    const [rows] = await db.query(sql, params);
    return res.json({ data: rows });
  } catch (error) {
    return next(error);
  }
};

const createPrescription = async (req, res, next) => {
  let connection;
  try {
    const doctorId = await idForRole(req.user.id, "doctor");
    const patientId = Number(req.body.patient_id);
    const { medicine_name, dosage, frequency, duration, quantity, instructions } = req.body;

    if (!doctorId || !patientId || !medicine_name || !dosage || !frequency || !duration || !quantity) {
      return res.status(400).json({
        message: "patient_id, medicine_name, dosage, frequency, duration, and quantity are required"
      });
    }

    const qty = parseInt(quantity, 10);
    if (!Number.isInteger(qty) || qty < 1) {
      return res.status(400).json({ message: "Quantity must be a positive integer" });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [patientRows] = await connection.query(
      "SELECT p.id, u.id AS user_id, u.name, u.email FROM patients p JOIN users u ON u.id = p.user_id WHERE p.id = ? LIMIT 1",
      [patientId]
    );

    if (!patientRows.length) {
      await connection.rollback();
      return res.status(404).json({ message: "Patient not found" });
    }

    const patientUser = patientRows[0];

    const [doctorRows] = await connection.query(
      "SELECT u.name FROM doctors d JOIN users u ON u.id = d.user_id WHERE d.id = ? LIMIT 1",
      [doctorId]
    );
    const doctorName = doctorRows[0]?.name || "Doctor";

    // Find medicine if exists
    const [medRows] = await connection.query(
      "SELECT id FROM medicines WHERE name = ? LIMIT 1",
      [medicine_name.trim()]
    );
    const medicineId = medRows.length ? medRows[0].id : null;

    const [result] = await connection.query(
      "INSERT INTO prescriptions (patient_id, doctor_id, instructions, status) VALUES (?, ?, ?, 'ACTIVE')",
      [patientId, doctorId, instructions || null]
    );

    await connection.query(
      "INSERT INTO prescription_items (prescription_id, medicine_id, medicine_name, dosage, frequency, duration, quantity, instructions) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [result.insertId, medicineId, medicine_name.trim(), dosage.trim(), frequency.trim(), duration.trim(), qty, instructions || null]
    );

    await connection.commit();

    await logAction(req, "CREATE", "prescription", result.insertId, { patientId, medicine_name });

    // In-app notifications
    await notify(
      patientUser.user_id,
      "prescription",
      "New Prescription Created",
      `Dr. ${doctorName} prescribed ${medicine_name} (${dosage}).`
    );

    // Email notification
    if (patientUser.email) {
      await sendPrescriptionNotificationEmail(patientUser.email, {
        patientName: patientUser.name,
        doctorName,
        medicineName: medicine_name,
        dosage,
        instructions
      });
    }

    return res.status(201).json({ data: { id: result.insertId }, message: "Prescription issued successfully" });
  } catch (error) {
    if (connection) {
      try { await connection.rollback(); } catch {}
    }
    return next(error);
  } finally {
    if (connection) connection.release();
  }
};

const updatePrescription = async (req, res, next) => {
  try {
    if (req.user.role === "pharmacist") {
      const allowedStatus = ["ACTIVE", "VERIFIED", "DISPENSED", "CANCELLED"];
      const newStatus = req.body.status || "VERIFIED";

      if (!allowedStatus.includes(newStatus)) {
        return res.status(400).json({ message: "Invalid prescription status" });
      }

      const [result] = await db.query(
        "UPDATE prescriptions SET status = ? WHERE id = ?",
        [newStatus, req.params.id]
      );

      if (!result.affectedRows) {
        return res.status(404).json({ message: "Prescription not found" });
      }

      await logAction(req, "UPDATE", "prescription", req.params.id, { status: newStatus });
      return res.json({ message: `Prescription status updated to ${newStatus}` });
    }

    // Doctor update
    const doctorId = await idForRole(req.user.id, "doctor");
    const [result] = await db.query(
      `UPDATE prescriptions p
       JOIN prescription_items pi ON pi.prescription_id = p.id
       SET p.instructions = COALESCE(?, p.instructions),
           pi.dosage = COALESCE(?, pi.dosage),
           pi.frequency = COALESCE(?, pi.frequency),
           pi.duration = COALESCE(?, pi.duration),
           pi.quantity = COALESCE(?, pi.quantity)
       WHERE p.id = ? AND p.doctor_id = ?`,
      [req.body.instructions, req.body.dosage, req.body.frequency, req.body.duration, req.body.quantity, req.params.id, doctorId]
    );

    if (!result.affectedRows) {
      return res.status(404).json({ message: "Prescription not found or not authorized to edit" });
    }

    await logAction(req, "UPDATE", "prescription", req.params.id);
    return res.json({ message: "Prescription updated successfully" });
  } catch (error) {
    return next(error);
  }
};

// Inventory & Medicines
const listInventory = async (req, res, next) => {
  try {
    const [rows] = await db.query(
      `SELECT i.*, m.name, m.category, m.description
       FROM inventory i
       JOIN medicines m ON m.id = i.medicine_id
       ORDER BY m.name ASC`
    );
    return res.json({ data: rows });
  } catch (error) {
    return next(error);
  }
};

const createMedicine = async (req, res, next) => {
  let connection;
  try {
    const { name, category, description, quantity, min_quantity, unit_price, expiry_date } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ message: "Medicine name is required" });
    }

    const qty = Math.max(0, parseInt(quantity, 10) || 0);
    const minQty = Math.max(0, parseInt(min_quantity, 10) || 0);
    const price = Math.max(0, parseFloat(unit_price) || 0);

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [medResult] = await connection.query(
      "INSERT INTO medicines (name, category, description) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE category = VALUES(category), description = VALUES(description)",
      [name.trim(), category || null, description || null]
    );

    const medicineId = medResult.insertId || (await connection.query("SELECT id FROM medicines WHERE name = ?", [name.trim()]))[0][0]?.id;

    await connection.query(
      `INSERT INTO inventory (medicine_id, quantity, min_quantity, unit_price, expiry_date)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE quantity = quantity + VALUES(quantity), min_quantity = VALUES(min_quantity), unit_price = VALUES(unit_price), expiry_date = COALESCE(VALUES(expiry_date), expiry_date)`,
      [medicineId, qty, minQty, price, expiry_date || null]
    );

    await connection.commit();
    await logAction(req, "CREATE", "medicine", medicineId, { name, qty, price });

    return res.status(201).json({ data: { id: medicineId }, message: "Medicine added to inventory successfully" });
  } catch (error) {
    if (connection) {
      try { await connection.rollback(); } catch {}
    }
    return next(error);
  } finally {
    if (connection) connection.release();
  }
};

const updateInventory = async (req, res, next) => {
  try {
    const quantity = parseInt(req.body.quantity, 10);
    if (!Number.isInteger(quantity) || quantity < 0) {
      return res.status(400).json({ message: "Quantity must be a non-negative integer" });
    }

    const [result] = await db.query(
      "UPDATE inventory SET quantity = ?, min_quantity = COALESCE(?, min_quantity), unit_price = COALESCE(?, unit_price), expiry_date = COALESCE(?, expiry_date) WHERE id = ?",
      [quantity, req.body.min_quantity, req.body.unit_price, req.body.expiry_date, req.params.id]
    );

    if (!result.affectedRows) {
      return res.status(404).json({ message: "Inventory record not found" });
    }

    await logAction(req, "UPDATE", "inventory", req.params.id, { quantity });
    return res.json({ message: "Inventory updated successfully" });
  } catch (error) {
    return next(error);
  }
};

// Orders
const listOrders = async (req, res, next) => {
  try {
    let sql = `SELECT o.*, u.name AS patient_name, u.email AS patient_email,
                      oi.id AS order_item_id, oi.medicine_name, oi.quantity AS item_quantity, oi.unit_price,
                      inv.id AS invoice_id, inv.status AS invoice_status,
                      p.reference AS payment_reference, p.payment_method
               FROM orders o
               JOIN patients pa ON pa.id = o.patient_id
               JOIN users u ON u.id = pa.user_id
               LEFT JOIN order_items oi ON oi.order_id = o.id
               LEFT JOIN invoices inv ON inv.order_id = o.id
               LEFT JOIN payments p ON p.invoice_id = inv.id`;
    const params = [];

    if (req.user.role === "patient") {
      sql += " WHERE o.patient_id = ?";
      params.push(await idForRole(req.user.id, "patient"));
    }

    sql += " ORDER BY o.created_at DESC";
    const [rows] = await db.query(sql, params);
    return res.json({ data: rows });
  } catch (error) {
    return next(error);
  }
};

const createOrder = async (req, res, next) => {
  let connection;
  try {
    const patientId = await idForRole(req.user.id, "patient");
    if (!patientId) {
      return res.status(403).json({ message: "Patient profile required to place orders" });
    }

    const item = req.body.item || req.body;
    const medicineName = String(item.medicine_name || "").trim();
    const quantity = parseInt(item.quantity, 10) || 1;

    if (!medicineName || quantity < 1) {
      return res.status(400).json({ message: "medicine_name and a valid quantity (at least 1) are required" });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    // Check inventory stock with lock
    const [invRows] = await connection.query(
      `SELECT i.id AS inventory_id, i.quantity, i.unit_price, m.id AS medicine_id, m.name
       FROM inventory i
       JOIN medicines m ON m.id = i.medicine_id
       WHERE m.name = ? FOR UPDATE`,
      [medicineName]
    );

    if (!invRows.length) {
      await connection.rollback();
      return res.status(404).json({ message: `Medicine "${medicineName}" is not available in our pharmacy` });
    }

    const inventoryItem = invRows[0];

    if (inventoryItem.quantity < quantity) {
      await connection.rollback();
      return res.status(400).json({
        message: `Insufficient stock for ${medicineName}. Available stock: ${inventoryItem.quantity}`
      });
    }

    // Server-verified unit price
    const unitPrice = Number(inventoryItem.unit_price);
    const totalAmount = unitPrice * quantity;

    // Deduct stock immediately to prevent race conditions & negative stock
    const [stockUpdate] = await connection.query(
      "UPDATE inventory SET quantity = quantity - ? WHERE id = ? AND quantity >= ?",
      [quantity, inventoryItem.inventory_id, quantity]
    );

    if (!stockUpdate.affectedRows) {
      await connection.rollback();
      return res.status(400).json({ message: "Could not reserve stock. Please try again." });
    }

    // Create Order
    const [orderResult] = await connection.query(
      "INSERT INTO orders (patient_id, total_amount, status) VALUES (?, ?, 'PENDING')",
      [patientId, totalAmount]
    );
    const orderId = orderResult.insertId;

    // Create Order Item
    await connection.query(
      "INSERT INTO order_items (order_id, medicine_id, medicine_name, quantity, unit_price) VALUES (?, ?, ?, ?, ?)",
      [orderId, inventoryItem.medicine_id, medicineName, quantity, unitPrice]
    );

    // Create Invoice
    const [invoiceResult] = await connection.query(
      "INSERT INTO invoices (patient_id, order_id, amount, status) VALUES (?, ?, ?, 'PENDING')",
      [patientId, orderId, totalAmount]
    );
    const invoiceId = invoiceResult.insertId;

    await connection.commit();

    await logAction(req, "CREATE", "order", orderId, { medicineName, quantity, totalAmount });

    // Notify patient
    await notify(
      req.user.id,
      "order",
      "Order Placed",
      `Your order #${orderId} for ${quantity}x ${medicineName} ($${totalAmount.toFixed(2)}) has been created. Invoice #${invoiceId} generated.`
    );

    if (req.user.email) {
      await sendOrderNotificationEmail(req.user.email, {
        orderId,
        status: "PENDING",
        totalAmount
      });
    }

    return res.status(201).json({
      data: {
        id: orderId,
        invoice_id: invoiceId,
        total_amount: totalAmount,
        status: "PENDING"
      },
      message: "Order placed successfully. Please proceed with payment."
    });
  } catch (error) {
    if (connection) {
      try { await connection.rollback(); } catch {}
    }
    return next(error);
  } finally {
    if (connection) connection.release();
  }
};

const updateOrder = async (req, res, next) => {
  let connection;
  try {
    const allowed = ["PENDING", "CONFIRMED", "PREPARING", "READY", "DISPATCHED", "DELIVERED", "CANCELLED"];
    const status = String(req.body.status || "").toUpperCase();

    if (!allowed.includes(status)) {
      return res.status(400).json({ message: "Invalid order status value" });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [orderRows] = await connection.query(
      `SELECT o.*, u.id AS user_id, u.email, u.name AS patient_name
       FROM orders o
       JOIN patients p ON p.id = o.patient_id
       JOIN users u ON u.id = p.user_id
       WHERE o.id = ? FOR UPDATE`,
      [req.params.id]
    );

    if (!orderRows.length) {
      await connection.rollback();
      return res.status(404).json({ message: "Order not found" });
    }

    const order = orderRows[0];

    // If order is cancelled, safely restore the reserved stock
    if (status === "CANCELLED" && order.status !== "CANCELLED") {
      const [items] = await connection.query(
        "SELECT medicine_id, quantity FROM order_items WHERE order_id = ?",
        [order.id]
      );
      for (const item of items) {
        if (item.medicine_id) {
          await connection.query(
            "UPDATE inventory SET quantity = quantity + ? WHERE medicine_id = ?",
            [item.quantity, item.medicine_id]
          );
        }
      }
    }

    await connection.query("UPDATE orders SET status = ? WHERE id = ?", [status, req.params.id]);

    // If delivered by a pharmacist, log the transaction
    const pharmacistId = await idForRole(req.user.id, "pharmacist");
    if (status === "DELIVERED" && pharmacistId) {
      await connection.query(
        "INSERT INTO pharmacy_transactions (order_id, pharmacist_id, amount, status) VALUES (?, ?, ?, 'DISPENSED')",
        [req.params.id, pharmacistId, order.total_amount, "DISPENSED"]
      );
    }

    await connection.commit();

    await logAction(req, "UPDATE", "order", req.params.id, { status });

    await notify(
      order.user_id,
      "order",
      `Order #${order.id} Updated`,
      `Your medicine order status is now: ${status}`
    );

    if (order.email) {
      await sendOrderNotificationEmail(order.email, {
        orderId: order.id,
        status,
        totalAmount: order.total_amount
      });
    }

    return res.json({ message: `Order updated to ${status}` });
  } catch (error) {
    if (connection) {
      try { await connection.rollback(); } catch {}
    }
    return next(error);
  } finally {
    if (connection) connection.release();
  }
};

// Invoices & Payments
const listInvoices = async (req, res, next) => {
  try {
    let sql = `SELECT i.*, o.status AS order_status, u.name AS patient_name,
                      p.reference AS payment_reference, p.payment_method
               FROM invoices i
               JOIN patients pa ON pa.id = i.patient_id
               JOIN users u ON u.id = pa.user_id
               LEFT JOIN orders o ON o.id = i.order_id
               LEFT JOIN payments p ON p.invoice_id = i.id`;
    const params = [];

    if (req.user.role === "patient") {
      sql += " WHERE i.patient_id = ?";
      params.push(await idForRole(req.user.id, "patient"));
    }

    sql += " ORDER BY i.created_at DESC";
    const [rows] = await db.query(sql, params);
    return res.json({ data: rows });
  } catch (error) {
    return next(error);
  }
};

const mockPayment = async (req, res, next) => {
  let connection;
  try {
    const invoiceId = Number(req.body.invoice_id);
    const patientId = await idForRole(req.user.id, "patient");

    if (!invoiceId || !patientId) {
      return res.status(400).json({ message: "Valid invoice_id is required" });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [invoices] = await connection.query(
      "SELECT * FROM invoices WHERE id = ? AND patient_id = ? LIMIT 1 FOR UPDATE",
      [invoiceId, patientId]
    );

    if (!invoices.length) {
      await connection.rollback();
      return res.status(404).json({ message: "Invoice not found or unauthorized" });
    }

    const invoice = invoices[0];

    // Prevent duplicate payments
    if (invoice.status === "PAID") {
      await connection.rollback();
      return res.status(400).json({ message: "This invoice has already been paid" });
    }

    // Check if live gateway is configured (e.g. STRIPE_SECRET_KEY)
    const isLiveGateway = Boolean(process.env.STRIPE_SECRET_KEY && req.body.payment_intent_id);
    const paymentStatus = req.body.status === "FAILED" ? "FAILED" : "PAID";
    const paymentMethod = req.body.payment_method || (isLiveGateway ? "Stripe Gateway" : "Simulated Card (Mock)");

    // Secure transaction reference
    const reference = isLiveGateway
      ? `LIVE-${req.body.payment_intent_id}`
      : `MOCK-${Date.now()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

    // Record payment
    await connection.query(
      "INSERT INTO payments (order_id, invoice_id, amount, payment_method, status, reference) VALUES (?, ?, ?, ?, ?, ?)",
      [invoice.order_id || null, invoiceId, invoice.amount, paymentMethod, paymentStatus, reference]
    );

    // Update invoice status
    await connection.query("UPDATE invoices SET status = ? WHERE id = ?", [paymentStatus, invoiceId]);

    // If order was attached and payment succeeded, confirm order
    if (invoice.order_id && paymentStatus === "PAID") {
      await connection.query(
        "UPDATE orders SET status = 'CONFIRMED' WHERE id = ? AND status = 'PENDING'",
        [invoice.order_id]
      );
    }

    await connection.commit();

    await logAction(req, "PAYMENT", "invoice", invoiceId, { reference, amount: invoice.amount, status: paymentStatus });

    await notify(
      req.user.id,
      "payment",
      `Payment ${paymentStatus}`,
      `Payment of $${Number(invoice.amount).toFixed(2)} for Invoice #${invoiceId} was recorded (${paymentStatus}). Reference: ${reference}`
    );

    return res.status(201).json({
      data: {
        invoice_id: invoiceId,
        amount: invoice.amount,
        status: paymentStatus,
        reference,
        is_mock: !isLiveGateway,
        gateway_mode: isLiveGateway ? "live" : "simulation"
      },
      message: paymentStatus === "PAID"
        ? (isLiveGateway ? "Live payment processed successfully" : "Payment simulation successful. Invoice marked as PAID.")
        : "Payment failed to process"
    });
  } catch (error) {
    if (connection) {
      try { await connection.rollback(); } catch {}
    }
    return next(error);
  } finally {
    if (connection) connection.release();
  }
};

// Pharmacist Profile & Transactions
const getPharmacistProfile = async (req, res, next) => {
  try {
    const [rows] = await db.query(
      "SELECT p.*, u.name, u.email, u.phone FROM pharmacists p JOIN users u ON u.id = p.user_id WHERE p.user_id = ?",
      [req.user.id]
    );
    if (!rows.length) return res.status(404).json({ message: "Pharmacist profile not found" });
    return res.json({ data: rows[0] });
  } catch (error) {
    return next(error);
  }
};

const updatePharmacistProfile = async (req, res, next) => {
  try {
    await db.query(
      "UPDATE users SET name = COALESCE(?, name), phone = COALESCE(?, phone) WHERE id = ?",
      [req.body.name, req.body.phone, req.user.id]
    );
    const [result] = await db.query(
      "UPDATE pharmacists SET license_number = COALESCE(?, license_number), facility = COALESCE(?, facility), name = COALESCE(?, name) WHERE user_id = ?",
      [req.body.license_number, req.body.facility, req.body.name, req.user.id]
    );
    if (!result.affectedRows) return res.status(404).json({ message: "Pharmacist profile not found" });
    return res.json({ message: "Pharmacist profile updated" });
  } catch (error) {
    return next(error);
  }
};

const listTransactions = async (req, res, next) => {
  try {
    const pharmacistId = await idForRole(req.user.id, "pharmacist");
    const [rows] = await db.query(
      `SELECT pt.*, o.total_amount, u.name AS patient_name
       FROM pharmacy_transactions pt
       JOIN orders o ON o.id = pt.order_id
       JOIN patients p ON p.id = o.patient_id
       JOIN users u ON u.id = p.user_id
       WHERE pt.pharmacist_id = ?
       ORDER BY pt.created_at DESC`,
      [pharmacistId]
    );
    return res.json({ data: rows });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  listPrescriptions,
  createPrescription,
  updatePrescription,
  listInventory,
  createMedicine,
  updateInventory,
  listOrders,
  createOrder,
  updateOrder,
  listInvoices,
  mockPayment,
  getPharmacistProfile,
  updatePharmacistProfile,
  listTransactions
};
