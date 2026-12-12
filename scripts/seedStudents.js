require("dotenv").config();
const bcrypt = require("bcryptjs");
const { connectDB, disconnectDB } = require("../config/db");
const User = require("../models/User");

const SAMPLE_STUDENTS = [
  {
    prn: "2024001",
    name: "Aarav Sharma",
    department: "Computer Engineering",
    year: "Third Year",
  },
  {
    prn: "2024002",
    name: "Priya Deshmukh",
    department: "Information Technology",
    year: "Second Year",
  },
  {
    prn: "2024003",
    name: "Rohan Kulkarni",
    department: "Electronics & Telecommunication",
    year: "First Year",
  },
];

async function seedStudents({ closeConnection = true } = {}) {
  if (closeConnection) {
    await connectDB();
  }

  // Ensure email_1 index matches schema (unique + sparse) so students without email can be upserted
  await User.syncIndexes();

  // Hash default password "1234" exactly once (User schema has no password-hashing pre-save hook)
  const hashedPassword = await bcrypt.hash("1234", 10);

  const upserted = [];
  for (const student of SAMPLE_STUDENTS) {
    const prnStr = String(student.prn).trim().toUpperCase();
    const doc = await User.findOneAndUpdate(
      { prn: prnStr },
      {
        $set: {
          prn: prnStr,
          name: student.name,
          role: "student",
          password: hashedPassword,
          mustChangePassword: true,
          department: student.department || "",
          year: student.year || "",
          isVerified: true,
        },
      },
      {
        upsert: true,
        returnDocument: "after",
        setDefaultsOnInsert: true,
        runValidators: true,
      }
    );
    upserted.push(doc);
  }

  console.log(`✅ Seeded/updated ${upserted.length} student account(s) (default password: 1234):`);
  for (const u of upserted) {
    console.log(`   - PRN: ${u.prn} | Name: ${u.name} | Role: ${u.role}`);
  }

  if (closeConnection) {
    await disconnectDB();
  }

  return upserted;
}

if (require.main === module) {
  seedStudents().catch(async (err) => {
    console.error("❌ Student seed failed:", err.message);
    try {
      await disconnectDB();
    } catch {
      // Ignore cleanup error
    }
    process.exit(1);
  });
}

module.exports = { seedStudents, SAMPLE_STUDENTS };
