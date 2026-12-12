const express = require("express");
const { body } = require("express-validator");
const rateLimit = require("express-rate-limit");
const itemController = require("../controllers/itemController");
const { protect, optionalAuth } = require("../middleware/auth");
const { upload } = require("../middleware/upload");
const { validateRequest } = require("../utils/validation");
const LostItem = require("../models/LostItem");
const FoundItem = require("../models/FoundItem");

const router = express.Router();

const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many report submissions. Please wait a few minutes.",
  },
});

const DESCRIPTION_MIN_LENGTH = 3;
const DESCRIPTION_MAX_LENGTH = 1000;
const DESCRIPTION_MIN_ERROR = "Provide at least 3 characters of description.";

const descriptionValidation = body("description")
  .trim()
  .isLength({ min: DESCRIPTION_MIN_LENGTH, max: DESCRIPTION_MAX_LENGTH })
  .withMessage(DESCRIPTION_MIN_ERROR);

const lostItemValidation = [
  body("itemName")
    .trim()
    .isLength({ min: 2, max: 120 })
    .withMessage("Item name must be between 2 and 120 characters."),
  body("category")
    .isIn(LostItem.CATEGORIES)
    .withMessage("Please select a valid category."),
  descriptionValidation,
  body("location").trim().notEmpty().withMessage("Location is required."),
  body("dateLost").isISO8601().withMessage("Please provide a valid date lost."),
  body("approxCash")
    .optional({ values: "falsy" })
    .isFloat({ min: 0, max: 1000000 })
    .withMessage("Approx. cash inside must be between 0 and 1,000,000 INR."),
  body("cardsOrIdInside")
    .optional({ values: "falsy" })
    .trim()
    .isLength({ max: 500 })
    .withMessage("Cards/ID inside must be 500 characters or fewer."),
];

const foundItemValidation = [
  body("itemName")
    .trim()
    .isLength({ min: 2, max: 120 })
    .withMessage("Item name must be between 2 and 120 characters."),
  body("category")
    .isIn(LostItem.CATEGORIES)
    .withMessage("Please select a valid category."),
  descriptionValidation,
  body("location").trim().notEmpty().withMessage("Found location is required."),
  body("dateFound").isISO8601().withMessage("Please provide a valid date found."),
  body("currentLocation")
    .isIn(FoundItem.HOLDING_LOCATIONS)
    .withMessage("Please select a valid current holding location."),
  body("hiddenDetails")
    .custom((val, { req }) => {
      const secret = String(val ?? req.body?.hiddenIdentifier ?? "").trim();
      return secret.length >= 3 && secret.length <= 500;
    })
    .withMessage("Provide at least 3 characters of private hidden details."),
  body("openedByFinder")
    .custom((val) => {
      const s = String(val ?? "").trim().toLowerCase();
      return ["yes", "no", "true", "false"].includes(s);
    })
    .withMessage("Please answer whether you opened the wallet/bag."),
  body("declaredCash")
    .optional({ values: "falsy" })
    .isFloat({ min: 0, max: 1000000 })
    .withMessage("Cash found (INR) must be between 0 and 1,000,000."),
  body("declaredContents")
    .optional({ values: "falsy" })
    .trim()
    .isLength({ max: 500 })
    .withMessage("Cards/ID found must be 500 characters or fewer."),
  body("declarationAccepted")
    .custom((val) => val === true || String(val || "").trim().toLowerCase() === "true")
    .withMessage("You must confirm the honesty declaration."),
];

// Public browse, leaderboard & stats
router.get("/stats", itemController.getPublicStats);
router.get("/leaderboard", itemController.getLeaderboard);
router.get("/", optionalAuth, itemController.browseItems);

// Protected personal & matching routes (must come before /:type/:id)
router.get("/my", protect, itemController.getMyReports);
router.get("/matches", protect, itemController.getSmartMatches);
router.get("/clarifications/my", protect, itemController.getMyClarifications);
router.post(
  "/clarifications/:caseId/explain",
  protect,
  body("explanation")
    .trim()
    .isLength({ min: 3, max: 2000 })
    .withMessage("Explanation must be between 3 and 2000 characters."),
  validateRequest,
  itemController.submitClarificationExplanation
);

router.post(
  "/lost",
  protect,
  uploadLimiter,
  upload.single("image"),
  lostItemValidation,
  validateRequest,
  itemController.createLostItem
);

router.post(
  "/found",
  protect,
  uploadLimiter,
  upload.single("image"),
  foundItemValidation,
  validateRequest,
  itemController.createFoundItem
);

router.get("/:type/:id", optionalAuth, itemController.getItemById);
router.put("/:type/:id", protect, uploadLimiter, upload.single("image"), itemController.updateItem);
router.delete("/:type/:id", protect, itemController.deleteItem);

module.exports = router;
