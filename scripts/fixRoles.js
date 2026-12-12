require("dotenv").config();
const { connectDB, disconnectDB } = require("../config/db");
const User = require("../models/User");

async function fixRoles({ closeConnection = true } = {}) {
  if (closeConnection) {
    await connectDB();
  }

  const users = await User.collection
    .find({}, { projection: { _id: 1, prn: 1, role: 1 } })
    .toArray();

  let updatedCount = 0;
  for (const doc of users) {
    const rawRole = String(doc.role || "student").trim().toLowerCase();
    const targetRole = rawRole === "admin" ? "admin" : "student";
    if (doc.role !== targetRole) {
      await User.collection.updateOne(
        { _id: doc._id },
        { $set: { role: targetRole } }
      );
      updatedCount += 1;
    }
  }

  console.log(
    `✅ Role migration complete: checked ${users.length} user(s), updated ${updatedCount} user(s) to lowercase roles ("student" / "admin").`
  );

  if (closeConnection) {
    await disconnectDB();
  }

  return { totalChecked: users.length, updatedCount };
}

if (require.main === module) {
  fixRoles().catch(async (err) => {
    console.error("❌ Role migration failed:", err.message);
    try {
      await disconnectDB();
    } catch {
      // Ignore cleanup error
    }
    process.exit(1);
  });
}

module.exports = { fixRoles };
