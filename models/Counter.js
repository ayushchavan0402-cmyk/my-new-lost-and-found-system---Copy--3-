const mongoose = require("mongoose");

const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});

counterSchema.statics.nextReceiptToken = async function nextReceiptToken() {
  const year = new Date().getFullYear();
  const doc = await this.findByIdAndUpdate(
    `receipt_${year}`,
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after" }
  );
  return `CF-${year}-${String(doc.seq).padStart(5, "0")}`;
};

module.exports = mongoose.model("Counter", counterSchema);
