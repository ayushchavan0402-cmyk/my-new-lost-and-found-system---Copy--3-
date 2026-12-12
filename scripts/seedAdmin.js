require("dotenv").config();
const bcrypt = require("bcryptjs");
const { connectDB, disconnectDB } = require("../config/db");
const User = require("../models/User");

const WEAK_PASSWORDS = new Set([
  "1234",
  "123456",
  "12345678",
  "password",
  "admin",
  "admin123",
  "qwerty",
  "replace_with_a_strong_admin_password_min_8_chars",
]);

async function seedAdmin({ closeConnection = true } = {}) {
  const adminPrn = String(process.env.ADMIN_PRN || "").trim().toUpperCase();
  const adminName = String(process.env.ADMIN_NAME || "Campus Administrator").trim();
  const adminEmail = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const adminPassword = String(process.env.ADMIN_PASSWORD || "");

  if (!adminPrn || !adminPassword) {
    throw new Error(
      "ADMIN_PRN and ADMIN_PASSWORD must be set in .env before running scripts/seedAdmin.js."
    );
  }
  if (adminPassword.length < 8 || WEAK_PASSWORDS.has(adminPassword.toLowerCase())) {
    throw new Error(
      "ADMIN_PASSWORD in .env is too weak. Use at least 8 characters and avoid common defaults."
    );
  }

  if (closeConnection) {
    await connectDB();
  }

  await User.syncIndexes();

  // Hash password exactly once (User schema has no password-hashing pre-save hook)
  const hashedPassword = await bcrypt.hash(adminPassword, 10);

  const updateFields = {
    prn: adminPrn,
    name: adminName,
    role: "admin",
    password: hashedPassword,
    mustChangePassword: false,
    isVerified: true,
    isBanned: false,
    department: "Administration",
  };
  if (adminEmail) {
    updateFields.email = adminEmail;
  }

  const admin = await User.findOneAndUpdate(
    { prn: adminPrn },
    { $set: updateFields },
    {
      upsert: true,
      returnDocument: "after",
      setDefaultsOnInsert: true,
      runValidators: true,
    }
  );

  console.log(`✅ Admin account seeded/updated: PRN=${admin.prn} | Name=${admin.name} | Role=${admin.role}`);

  if (closeConnection) {
    await disconnectDB();
  }

  return admin;
}

if (require.main === module) {
  seedAdmin().catch(async (err) => {
    console.error("❌ Admin seed failed:", err.message);
    try {
      await disconnectDB();
    } catch {
      // Ignore cleanup error
    }
    process.exit(1);
  });
}

module.exports = { seedAdmin };
