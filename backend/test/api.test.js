const test = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const jwt = require("jsonwebtoken");
const { app } = require("../server");
const { generateToken } = require("../utils/jwt");

const dbEnabled = process.env.RUN_DB_TESTS === "1";

test("signup rejects missing required fields", async () => {
  const response = await request(app).post("/api/auth/signup").send({ email: "bad@example.com" });
  assert.equal(response.status, 400);
});

test("signup rejects short passwords", async () => {
  const response = await request(app).post("/api/auth/signup").send({ name: "Test", email: "test@example.com", password: "short" });
  assert.equal(response.status, 400);
});

test("invalid token cannot access admin users", async () => {
  const response = await request(app).get("/api/admin/users").set("Authorization", "Bearer invalid");
  assert.equal(response.status, 401);
});

test("patient token cannot access admin users", async () => {
  const token = generateToken({ id: 1, email: "patient@example.com", role: "patient" });
  const response = await request(app).get("/api/admin/users").set("Authorization", `Bearer ${token}`);
  assert.equal(response.status, 403);
});

test("JWT contains role and expiration", () => {
  const token = generateToken({ id: 7, email: "doctor@example.com", role: "doctor" });
  const decoded = jwt.verify(token, process.env.JWT_SECRET);
  assert.equal(decoded.role, "doctor");
  assert.ok(decoded.exp > decoded.iat);
});

