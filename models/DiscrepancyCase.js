const mongoose = require("mongoose");

const DISCREPANCY_STATUSES = ["open", "investigating", "resolved", "escalated"];

const discrepancyCaseSchema = new mongoose.Schema(
  {
    foundItemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FoundItem",
      required: true,
      index: true,
    },
    claimId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Claim",
      default: null,
    },
    receiptId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Receipt",
      default: null,
    },
    lostItemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LostItem",
      default: null,
    },
    finder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    finderPRN: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    openedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    flags: {
      type: [String],
      default: [],
    },
    countsSnapshot: {
      lostReportCash: { type: Number, default: null },
      finderDeclaredCash: { type: Number, default: null },
      adminCountedCash: { type: Number, default: null },
      claimedCash: { type: Number, default: null },
      handedOverCash: { type: Number, default: null },
    },
    status: {
      type: String,
      enum: DISCREPANCY_STATUSES,
      default: "open",
      index: true,
    },
    notes: {
      type: String,
      default: "",
      trim: true,
      maxlength: 2000,
    },
    evidenceFiles: [
      {
        path: { type: String, default: "" },
        note: { type: String, default: "", trim: true, maxlength: 500 },
        uploadedAt: { type: Date, default: Date.now },
      },
    ],
    finderExplanation: {
      type: String,
      default: "",
      trim: true,
      maxlength: 2000,
    },
    finderExplanationAt: {
      type: Date,
      default: null,
    },
    confirmedMisconduct: {
      type: Boolean,
      default: false,
    },
    escalatedToCollegeAuthority: {
      type: Boolean,
      default: false,
    },
    trustPenaltyApplied: {
      type: Number,
      default: 0,
    },
    resolutionNote: {
      type: String,
      default: "",
      trim: true,
      maxlength: 1000,
    },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

discrepancyCaseSchema.statics.STATUSES = DISCREPANCY_STATUSES;

module.exports = mongoose.model("DiscrepancyCase", discrepancyCaseSchema);
