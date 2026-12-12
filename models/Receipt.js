const mongoose = require("mongoose");

const receiptSchema = new mongoose.Schema(
  {
    itemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FoundItem",
      required: true,
      unique: true,
      index: true,
    },
    finder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    finderPRN: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    countedCash: {
      type: Number,
      required: true,
      min: 0,
      max: 1000000,
    },
    declaredCash: {
      type: Number,
      default: null,
      min: 0,
      max: 1000000,
    },
    openedByFinder: {
      type: Boolean,
      default: false,
    },
    contentsChecklist: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    condition: {
      type: String,
      enum: ["sealed", "opened", "damaged"],
      required: true,
    },
    finderPresentConfirmed: {
      type: Boolean,
      required: true,
    },
    receiptToken: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    hasMismatch: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

module.exports = mongoose.model("Receipt", receiptSchema);
