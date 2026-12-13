const swaggerJsdoc = require("swagger-jsdoc");

const swaggerOptions = {
  definition: {
    openapi: "3.0.0",
    info: {
      title: "Virtual Medical System API",
      version: "1.0.0",
      description: "Comprehensive Healthcare Management REST API providing Authentication, Appointments, Consultations, Electronic Prescriptions, Pharmacy, Secure File Management, and Administration.",
      contact: {
        name: "Healthcare Support Team"
      }
    },
    servers: [
      {
        url: "/api",
        description: "API Base Endpoint"
      }
    ],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
          description: "Enter your JWT token obtained from login or signup"
        }
      },
      schemas: {
        User: {
          type: "object",
          properties: {
            id: { type: "integer" },
            name: { type: "string" },
            email: { type: "string" },
            role: { type: "string", enum: ["patient", "doctor", "pharmacist", "admin"] },
            approval_status: { type: "string", enum: ["approved", "pending", "rejected"] },
            status: { type: "string", enum: ["active", "inactive"] }
          }
        },
        Appointment: {
          type: "object",
          properties: {
            id: { type: "integer" },
            patient_id: { type: "integer" },
            doctor_id: { type: "integer" },
            scheduled_at: { type: "string", format: "date-time" },
            type: { type: "string" },
            status: { type: "string", enum: ["REQUESTED", "CONFIRMED", "COMPLETED", "CANCELLED", "REJECTED"] },
            notes: { type: "string" }
          }
        },
        Prescription: {
          type: "object",
          properties: {
            id: { type: "integer" },
            patient_id: { type: "integer" },
            doctor_id: { type: "integer" },
            medicine_name: { type: "string" },
            dosage: { type: "string" },
            frequency: { type: "string" },
            duration: { type: "string" },
            quantity: { type: "integer" },
            instructions: { type: "string" },
            status: { type: "string", enum: ["ACTIVE", "VERIFIED", "DISPENSED", "CANCELLED"] }
          }
        },
        Order: {
          type: "object",
          properties: {
            id: { type: "integer" },
            patient_id: { type: "integer" },
            total_amount: { type: "number" },
            status: { type: "string", enum: ["PENDING", "CONFIRMED", "PREPARING", "READY", "DISPATCHED", "DELIVERED", "CANCELLED"] }
          }
        },
        ErrorResponse: {
          type: "object",
          properties: {
            message: { type: "string" }
          }
        }
      }
    },
    security: [
      {
        BearerAuth: []
      }
    ],
    paths: {
      "/auth/signup": {
        post: {
          tags: ["Authentication"],
          summary: "Register new user (Patient, Doctor, Pharmacist)",
          security: [],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["name", "email", "password"],
                  properties: {
                    name: { type: "string" },
                    email: { type: "string" },
                    password: { type: "string", minLength: 8 },
                    phone: { type: "string" },
                    role: { type: "string", enum: ["patient", "doctor", "pharmacist"] },
                    specialization: { type: "string", description: "Required for doctors" }
                  }
                }
              }
            }
          },
          responses: {
            201: { description: "Account created successfully" },
            400: { description: "Invalid input or missing required fields" },
            409: { description: "Email already registered" }
          }
        }
      },
      "/auth/login": {
        post: {
          tags: ["Authentication"],
          summary: "Authenticate user and receive JWT token",
          security: [],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["email", "password"],
                  properties: {
                    email: { type: "string" },
                    password: { type: "string" }
                  }
                }
              }
            }
          },
          responses: {
            200: { description: "Login successful with token and user object" },
            401: { description: "Invalid credentials" },
            403: { description: "Account pending approval or deactivated" }
          }
        }
      },
      "/auth/password-reset/request": {
        post: {
          tags: ["Authentication"],
          summary: "Request a password reset OTP sent to registered email",
          security: [],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    email: { type: "string" },
                    phone: { type: "string" }
                  }
                }
              }
            }
          },
          responses: {
            200: { description: "Generic success response to prevent user enumeration" }
          }
        }
      },
      "/auth/password-reset/verify": {
        post: {
          tags: ["Authentication"],
          summary: "Verify the 6-digit password reset OTP",
          security: [],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["otp"],
                  properties: {
                    email: { type: "string" },
                    phone: { type: "string" },
                    otp: { type: "string", minLength: 6, maxLength: 6 }
                  }
                }
              }
            }
          },
          responses: {
            200: { description: "OTP verified, returns reset session token" },
            400: { description: "Invalid or expired OTP" }
          }
        }
      },
      "/auth/password-reset/confirm": {
        post: {
          tags: ["Authentication"],
          summary: "Set new password after OTP verification",
          security: [],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["password"],
                  properties: {
                    email: { type: "string" },
                    phone: { type: "string" },
                    resetToken: { type: "string" },
                    otp: { type: "string" },
                    password: { type: "string", minLength: 8 }
                  }
                }
              }
            }
          },
          responses: {
            200: { description: "Password reset successful" },
            400: { description: "Invalid session or invalid password" }
          }
        }
      },
      "/doctors": {
        get: {
          tags: ["Doctors"],
          summary: "List all approved doctors with availability",
          parameters: [
            { name: "specialization", in: "query", schema: { type: "string" } }
          ],
          responses: {
            200: { description: "List of doctors" }
          }
        }
      },
      "/doctor/availability": {
        get: {
          tags: ["Doctors"],
          summary: "List current doctor's availability slots",
          responses: { 200: { description: "List of availability slots" } }
        },
        post: {
          tags: ["Doctors"],
          summary: "Create doctor availability slot",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["day_of_week", "start_time", "end_time"],
                  properties: {
                    day_of_week: { type: "integer", minimum: 1, maximum: 7 },
                    start_time: { type: "string", example: "09:00:00" },
                    end_time: { type: "string", example: "17:00:00" },
                    slot_minutes: { type: "integer", default: 30 }
                  }
                }
              }
            }
          },
          responses: { 201: { description: "Slot created" } }
        }
      },
      "/appointments": {
        get: {
          tags: ["Appointments"],
          summary: "List appointments for current user",
          responses: { 200: { description: "List of appointments" } }
        },
        post: {
          tags: ["Appointments"],
          summary: "Book an appointment (Patient only)",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["doctor_id", "scheduled_at"],
                  properties: {
                    doctor_id: { type: "integer" },
                    scheduled_at: { type: "string", format: "date-time" },
                    type: { type: "string", default: "Consultation" },
                    notes: { type: "string" }
                  }
                }
              }
            }
          },
          responses: {
            201: { description: "Appointment booked" },
            409: { description: "Doctor or patient already booked for this slot" }
          }
        }
      },
      "/appointments/{id}": {
        put: {
          tags: ["Appointments"],
          summary: "Update or reschedule appointment",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
          requestBody: {
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    status: { type: "string", enum: ["CONFIRMED", "COMPLETED", "CANCELLED", "REJECTED"] },
                    scheduled_at: { type: "string", format: "date-time" },
                    notes: { type: "string" }
                  }
                }
              }
            }
          },
          responses: { 200: { description: "Appointment updated" } }
        },
        delete: {
          tags: ["Appointments"],
          summary: "Cancel appointment",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
          responses: { 200: { description: "Appointment cancelled" } }
        }
      },
      "/consultations": {
        get: {
          tags: ["Consultations"],
          summary: "List consultations for current user",
          responses: { 200: { description: "List of consultations" } }
        },
        post: {
          tags: ["Consultations"],
          summary: "Establish consultation session (Doctor only)",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["appointment_id"],
                  properties: {
                    appointment_id: { type: "integer" },
                    notes: { type: "string" }
                  }
                }
              }
            }
          },
          responses: { 201: { description: "Consultation created" } }
        }
      },
      "/consultations/{id}/messages": {
        get: {
          tags: ["Consultations"],
          summary: "List messages in consultation session",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
          responses: { 200: { description: "List of messages" } }
        },
        post: {
          tags: ["Consultations"],
          summary: "Send in-session chat message",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["message"],
                  properties: { message: { type: "string" } }
                }
              }
            }
          },
          responses: { 201: { description: "Message sent" } }
        }
      },
      "/consultations/{id}/signal": {
        get: {
          tags: ["Consultations"],
          summary: "Retrieve WebRTC signals from peer",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "integer" } },
            { name: "since_id", in: "query", schema: { type: "integer" } }
          ],
          responses: { 200: { description: "WebRTC peer signals" } }
        },
        post: {
          tags: ["Consultations"],
          summary: "Send WebRTC offer, answer, or ICE candidate to peer",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["signal_type", "signal_data"],
                  properties: {
                    signal_type: { type: "string", enum: ["offer", "answer", "candidate"] },
                    signal_data: { type: "object" }
                  }
                }
              }
            }
          },
          responses: { 201: { description: "Signal relayed" } }
        }
      },
      "/medical-records": {
        get: {
          tags: ["Medical Records"],
          summary: "List medical records",
          responses: { 200: { description: "List of records" } }
        },
        post: {
          tags: ["Medical Records"],
          summary: "Create medical record (Doctor only)",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["patient_id"],
                  properties: {
                    patient_id: { type: "integer" },
                    diagnosis: { type: "string" },
                    symptoms: { type: "string" },
                    notes: { type: "string" },
                    record_date: { type: "string", format: "date" }
                  }
                }
              }
            }
          },
          responses: { 201: { description: "Record created" } }
        }
      },
      "/files": {
        get: {
          tags: ["Document Management"],
          summary: "List authorized medical files",
          responses: { 200: { description: "List of file metadata" } }
        }
      },
      "/files/upload": {
        post: {
          tags: ["Document Management"],
          summary: "Upload medical report or prescription (PDF or Image, max 10MB)",
          requestBody: {
            required: true,
            content: {
              "multipart/form-data": {
                schema: {
                  type: "object",
                  properties: {
                    file: { type: "string", format: "binary" },
                    patient_id: { type: "integer" }
                  }
                }
              }
            }
          },
          responses: { 201: { description: "File uploaded successfully" } }
        }
      },
      "/files/{id}/download": {
        get: {
          tags: ["Document Management"],
          summary: "Secure download of medical document",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
          responses: {
            200: { description: "Binary file stream" },
            403: { description: "Access denied" }
          }
        }
      },
      "/prescriptions": {
        get: {
          tags: ["Prescriptions"],
          summary: "List prescriptions",
          responses: { 200: { description: "List of prescriptions" } }
        },
        post: {
          tags: ["Prescriptions"],
          summary: "Create electronic prescription (Doctor only)",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["patient_id", "medicine_name", "dosage", "frequency", "duration", "quantity"],
                  properties: {
                    patient_id: { type: "integer" },
                    medicine_name: { type: "string" },
                    dosage: { type: "string" },
                    frequency: { type: "string" },
                    duration: { type: "string" },
                    quantity: { type: "integer" },
                    instructions: { type: "string" }
                  }
                }
              }
            }
          },
          responses: { 201: { description: "Prescription created" } }
        }
      },
      "/inventory": {
        get: {
          tags: ["Pharmacy"],
          summary: "List medicines inventory and stock levels",
          responses: { 200: { description: "List of medicines and stock" } }
        }
      },
      "/orders": {
        get: {
          tags: ["Pharmacy"],
          summary: "List medicine orders",
          responses: { 200: { description: "List of orders" } }
        },
        post: {
          tags: ["Pharmacy"],
          summary: "Place medicine order with inventory validation (Patient only)",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    item: {
                      type: "object",
                      required: ["medicine_name", "quantity"],
                      properties: {
                        medicine_name: { type: "string" },
                        quantity: { type: "integer", minimum: 1 }
                      }
                    }
                  }
                }
              }
            }
          },
          responses: {
            201: { description: "Order created and stock deducted" },
            400: { description: "Insufficient stock or medicine not available" }
          }
        }
      },
      "/payments/mock": {
        post: {
          tags: ["Payments"],
          summary: "Process verified payment for an invoice",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["invoice_id"],
                  properties: {
                    invoice_id: { type: "integer" },
                    payment_method: { type: "string" },
                    status: { type: "string", enum: ["PAID", "FAILED"] }
                  }
                }
              }
            }
          },
          responses: {
            201: { description: "Payment recorded and invoice marked as PAID" },
            400: { description: "Invoice already paid" }
          }
        }
      },
      "/notifications": {
        get: {
          tags: ["Notifications"],
          summary: "List notifications and unread count for current user",
          responses: { 200: { description: "Notifications list and unread count" } }
        }
      },
      "/notifications/read-all": {
        patch: {
          tags: ["Notifications"],
          summary: "Mark all notifications as read",
          responses: { 200: { description: "All notifications marked read" } }
        }
      },
      "/admin/dashboard": {
        get: {
          tags: ["Admin"],
          summary: "System-wide metrics and dashboard counts (Admin only)",
          responses: { 200: { description: "Metrics dashboard" } }
        }
      },
      "/admin/pending-requests": {
        get: {
          tags: ["Admin"],
          summary: "Get pending doctor and pharmacist signup requests (Admin only)",
          responses: { 200: { description: "Pending approvals" } }
        }
      },
      "/admin/users/{id}/approve": {
        patch: {
          tags: ["Admin"],
          summary: "Approve a doctor or pharmacist account (Admin only)",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
          responses: { 200: { description: "Account approved" } }
        }
      },
      "/admin/users/{id}/reject": {
        patch: {
          tags: ["Admin"],
          summary: "Reject a doctor or pharmacist account (Admin only)",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
          requestBody: {
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { reason: { type: "string" } }
                }
              }
            }
          },
          responses: { 200: { description: "Account rejected" } }
        }
      }
    }
  },
  apis: []
};

const swaggerSpec = swaggerJsdoc(swaggerOptions);

module.exports = { swaggerSpec };

