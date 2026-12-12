const express = require("express");
const { body } = require("express-validator");
const rateLimit = require("express-rate-limit");
const claimController = require("../controllers/claimController");
const { protect, requireRole } = require("../middleware/auth");
const { upload } = require("../middleware/upload");
const { validateRequest } = require("../utils/validation");

const router = express.Router();

const claimUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many claim requests. Please try again later.",
  },
});

const submitClaimValidation = [
  body("foundItemId")
    .optional()
    .isMongoId()
    .withMessage("Invalid found item ID."),
];

const messageValidation = [
  body("message")
    .trim()
    .isLength({ min: 2, max: 1000 })
    .withMessage("Message must be between 2 and 1000 characters."),
];

router.post(
  "/",
  protect,
  claimUploadLimiter,
  upload.single("proofFile"),
  submitClaimValidation,
  validateRequest,
  claimController.submitClaim
);
router.get("/my", protect, claimController.getMyClaims);
router.get("/:id/messages", protect, claimController.getClaimMessages);
router.post("/:id/reply", protect, messageValidation, validateRequest, claimController.replyToClaim);

// Admin-only claim endpoints (also mounted under /api/admin/claims)
router.post(
  "/:id/ask",
  protect,
  requireRole("admin"),
  messageValidation,
  validateRequest,
  claimController.askQuestion
);
router.patch("/:id/review", protect, requireRole("admin"), claimController.reviewClaim);
router.patch("/:id/collect", protect, requireRole("admin"), claimController.confirmHandover);
router.patch("/:id/handover", protect, requireRole("admin"), claimController.confirmHandover);

module.exports = router;
