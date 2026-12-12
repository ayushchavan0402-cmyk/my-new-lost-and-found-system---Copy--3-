const mongoose = require("mongoose");

const auditLogSchema = new mongoose.Schema(
  {
    admin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    actorLabel: {
      type: String,
      required: true,
      trim: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    targetType: {
      type: String,
      required: true,
      trim: true,
    },
    targetId: {
      type: String,
      default: "",
      trim: true,
    },
    details: {
      type: String,
      default: "",
      trim: true,
    },
    oldValues: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    newValues: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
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

// Enforce append-only semantics at the Mongoose middleware layer
function rejectMutation() {
  throw new Error("AuditLog is append-only and cannot be modified or deleted.");
}

auditLogSchema.pre("updateOne", rejectMutation);
auditLogSchema.pre("updateMany", rejectMutation);
auditLogSchema.pre("findOneAndUpdate", rejectMutation);
auditLogSchema.pre("deleteOne", rejectMutation);
auditLogSchema.pre("deleteMany", rejectMutation);
auditLogSchema.pre("findOneAndDelete", rejectMutation);

module.exports = mongoose.model("AuditLog", auditLogSchema);
