const mongoose = require("mongoose");

const ITEM_CATEGORIES = [
  "ID Card",
  "Wallet",
  "Phone",
  "Mobile",
  "Documents",
  "Laptop",
  "Bag",
  "Keys",
  "Watch",
  "Books",
  "Bottle",
  "Electronics",
  "Other",
];

const LOST_STATUSES = ["open", "matched", "resolved"];

const lostItemSchema = new mongoose.Schema(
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
      enum: ITEM_CATEGORIES,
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
    dateLost: {
      type: Date,
      required: true,
    },
    image: {
      type: String,
      default: "",
    },
    // Optional private valuables fields — immutable after submission, visible to Admin only
    approxCash: {
      type: Number,
      default: null,
      min: 0,
      max: 1000000,
      select: false,
    },
    cardsOrIdInside: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
      select: false,
    },
    privateValuablesRecordedAt: {
      type: Date,
      default: null,
      select: false,
    },
    status: {
      type: String,
      enum: LOST_STATUSES,
      default: "open",
      index: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.approxCash;
        delete ret.cardsOrIdInside;
        delete ret.privateValuablesRecordedAt;
        delete ret.__v;
        return ret;
      },
    },
  }
);

lostItemSchema.statics.CATEGORIES = ITEM_CATEGORIES;
lostItemSchema.statics.STATUSES = LOST_STATUSES;

module.exports = mongoose.model("LostItem", lostItemSchema);
