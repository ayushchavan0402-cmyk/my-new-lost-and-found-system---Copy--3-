require("dotenv").config();
const bcrypt = require("bcryptjs");
const { connectDB, disconnectDB } = require("../config/db");
const User = require("../models/User");
const LostItem = require("../models/LostItem");
const FoundItem = require("../models/FoundItem");
const Claim = require("../models/Claim");
const ClaimMessage = require("../models/ClaimMessage");
const Notification = require("../models/Notification");
const AuditLog = require("../models/AuditLog");

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

async function seedDatabase({ closeConnection = true } = {}) {
  if (closeConnection) {
    await connectDB();
  }

  await User.syncIndexes();

  await Promise.all([
    Notification.deleteMany({}),
    ClaimMessage.deleteMany({}),
    Claim.deleteMany({}),
    LostItem.deleteMany({}),
    FoundItem.deleteMany({}),
    User.deleteMany({}),
  ]);

  const adminPassword = process.env.ADMIN_PASSWORD || "CfAdmin#2026!9vK4";
  const [adminPw, studentPw] = await Promise.all([
    bcrypt.hash(adminPassword, 10),
    bcrypt.hash("1234", 10),
  ]);

  const [admin, aarav, priya] = await User.create([
    {
      name: process.env.ADMIN_NAME || "Campus Administrator",
      prn: (process.env.ADMIN_PRN || "ADMIN001").toUpperCase(),
      email: (process.env.ADMIN_EMAIL || "admin@college.edu").toLowerCase(),
      phone: "9800000001",
      department: "Administration",
      year: "Final Year",
      password: adminPw,
      role: "admin",
      mustChangePassword: false,
      isVerified: true,
    },
    {
      name: "Aarav Sharma",
      prn: "2024001",
      email: "aarav@college.edu",
      phone: "9876543210",
      department: "Computer Engineering",
      year: "Third Year",
      password: studentPw,
      role: "student",
      mustChangePassword: true,
      isVerified: true,
      rewardPoints: 10,
      returnedCount: 1,
      badges: ["Good Samaritan"],
    },
    {
      name: "Priya Deshmukh",
      prn: "2024002",
      email: "priya@college.edu",
      phone: "9876543211",
      department: "Information Technology",
      year: "Second Year",
      password: studentPw,
      role: "student",
      mustChangePassword: true,
      isVerified: true,
    },
  ]);

  const lostItems = await LostItem.create([
    {
      reporter: aarav._id,
      itemName: "Black Wildcraft Leather Wallet",
      category: "Wallet",
      description: "Black leather bifold wallet lost near reading hall. Has a small metallic letter A inside.",
      location: "Library",
      dateLost: daysAgo(2),
      image: "/images/sample-wallet.svg",
      status: "open",
    },
    {
      reporter: priya._id,
      itemName: "Silver Casio Analog Watch",
      category: "Watch",
      description: "Stainless steel strap Casio wristwatch with dark blue dial.",
      location: "Sports Ground",
      dateLost: daysAgo(4),
      image: "/images/sample-watch.svg",
      status: "open",
    },
    {
      reporter: priya._id,
      itemName: "College Student ID Card",
      category: "ID Card",
      description: "Lanyard ID card for IT department second year.",
      location: "Canteen",
      dateLost: daysAgo(8),
      image: "/images/sample-idcard.svg",
      status: "resolved",
    },
  ]);

  const foundItems = await FoundItem.create([
    {
      reporter: priya._id,
      itemName: "Black Leather Wallet",
      category: "Wallet",
      description: "Found on the 2nd floor reading table in the main library.",
      location: "Library",
      dateFound: daysAgo(1),
      image: "/images/sample-wallet.svg",
      currentLocation: "Admin Office",
      hiddenDetails: "Brand: Wildcraft, contains library slip #442 and metallic 'A' charm inside.",
      status: "received_by_admin",
      receiptToken: "CF-2026-00001",
      receivedAt: daysAgo(1),
      receivedBy: admin._id,
    },
    {
      reporter: aarav._id,
      itemName: "Apple AirPods Pro Case",
      category: "Electronics",
      description: "White wireless earbuds charging case found near the main canteen counter.",
      location: "Canteen",
      dateFound: daysAgo(2),
      image: "/images/sample-electronics.svg",
      currentLocation: "Admin Office",
      hiddenDetails: "Tiny diagonal scratch on back hinge; blue silicone dust guard inside.",
      status: "claim_pending",
      receiptToken: "CF-2026-00002",
      receivedAt: daysAgo(2),
      receivedBy: admin._id,
    },
    {
      reporter: priya._id,
      itemName: "Navy Blue Backpack",
      category: "Bag",
      description: "Medium laptop backpack left in Seminar Hall B after afternoon lecture.",
      location: "Classroom",
      dateFound: daysAgo(1),
      image: "/images/sample-bag.svg",
      currentLocation: "With Finder",
      hiddenDetails: "Skybags tag; contains Engineering Mathematics notebook inside.",
      status: "reported_awaiting_dropoff",
    },
  ]);

  const claim = await Claim.create({
    student: priya._id,
    claimantPRN: priya.prn,
    foundItem: foundItems[1]._id,
    answers: {
      color: "White",
      brand: "Apple",
      uniqueMark: "Diagonal scratch near hinge and blue dust guard inside",
      additionalDetails: "Dropped around 1:30 PM near coffee counter",
    },
    status: "pending",
  });

  await Notification.create([
    {
      user: aarav._id,
      type: "possible_match",
      title: "Possible Match Found!",
      message: `A found "Black Leather Wallet" at Library may match your lost "${lostItems[0].itemName}".`,
      link: `/search.html?openType=found&openId=${foundItems[0]._id}`,
      isRead: false,
    },
    {
      user: admin._id,
      type: "claim_submitted",
      title: "New Claim Submitted",
      message: `Priya Deshmukh (${priya.prn}) submitted a claim for "${foundItems[1].itemName}".`,
      link: "/admin.html",
      isRead: false,
    },
  ]);

  await AuditLog.create({
    admin: admin._id,
    actorLabel: `${admin.name} (${admin.prn})`,
    action: "seed_database",
    targetType: "System",
    details: `Seeded sample items and claim ${claim._id}.`,
  });

  console.log("🌱 Database seeded successfully!");

  if (closeConnection) {
    await disconnectDB();
  }
}

if (require.main === module) {
  seedDatabase({ closeConnection: true })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("❌ Seed failed:", err);
      process.exit(1);
    });
}

module.exports = { seedDatabase };
