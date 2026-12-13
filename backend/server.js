const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const swaggerUi = require("swagger-ui-express");
require("dotenv").config();

const db = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const adminRoutes = require("./routes/adminRoutes");
const coreRoutes = require("./routes/coreRoutes");
const { verifyToken } = require("./middleware/authMiddleware");
const { ensureDefaultAdminUser } = require("./utils/adminSeed");
const { notFound, errorHandler } = require("./middleware/errorMiddleware");
const { swaggerSpec } = require("./config/swagger");

const app = express();

// Security HTTP headers
app.use(
  helmet({
    contentSecurityPolicy: false, // Let frontend assets load seamlessly
    crossOriginEmbedderPolicy: false
  })
);

// CORS configuration

// CORS configuration
const allowedOrigins = [
  "https://virtual-medic.vercel.app",
  "http://localhost:5173",
  "http://localhost:3000",
  "http://127.0.0.1:5173"
];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"]
  })
);


// Global general rate limiter
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests. Please slow down." }
});
app.use(globalLimiter);

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Comprehensive Health Check
app.get("/api/health", async (req, res) => {
  try {
    await db.query("SELECT 1");
    return res.status(200).json({
      status: "healthy",
      service: "Virtual Medical System API",
      database: "connected",
      uptime: process.uptime(),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    return res.status(503).json({
      status: "unhealthy",
      service: "Virtual Medical System API",
      database: "disconnected",
      error: error.message
    });
  }
});
// Routes
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api", coreRoutes);

// Swagger Documentation
app.get("/api-docs.json", (req, res) => res.json(swaggerSpec));
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec, { explorer: true }));

// Protected Test Route
app.get("/api/protected", verifyToken, (req, res) => {
  return res.status(200).json({
    message: "Protected route accessed",
    user: req.user
  });
});



app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await ensureDefaultAdminUser();

    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
      console.log(`Swagger documentation available at http://localhost:${PORT}/api-docs`);
    });
  } catch (error) {
    console.error("Failed to start server:", error.message);
    process.exit(1);
  }
};

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };
