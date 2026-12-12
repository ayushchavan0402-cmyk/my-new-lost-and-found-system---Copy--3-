const express = require("express");
const { body } = require("express-validator");
const rateLimit = require("express-rate-limit");
const authController = require("../controllers/authController");
const { protect } = require("../middleware/auth");
const { validateRequest } = require("../utils/validation");

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many login attempts. Please try again in 15 minutes.",
  },
});

const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many registration attempts. Please try again later.",
  },
});

const registerValidation = [
  body("name")
    .trim()
    .isLength({ min: 2, max: 80 })
    .withMessage("Full name must be between 2 and 80 characters."),
  body("prn")
    .trim()
    .isLength({ min: 3, max: 30 })
    .withMessage("PRN number must be between 3 and 30 characters."),
  body("email")
    .optional({ values: "falsy" })
    .trim()
    .isEmail()
    .withMessage("Please enter a valid college email address."),
  body("phone")
    .optional({ values: "falsy" })
    .trim()
    .matches(/^[0-9+\-\s()]{7,18}$/)
    .withMessage("Please enter a valid phone number."),
  body("department").optional({ values: "falsy" }).trim(),
  body("year")
    .optional({ values: "falsy" })
    .isIn(["First Year", "Second Year", "Third Year", "Final Year"])
    .withMessage("Please select a valid academic year."),
];

const loginValidation = [
  body("password")
    .notEmpty()
    .withMessage("Password is required."),
];

const changePasswordValidation = [
  body("currentPassword")
    .notEmpty()
    .withMessage("Current password is required."),
  body("newPassword")
    .isLength({ min: 6 })
    .withMessage("New password must be at least 6 characters long."),
];

router.post("/register", registerLimiter, registerValidation, validateRequest, authController.register);
router.post("/login", loginLimiter, loginValidation, validateRequest, authController.login);
router.get("/profile", protect, authController.profile);
router.post(
  "/change-password",
  protect,
  changePasswordValidation,
  validateRequest,
  authController.changePassword
);
router.patch(
  "/change-password",
  protect,
  changePasswordValidation,
  validateRequest,
  authController.changePassword
);
router.post("/logout", protect, authController.logout);

module.exports = router;