test("database workflow: auth, approval, availability, clinical, pharmacy, and admin APIs", { skip: !dbEnabled, concurrency: false }, async (t) => {
  const suffix = Date.now();
  const password = "TestPassword123";
  const patientEmail = `patient-${suffix}@example.com`;
  const doctorEmail = `doctor-${suffix}@example.com`;
  const pharmacistEmail = `pharmacist-${suffix}@example.com`;
  const signup = async (payload) => request(app).post("/api/auth/signup").send(payload);
  const login = async (email, loginPassword = password) => request(app).post("/api/auth/login").send({ email, password: loginPassword });
  const approve = async (userId, token) => request(app).patch(`/api/admin/users/${userId}/approve`).set("Authorization", `Bearer ${token}`);

  const patientSignup = await signup({ name: "Integration Patient", email: patientEmail, password, role: "patient", phone: "555000001" });
  assert.equal(patientSignup.status, 201);
  const duplicate = await signup({ name: "Duplicate", email: patientEmail, password, role: "patient" });
  assert.equal(duplicate.status, 409);
  const patientToken = (await login(patientEmail)).body.token;
  assert.ok(patientToken);
  const invalidLogin = await request(app).post("/api/auth/login").send({ email: patientEmail, password: "wrong-password" });
  assert.equal(invalidLogin.status, 401);

  const doctorSignup = await signup({ name: "Integration Doctor", email: doctorEmail, password, role: "doctor", specialization: "Cardiology" });
  const pharmacistSignup = await signup({ name: "Integration Pharmacist", email: pharmacistEmail, password, role: "pharmacist" });
  assert.equal(doctorSignup.body.approval_status, "pending");
  assert.equal(pharmacistSignup.body.approval_status, "pending");
  const adminToken = (await login("admin1@gmail.com", "admin009")).body.token;
  assert.ok(adminToken);
  assert.equal((await approve(doctorSignup.body.user.id, adminToken)).status, 200);
  assert.equal((await approve(pharmacistSignup.body.user.id, adminToken)).status, 200);
  const doctorToken = (await login(doctorEmail)).body.token;
  const pharmacistToken = (await login(pharmacistEmail)).body.token;
  assert.ok(doctorToken && pharmacistToken);

  const date = new Date(Date.now() + 86400000);
  date.setHours(10, 0, 0, 0);
  const localDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const localTime = `${String(date.getHours()).padStart(2, "0")}:00:00`;
  const availability = await request(app).post("/api/doctor/availability").set("Authorization", `Bearer ${doctorToken}`).send({ day_of_week: date.getDay() + 1, start_time: localTime, end_time: `${String(date.getHours() + 1).padStart(2, "0")}:00:00`, slot_minutes: 30 });
  assert.equal(availability.status, 201, JSON.stringify(availability.body));
  const doctors = await request(app).get("/api/doctors").set("Authorization", `Bearer ${patientToken}`);
  assert.equal(doctors.status, 200);
  const doctorId = doctors.body.data.find((doctor) => doctor.email === doctorEmail).id;
  const appointment = await request(app).post("/api/appointments").set("Authorization", `Bearer ${patientToken}`).send({ doctor_id: doctorId, scheduled_at: `${localDate}T${localTime}` });
  assert.equal(appointment.status, 201);
  const doubleBooking = await request(app).post("/api/appointments").set("Authorization", `Bearer ${patientToken}`).send({ doctor_id: doctorId, scheduled_at: `${localDate}T${localTime}` });
  assert.equal(doubleBooking.status, 409);
  const appointments = await request(app).get("/api/appointments").set("Authorization", `Bearer ${patientToken}`);
  assert.equal(appointments.status, 200);
  const patientId = appointments.body.data[0].patient_id;
  const consultation = await request(app).post("/api/consultations").set("Authorization", `Bearer ${doctorToken}`).send({ appointment_id: appointment.body.data.id, notes: "Integration consultation" });
  assert.equal(consultation.status, 201);
  const patientMessage = await request(app).post(`/api/consultations/${consultation.body.data.id}/messages`).set("Authorization", `Bearer ${patientToken}`).send({ message: "Patient integration message" });
  assert.equal(patientMessage.status, 201);
  const doctorMessages = await request(app).get(`/api/consultations/${consultation.body.data.id}/messages`).set("Authorization", `Bearer ${doctorToken}`);
  assert.equal(doctorMessages.status, 200);
  assert.equal(doctorMessages.body.data.at(-1).message, "Patient integration message");

  const record = await request(app).post("/api/medical-records").set("Authorization", `Bearer ${doctorToken}`).send({ patient_id: patientId, diagnosis: "Integration diagnosis", notes: "Test record" });
  assert.equal(record.status, 201);
  assert.equal((await request(app).get("/api/medical-records").set("Authorization", `Bearer ${patientToken}`)).status, 200);
  const prescription = await request(app).post("/api/prescriptions").set("Authorization", `Bearer ${doctorToken}`).send({ patient_id: patientId, medicine_name: "Paracetamol 500mg", dosage: "500mg", frequency: "Once daily", duration: "5 days", quantity: 5 });
  assert.equal(prescription.status, 201);
  assert.equal((await request(app).get("/api/prescriptions").set("Authorization", `Bearer ${patientToken}`)).status, 200);

  const inventory = await request(app).get("/api/inventory").set("Authorization", `Bearer ${pharmacistToken}`);
  assert.equal(inventory.status, 200);
  assert.ok(inventory.body.data.length > 0);
  assert.equal((await request(app).put(`/api/inventory/${inventory.body.data[0].id}`).set("Authorization", `Bearer ${pharmacistToken}`).send({ quantity: 95 })).status, 200);
  const order = await request(app).post("/api/orders").set("Authorization", `Bearer ${patientToken}`).send({ item: { medicine_name: "Paracetamol 500mg", quantity: 1, unit_price: 5 } });
  assert.equal(order.status, 201);
  assert.equal((await request(app).put(`/api/orders/${order.body.data.id}`).set("Authorization", `Bearer ${pharmacistToken}`).send({ status: "CONFIRMED" })).status, 200);
  assert.equal((await request(app).get("/api/notifications").set("Authorization", `Bearer ${patientToken}`)).status, 200);
  const resetRequest = await request(app).post("/api/auth/password-reset/request").send({ phone: "555000001" });
  assert.equal(resetRequest.status, 200);
  assert.equal((await request(app).post("/api/auth/password-reset/confirm").send({ phone: "555000001", otp: "000000", password: "AnotherPassword123" })).status, 400);
  const dashboard = await request(app).get("/api/admin/dashboard").set("Authorization", `Bearer ${adminToken}`);
  assert.equal(dashboard.status, 200);
  assert.ok(Number(dashboard.body.data.totalUsers) >= 4);
  await t.test("role authorization remains enforced", async () => {
    const response = await request(app).get("/api/admin/dashboard").set("Authorization", `Bearer ${patientToken}`);
    assert.equal(response.status, 403);
  });
});
