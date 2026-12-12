const express = require("express");
const { body } = require("express-validator");
const adminController = require("../controllers/adminController");
const claimController = require("../controllers/claimController");
const { protect, requireRole } = require("../middleware/auth");
const { upload } = require("../middleware/upload");
const { validateRequest } = require("../utils/validation");

const router = express.Router();

// Dashboard summary works for authenticated students (studentStats + leaderboard) and admins (adminStats)
router.get("/dashboard", protect, adminController.getDashboardSummary);

// Every admin management route below strictly enforces backend role === "admin"
const adminOnly = [protect, requireRole("admin")];

router.get("/overview", ...adminOnly, adminController.getOverview);

router.get("/found", ...adminOnly, adminController.getAdminFoundItems);
router.get("/lost", ...adminOnly, adminController.getAdminLostItems);
router.patch(
  "/found/:id/receive",
  ...adminOnly,
  body("countedCash")
    .isFloat({ min: 0, max: 1000000 })
    .withMessage("Counted cash must be between 0 and 1,000,000."),
  body("contentsChecklist")
    .trim()
    .isLength({ min: 2, max: 1000 })
    .withMessage("Contents checklist is required."),
  body("condition")
    .isIn(["sealed", "opened", "damaged"])
    .withMessage("Condition must be sealed, opened, or damaged."),
  validateRequest,
  adminController.confirmReceipt
);
router.get("/found/:id/matches", ...adminOnly, adminController.getFoundMatchSuggestions);
router.post(
  "/found/:id/notify-match",
  ...adminOnly,
  body("lostItemId").isMongoId().withMessage("Valid lost item ID is required."),
  validateRequest,
  adminController.notifyMatchedOwner
);
router.patch("/found/:id/archive", ...adminOnly, adminController.archiveFoundItem);
router.post(
  "/found/merge",
  ...adminOnly,
  body("sourceId").isMongoId().withMessage("Valid sourceId is required."),
  body("targetId").isMongoId().withMessage("Valid targetId is required."),
  validateRequest,
  adminController.mergeDuplicateFoundItems
);

router.get("/claims", ...adminOnly, adminController.getAdminClaims);
router.post(
  "/claims/:id/ask",
  ...adminOnly,
  body("message")
    .trim()
    .isLength({ min: 2, max: 1000 })
    .withMessage("Question must be between 2 and 1000 characters."),
  validateRequest,
  claimController.askQuestion
);
router.patch("/claims/:id/review", ...adminOnly, claimController.reviewClaim);
router.patch(
  "/claims/:id/handover",
  ...adminOnly,
  body("cashHandedOver")
    .isFloat({ min: 0, max: 1000000 })
    .withMessage("Cash handed over must be between 0 and 1,000,000."),
  validateRequest,
  claimController.confirmHandover
);

router.get("/discrepancies", ...adminOnly, adminController.getDiscrepancyCases);
router.get("/discrepancies/:id", ...adminOnly, adminController.getDiscrepancyCaseById);
router.post(
  "/discrepancies",
  ...adminOnly,
  upload.single("evidenceFile"),
  body("foundItemId").isMongoId().withMessage("Valid foundItemId is required."),
  validateRequest,
  adminController.openDiscrepancyCase
);
router.patch(
  "/discrepancies/:id",
  ...adminOnly,
  upload.single("evidenceFile"),
  adminController.updateDiscrepancyCase
);

router.get("/users", ...adminOnly, adminController.getUsers);
router.patch("/users/:id", ...adminOnly, adminController.updateUser);
router.post("/users/:id/reset-password", ...adminOnly, adminController.resetStudentPassword);

router.get("/audit-logs", ...adminOnly, adminController.getAuditLogs);
router.post("/run-maintenance", ...adminOnly, adminController.triggerMaintenanceSweep);

module.exports = router;
