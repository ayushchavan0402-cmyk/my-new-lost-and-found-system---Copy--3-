const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: [
        "claim_submitted",
        "claim_approved",
        "claim_rejected",
        "admin_question",
        "claim_reply",
        "item_collected",
        "item_returned",
        "receipt_confirmed",
        "dropoff_reminder",
        "dropoff_overdue",
        "reward_earned",
        "possible_match",
        "item_archived",
        "discrepancy_clarification",
        "handover_disputed",
        "system",
      ],
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    link: {
      type: String,
      default: "/dashboard.html",
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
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

module.exports = mongoose.model("Notification", notificationSchema);
