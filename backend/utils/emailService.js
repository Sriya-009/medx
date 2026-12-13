const nodemailer = require("nodemailer");

let transporter = null;

const getTransporter = () => {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT) || 587;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const secure = process.env.SMTP_SECURE === "true" || port === 465;

  if (host && user && pass) {
    transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass }
    });
  }

  return transporter;
};

const sendEmail = async ({ to, subject, html, text }) => {
  const from = process.env.EMAIL_FROM || "Virtual Medical System <noreply@virtualmed.local>";
  const mailer = getTransporter();

  if (mailer) {
    try {
      const info = await mailer.sendMail({
        from,
        to,
        subject,
        text: text || html?.replace(/<[^>]*>/g, ""),
        html
      });
      return { success: true, messageId: info.messageId };
    } catch (err) {
      console.error(`Email delivery failure to ${to}:`, err.message);
      return { success: false, error: err.message };
    }
  }

  // Safe fallback when SMTP is not configured in dev/test
  if (process.env.NODE_ENV !== "test") {
    console.log(`[Email Service Mock] Delivered email to: ${to} | Subject: "${subject}"`);
  }
  return { success: true, simulated: true };
};

const sendPasswordResetOtpEmail = async (to, otp) => {
  return sendEmail({
    to,
    subject: "Your Password Reset OTP - Virtual Medical System",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
        <h2 style="color: #0d9488;">Virtual Medical System</h2>
        <p>Hello,</p>
        <p>You requested a password reset for your account. Please use the following One-Time Password (OTP) to reset your password:</p>
        <div style="background-color: #f1f5f9; padding: 16px; text-align: center; border-radius: 6px; margin: 20px 0;">
          <span style="font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #0f172a;">${otp}</span>
        </div>
        <p style="color: #64748b; font-size: 14px;">This OTP is valid for <strong>15 minutes</strong>. Do not share this code with anyone.</p>
        <p style="color: #64748b; font-size: 14px;">If you did not request this, please ignore this email or contact support immediately.</p>
      </div>
    `
  });
};

const sendPasswordResetSuccessEmail = async (to) => {
  return sendEmail({
    to,
    subject: "Password Reset Successful - Virtual Medical System",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
        <h2 style="color: #0d9488;">Virtual Medical System</h2>
        <p>Hello,</p>
        <p>Your account password was successfully updated. If you did not make this change, please contact support right away.</p>
      </div>
    `
  });
};

const sendAppointmentNotificationEmail = async (to, { title, patientName, doctorName, scheduledAt, status, notes }) => {
  return sendEmail({
    to,
    subject: `Appointment Update: ${status} - Virtual Medical System`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
        <h2 style="color: #0d9488;">Virtual Medical System</h2>
        <h3>${title}</h3>
        <p><strong>Patient:</strong> ${patientName}</p>
        <p><strong>Doctor:</strong> ${doctorName}</p>
        <p><strong>Scheduled At:</strong> ${scheduledAt}</p>
        <p><strong>Status:</strong> ${status}</p>
        ${notes ? `<p><strong>Notes:</strong> ${notes}</p>` : ""}
      </div>
    `
  });
};

const sendAccountApprovalStatusEmail = async (to, { name, role, status, reason }) => {
  return sendEmail({
    to,
    subject: `Account Status Update: ${status.toUpperCase()} - Virtual Medical System`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
        <h2 style="color: #0d9488;">Virtual Medical System</h2>
        <p>Hello ${name},</p>
        <p>Your registration request as a <strong>${role}</strong> has been <strong>${status}</strong> by the administrator.</p>
        ${reason ? `<p><strong>Note:</strong> ${reason}</p>` : ""}
        ${status === "approved" ? "<p>You can now log in to your dashboard.</p>" : "<p>If you believe this was an error, please reach out to administration.</p>"}
      </div>
    `
  });
};

const sendPrescriptionNotificationEmail = async (to, { patientName, doctorName, medicineName, dosage, instructions }) => {
  return sendEmail({
    to,
    subject: "New Prescription Issued - Virtual Medical System",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
        <h2 style="color: #0d9488;">Virtual Medical System</h2>
        <p>Hello ${patientName},</p>
        <p>Dr. ${doctorName} has issued a new prescription for you:</p>
        <p><strong>Medicine:</strong> ${medicineName}</p>
        <p><strong>Dosage:</strong> ${dosage}</p>
        ${instructions ? `<p><strong>Instructions:</strong> ${instructions}</p>` : ""}
      </div>
    `
  });
};

const sendOrderNotificationEmail = async (to, { orderId, status, totalAmount }) => {
  return sendEmail({
    to,
    subject: `Medicine Order Update #${orderId}: ${status} - Virtual Medical System`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
        <h2 style="color: #0d9488;">Virtual Medical System</h2>
        <p>Your medicine order <strong>#${orderId}</strong> is now: <strong>${status}</strong>.</p>
        <p><strong>Total Amount:</strong> $${Number(totalAmount).toFixed(2)}</p>
      </div>
    `
  });
};

module.exports = {
  sendEmail,
  sendPasswordResetOtpEmail,
  sendPasswordResetSuccessEmail,
  sendAppointmentNotificationEmail,
  sendAccountApprovalStatusEmail,
  sendPrescriptionNotificationEmail,
  sendOrderNotificationEmail
};

