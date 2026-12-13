const express = require("express");
const rateLimit = require("express-rate-limit");
const {
  signup,
  login,
  requestPasswordReset,
  verifyResetOtp,
  resetPassword
} = require("../controllers/authController");

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many attempts from this IP. Please try again after 15 minutes." }
});

router.post("/signup", authLimiter, signup);
router.post("/login", authLimiter, login);
router.post("/password-reset/request", authLimiter, requestPasswordReset);
router.post("/password-reset/verify", authLimiter, verifyResetOtp);
router.post("/password-reset/confirm", authLimiter, resetPassword);

module.exports = router;
