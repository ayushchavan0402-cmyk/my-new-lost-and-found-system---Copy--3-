const mongoose = require("mongoose");
const LostItem = require("./LostItem");

const FOUND_HOLDING_LOCATIONS = [
  "Security Office",
  "Admin Office",
  "Department Office",
  "Library Desk",
  "With Finder",
];

const FOUND_STATUSES = [
  "reported_awaiting_dropoff",
  "received_by_admin",
  "claim_pending",
  "claim_approved_awaiting_pickup",
  "returned",
  "disputed",
  "archived",
];

const SENSITIVE_CATEGORIES = ["Wallet", "ID Card", "Phone", "Mobile", "Documents"];

const foundItemSchema = new mongoose.Schema(
  {
    reporter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    itemName: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      required: true,
      enum: LostItem.CATEGORIES,
    },
    description: {
      type: String,
      required: [true, "Provide at least 3 characters of description."],
      trim: true,
      minlength: [3, "Provide at least 3 characters of description."],
      maxlength: 1000,
    },
    location: {
      type: String,
      required: true,
      trim: true,
    },
    dateFound: {
      type: Date,
      required: true,
    },
    image: {
      type: String,
      default: "",
    },
    currentLocation: {
      type: String,
      required: true,
      enum: FOUND_HOLDING_LOCATIONS,
    },
    // Private verification details, never returned in public/student API responses
    hiddenDetails: {
      type: String,
      required: [true, "Provide at least 3 characters of private hidden details."],
      trim: true,
      minlength: [3, "Provide at least 3 characters of private hidden details."],
      maxlength: 500,
      select: false,
    },
    // Private cash & valuables accountability fields (Admin only)
    openedByFinder: {
      type: Boolean,
      default: false,
      select: false,
    },
    declaredCash: {
      type: Number,
      default: null,
      min: 0,
      max: 1000000,
      select: false,
    },
    declaredContents: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
      select: false,
    },
    declarationAccepted: {
      type: Boolean,
      default: false,
      select: false,
    },
    declarationTimestamp: {
      type: Date,
      default: null,
      select: false,
    },
    countedCash: {
      type: Number,
      default: null,
      min: 0,
      max: 1000000,
      select: false,
    },
    discrepancyFlags: {
      type: [String],
      default: [],
      select: false,
    },
    rewardEligible: {
      type: Boolean,
      default: true,
      select: false,
    },
    status: {
      type: String,
      enum: FOUND_STATUSES,
      default: "reported_awaiting_dropoff",
      index: true,
    },
    receiptToken: {
      type: String,
      default: "",
      index: true,
    },
    receivedAt: {
      type: Date,
      default: null,
    },
    receivedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    dropoffDeadline: {
      type: Date,
      default: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
      index: true,
    },
    isOverdue: {
      type: Boolean,
      default: false,
      index: true,
    },
    dropoffReminderSentAt: {
      type: Date,
      default: null,
    },
    overdueNotifiedAt: {
      type: Date,
      default: null,
    },
    archivedAt: {
      type: Date,
      default: null,
    },
    mergedInto: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FoundItem",
      default: null,
    },
    handover: {
      collectedByName: { type: String, default: "", trim: true },
      collectedByPrn: { type: String, default: "", trim: true },
      verifiedIdChecked: { type: Boolean, default: false },
      cashHandedOver: { type: Number, default: null, min: 0, max: 1000000 },
      ownerCountedInFrontOfAdmin: { type: Boolean, default: false },
      disputed: { type: Boolean, default: false },
      disputeNote: { type: String, default: "", trim: true },
      handedOverBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      handedOverAt: { type: Date, default: null },
      notes: { type: String, default: "", trim: true },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.hiddenDetails;
        delete ret.openedByFinder;
        delete ret.declaredCash;
        delete ret.declaredContents;
        delete ret.declarationAccepted;
        delete ret.declarationTimestamp;
        delete ret.countedCash;
        delete ret.discrepancyFlags;
        delete ret.rewardEligible;
        delete ret.__v;
        return ret;
      },
    },
  }
);

foundItemSchema.statics.HOLDING_LOCATIONS = FOUND_HOLDING_LOCATIONS;
foundItemSchema.statics.STATUSES = FOUND_STATUSES;
foundItemSchema.statics.SENSITIVE_CATEGORIES = SENSITIVE_CATEGORIES;

module.exports = mongoose.model("FoundItem", foundItemSchema);
