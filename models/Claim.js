const mongoose = require("mongoose");

const CLAIM_STATUSES = [
  "pending",
  "more_info_needed",
  "approved",
  "rejected",
  "collected",
];

const claimSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    claimantPRN: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    foundItem: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FoundItem",
      required: true,
      index: true,
    },
    answers: {
      color: {
        type: String,
        required: true,
        trim: true,
      },
      brand: {
        type: String,
        default: "",
        trim: true,
      },
      uniqueMark: {
        type: String,
        required: true,
        trim: true,
      },
      additionalDetails: {
        type: String,
        required: true,
        trim: true,
      },
      claimedCash: {
        type: Number,
        default: null,
        min: 0,
        max: 1000000,
      },
    },
    proofFile: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      enum: CLAIM_STATUSES,
      default: "pending",
      index: true,
    },
    adminNote: {
      type: String,
      default: "",
      trim: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    reviewedAt: {
      type: Date,
    },
    collectedAt: {
      type: Date,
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
        delete ret.__v;
        return ret;
      },
    },
  }
);

claimSchema.statics.STATUSES = CLAIM_STATUSES;

module.exports = mongoose.model("Claim", claimSchema);
