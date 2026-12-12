require("dotenv").config();
const { connectDB, disconnectDB } = require("../config/db");
const User = require("../models/User");
const LostItem = require("../models/LostItem");
const FoundItem = require("../models/FoundItem");
const Claim = require("../models/Claim");
const { fixRoles } = require("./fixRoles");

const LOST_STATUS_MAP = {
  lost: "open",
  open: "open",
  matched: "matched",
  resolved: "resolved",
};

const FOUND_STATUS_MAP = {
  available: "received_by_admin",
  claimed: "claim_pending",
  returned: "returned",
  reported_awaiting_dropoff: "reported_awaiting_dropoff",
  received_by_admin: "received_by_admin",
  claim_pending: "claim_pending",
  claim_approved_awaiting_pickup: "claim_approved_awaiting_pickup",
  disputed: "disputed",
  archived: "archived",
};

const CLAIM_STATUS_MAP = {
  pending: "pending",
  more_info_needed: "more_info_needed",
  approved: "approved",
  rejected: "rejected",
  collected: "collected",
};

async function migrateCollectionStatus(collection, map, fallback) {
  const docs = await collection.find({}, { projection: { _id: 1, status: 1 } }).toArray();
  let updated = 0;
  for (const doc of docs) {
    const key = String(doc.status || "").trim().toLowerCase();
    const target = map[key] || fallback;
    if (doc.status !== target) {
      await collection.updateOne({ _id: doc._id }, { $set: { status: target } });
      updated += 1;
    }
  }
  return { checked: docs.length, updated };
}

async function migrateData({ closeConnection = true } = {}) {
  if (closeConnection) {
    await connectDB();
  }

  await User.syncIndexes();
  const roleRes = await fixRoles({ closeConnection: false });
  const lostRes = await migrateCollectionStatus(LostItem.collection, LOST_STATUS_MAP, "open");
  const foundRes = await migrateCollectionStatus(
    FoundItem.collection,
    FOUND_STATUS_MAP,
    "reported_awaiting_dropoff"
  );
  const claimRes = await migrateCollectionStatus(Claim.collection, CLAIM_STATUS_MAP, "pending");

  const userTrustRes = await User.collection.updateMany(
    { trustScore: { $exists: false } },
    { $set: { trustScore: 100 } }
  );

  console.log("✅ Legacy data migration summary:");
  console.log(`   - Users roles updated: ${roleRes.updatedCount} / ${roleRes.totalChecked}`);
  console.log(`   - Users trustScore initialized: ${userTrustRes.modifiedCount}`);
  console.log(`   - LostItems updated: ${lostRes.updated} / ${lostRes.checked}`);
  console.log(`   - FoundItems updated: ${foundRes.updated} / ${foundRes.checked}`);
  console.log(`   - Claims updated: ${claimRes.updated} / ${claimRes.checked}`);

  if (closeConnection) {
    await disconnectDB();
  }

  return { roleRes, lostRes, foundRes, claimRes, trustInitialized: userTrustRes.modifiedCount };
}

if (require.main === module) {
  migrateData().catch(async (err) => {
    console.error("❌ Migration failed:", err.message);
    try {
      await disconnectDB();
    } catch {
      // Ignore cleanup error
    }
    process.exit(1);
  });
}

module.exports = { migrateData };
