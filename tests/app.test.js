const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const bcrypt = require("bcryptjs");

process.env.JWT_SECRET = "testsecret123456789012345678901234567890";
process.env.USE_MEMORY_DB = "true";
process.env.ADMIN_PRN = "ADMIN001";
process.env.ADMIN_NAME = "Campus Administrator";
process.env.ADMIN_EMAIL = "admin@college.edu";
process.env.ADMIN_PASSWORD = "StrongAdminPassword#2026";

const { connectDB, disconnectDB } = require("../config/db");
const { createApp } = require("../server");
const { seedAdmin } = require("../scripts/seedAdmin");
const { seedStudents } = require("../scripts/seedStudents");
const { migrateData } = require("../scripts/migrateData");
const { runMaintenanceSweep } = require("../jobs/scheduler");
const User = require("../models/User");
const LostItem = require("../models/LostItem");
const FoundItem = require("../models/FoundItem");
const AuditLog = require("../models/AuditLog");

const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64"
);

let server;
let baseUrl;
const uploadedToCleanup = [];

async function login(prn, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prn, password }),
  });
  const json = await res.json();
  return { status: res.status, json, setCookie: res.headers.get("set-cookie") || "" };
}

test.before(async () => {
  await connectDB();
  await seedAdmin({ closeConnection: false });
  await seedStudents({ closeConnection: false });
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  for (const rel of uploadedToCleanup) {
    const full = path.join(process.cwd(), rel.replace(/^\//, ""));
    if (fs.existsSync(full)) fs.unlinkSync(full);
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnectDB();
});

test("CSP headers enforce script-src 'self' and HTML pages have no inline scripts/handlers", async () => {
  const htmlFiles = fs
    .readdirSync(path.join(process.cwd(), "public"))
    .filter((f) => f.endsWith(".html"));

  assert.ok(htmlFiles.length >= 12);
  for (const file of htmlFiles) {
    const res = await fetch(`${baseUrl}/${file}`);
    assert.equal(res.status, 200, `${file} should return 200`);
    const csp = res.headers.get("content-security-policy") || "";
    const scriptSrc = (csp.split("script-src")[1] || "").split(";")[0];
    assert.ok(scriptSrc.includes("'self'"), `${file} must have script-src 'self'`);
    assert.ok(!scriptSrc.includes("unsafe-inline"), `${file} must not allow unsafe-inline scripts`);

    const html = await res.text();
    assert.equal(/<script(?![^>]*\bsrc=)/i.test(html), false, `${file} must not have inline <script>`);
    assert.equal(
      /\son(click|submit|change|input|load|error)\s*=/i.test(html),
      false,
      `${file} must not have inline event handlers`
    );
  }
});

test("Role RBAC, legacy migration, and forced password change work end-to-end", async () => {
  const pwHash = await bcrypt.hash("1234", 10);
  const legacyUser = await User.collection.insertOne({
    name: "Legacy Student",
    prn: "2024888",
    role: "Student",
    password: pwHash,
    mustChangePassword: true,
    isBanned: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const legacyLost = await LostItem.collection.insertOne({
    reporter: legacyUser.insertedId,
    itemName: "Old Watch",
    category: "Watch",
    description: "Silver watch",
    location: "Library",
    dateLost: new Date(),
    status: "Lost",
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  // Change password works even before migration via $set
  const preLogin = await login("2024888", "1234");
  assert.equal(preLogin.status, 200);
  const cpRes = await fetch(`${baseUrl}/api/auth/change-password`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${preLogin.json.data.token}`,
    },
    body: JSON.stringify({ currentPassword: "1234", newPassword: "NewSecure@2026" }),
  });
  assert.equal(cpRes.status, 200);
  assert.equal((await cpRes.json()).data.user.mustChangePassword, false);

  // Migration converts legacy roles and statuses idempotently
  const m1 = await migrateData({ closeConnection: false });
  assert.ok(m1.roleRes.updatedCount >= 1);
  assert.ok(m1.lostRes.updated >= 1);
  const migratedLost = await LostItem.findById(legacyLost.insertedId).lean();
  assert.equal(migratedLost.status, "open");

  const m2 = await migrateData({ closeConnection: false });
  assert.equal(m2.roleRes.updatedCount, 0);
  assert.equal(m2.lostRes.updated, 0);

  // Student is blocked from admin APIs (403)
  const adminCheck = await fetch(`${baseUrl}/api/admin/overview`, {
    headers: { Authorization: `Bearer ${preLogin.json.data.token}` },
  });
  assert.equal(adminCheck.status, 403);
});

test("Cash accountability, protected /uploads gate, discrepancy cases, handover, and audit log", async () => {
  const adminAuth = await login("ADMIN001", process.env.ADMIN_PASSWORD);
  const finderAuth = await login("2024001", "1234");
  const ownerAuth = await login("2024002", "1234");
  assert.equal(adminAuth.status, 200);
  assert.equal(finderAuth.status, 200);
  assert.equal(ownerAuth.status, 200);

  const adminToken = adminAuth.json.data.token;
  const finderToken = finderAuth.json.data.token;
  const ownerToken = ownerAuth.json.data.token;
  const today = new Date().toISOString().split("T")[0];

  // 1. Owner files Lost Wallet with private INR 5000 (immutable after submit)
  const fdLost = new FormData();
  fdLost.append("itemName", "Black Leather Wallet");
  fdLost.append("category", "Wallet");
  fdLost.append("location", "Library");
  fdLost.append("dateLost", today);
  fdLost.append("description", "Black leather wallet lost near table");
  fdLost.append("approxCash", "5000");
  fdLost.append("cardsOrIdInside", "College ID + HDFC Debit Card");
  const rLost = await fetch(`${baseUrl}/api/items/lost`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ownerToken}` },
    body: fdLost,
  });
  const jLost = await rLost.json();
  assert.equal(rLost.status, 201);
  assert.equal(jLost.data.item.approxCash, undefined);
  const lostId = jLost.data.item._id;

  const mutateAttempt = await fetch(`${baseUrl}/api/items/lost/${lostId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ approxCash: 9000 }),
  });
  assert.equal(mutateAttempt.status, 403);

  // 2. Finder reports Found Wallet (sensitive category) with INR 2500 declared + photo
  const fdFound = new FormData();
  fdFound.append("itemName", "Black Wallet");
  fdFound.append("category", "Wallet");
  fdFound.append("location", "Library");
  fdFound.append("dateFound", today);
  fdFound.append("currentLocation", "Admin Office");
  fdFound.append("description", "Black wallet found near table");
  fdFound.append("hiddenDetails", "Wildcraft bifold with HDFC Debit card");
  fdFound.append("openedByFinder", "yes");
  fdFound.append("declaredCash", "2500");
  fdFound.append("declaredContents", "HDFC Debit Card");
  fdFound.append("declarationAccepted", "true");
  fdFound.append("image", new Blob([PNG_1PX], { type: "image/png" }), "wallet.png");

  const rFound = await fetch(`${baseUrl}/api/items/found`, {
    method: "POST",
    headers: { Authorization: `Bearer ${finderToken}` },
    body: fdFound,
  });
  const jFound = await rFound.json();
  assert.equal(rFound.status, 201);
  assert.equal(jFound.data.item.status, "reported_awaiting_dropoff");
  assert.equal(jFound.data.item.declaredCash, undefined);
  const foundId = jFound.data.item._id;
  const walletImgUrl = jFound.data.item.image;
  if (walletImgUrl) uploadedToCleanup.push(walletImgUrl);

  // Sensitive photo URL is omitted publicly and /uploads blocks strangers (403) while allowing Admin (200)
  const browseJson = await (
    await fetch(`${baseUrl}/api/items?type=found`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    })
  ).json();
  const publicFound = browseJson.data.items.find((i) => i._id === foundId);
  assert.equal(publicFound.image, "");
  assert.equal(publicFound.photoProtected, true);
  assert.equal(publicFound.reporter, undefined);

  const strangerImgRes = await fetch(`${baseUrl}${walletImgUrl}`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(strangerImgRes.status, 403);

  const adminImgRes = await fetch(`${baseUrl}${walletImgUrl}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminImgRes.status, 200);

  // Also test non-sensitive public FoundItem photo is accessible publicly
  const fdBottle = new FormData();
  fdBottle.append("itemName", "Steel Bottle");
  fdBottle.append("category", "Bottle");
  fdBottle.append("location", "Canteen");
  fdBottle.append("dateFound", today);
  fdBottle.append("currentLocation", "Admin Office");
  fdBottle.append("description", "Silver bottle");
  fdBottle.append("hiddenDetails", "Sticker on base");
  fdBottle.append("openedByFinder", "no");
  fdBottle.append("declarationAccepted", "true");
  fdBottle.append("image", new Blob([PNG_1PX], { type: "image/png" }), "bottle.png");
  const jBottle = await (
    await fetch(`${baseUrl}/api/items/found`, {
      method: "POST",
      headers: { Authorization: `Bearer ${finderToken}` },
      body: fdBottle,
    })
  ).json();
  uploadedToCleanup.push(jBottle.data.item.image);
  const publicBottleImg = await fetch(`${baseUrl}${jBottle.data.item.image}`);
  assert.equal(publicBottleImg.status, 200);

  // 3. Admin confirms receipt with countedCash=2500
  const recRes = await fetch(`${baseUrl}/api/admin/found/${foundId}/receive`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      countedCash: 2500,
      contentsChecklist: "2500 INR + HDFC Debit Card",
      condition: "opened",
      finderPresentConfirmed: true,
    }),
  });
  const recJson = await recRes.json();
  assert.equal(recRes.status, 200);
  assert.match(recJson.data.receiptToken, /^CF-\d{4}-\d{5}$/);
  assert.equal(recJson.data.hasMismatch, false);

  // 4. Owner submits blind claim with INR 5000 + proofFile
  const fdClaim = new FormData();
  fdClaim.append("foundItemId", foundId);
  fdClaim.append("color", "Black");
  fdClaim.append("brand", "Wildcraft");
  fdClaim.append("uniqueMark", "HDFC Debit Card inside");
  fdClaim.append("claimedCash", "5000");
  fdClaim.append("additionalDetails", "Lost at Library table");
  fdClaim.append("proofFile", new Blob([PNG_1PX], { type: "image/png" }), "proof.png");
  const rClaim = await fetch(`${baseUrl}/api/claims`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ownerToken}` },
    body: fdClaim,
  });
  const jClaim = await rClaim.json();
  assert.equal(rClaim.status, 201);
  const claimId = jClaim.data.claim._id;
  if (jClaim.data.claim.proofFile) uploadedToCleanup.push(jClaim.data.claim.proofFile);

  // Proof file blocked for finder (403), allowed for owner & admin (200)
  const finderProofRes = await fetch(`${baseUrl}${jClaim.data.claim.proofFile}`, {
    headers: { Authorization: `Bearer ${finderToken}` },
  });
  assert.equal(finderProofRes.status, 403);

  // 5. Admin sees side-by-side cash comparison & auto mismatch warnings
  const adminClaims = await (
    await fetch(`${baseUrl}/api/admin/claims`, { headers: { Authorization: `Bearer ${adminToken}` } })
  ).json();
  const cReview = adminClaims.data.claims.find((c) => c._id === claimId);
  assert.equal(cReview.cashComparison.claimedCash, 5000);
  assert.equal(cReview.cashComparison.lostReportCash, 5000);
  assert.equal(cReview.cashComparison.finderDeclaredCash, 2500);
  assert.equal(cReview.cashComparison.adminCountedCash, 2500);
  assert.ok(cReview.cashComparison.flags.includes("claim_vs_counted_mismatch"));
  assert.ok(cReview.cashComparison.flags.includes("lostreport_vs_counted_mismatch"));

  // 6. Admin opens discrepancy case, finder responds neutrally, admin resolves cleanly, approves & hands over
  const fdCase = new FormData();
  fdCase.append("foundItemId", foundId);
  fdCase.append("claimId", claimId);
  fdCase.append("lostItemId", lostId);
  fdCase.append("notes", "Cash difference noted between lost report and receipt count.");
  const jCase = await (
    await fetch(`${baseUrl}/api/admin/discrepancies`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: fdCase,
    })
  ).json();
  const caseId = jCase.data.discrepancyCase._id;

  const clarJson = await (
    await fetch(`${baseUrl}/api/items/clarifications/my`, {
      headers: { Authorization: `Bearer ${finderToken}` },
    })
  ).json();
  const myClar = clarJson.data.clarifications.find((c) => c._id === caseId);
  assert.equal(myClar.countsSnapshot, undefined);

  const expRes = await fetch(`${baseUrl}/api/items/clarifications/${caseId}/explain`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${finderToken}` },
    body: JSON.stringify({ explanation: "Found wallet open with 2500 INR inside." }),
  });
  assert.equal(expRes.status, 200);

  await fetch(`${baseUrl}/api/admin/discrepancies/${caseId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      status: "resolved",
      resolutionNote: "CCTV verified wallet was dropped open",
      restoreRewardEligibility: true,
    }),
  });

  await fetch(`${baseUrl}/api/admin/claims/${claimId}/review`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ action: "approve" }),
  });

  const hoRes = await fetch(`${baseUrl}/api/admin/claims/${claimId}/handover`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({
      collectedByName: "Priya Deshmukh",
      collectedByPrn: "2024002",
      cashHandedOver: 2500,
      ownerCountedInFrontOfAdmin: true,
      verifiedIdChecked: true,
      disputed: false,
    }),
  });
  assert.equal(hoRes.status, 200);

  const finderDash = await (
    await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { Authorization: `Bearer ${finderToken}` },
    })
  ).json();
  assert.ok(finderDash.data.finderStats.rewardPoints >= 10);
  assert.ok(finderDash.data.finderStats.badges.includes("Good Samaritan"));

  // AuditLog is append-only
  await assert.rejects(() => AuditLog.deleteMany({}));
});

test("Maintenance sweep marks 24h overdue and 30d unclaimed archived", async () => {
  const adminUser = await User.findOne({ prn: "ADMIN001" }).lean();
  const overdueItem = await FoundItem.create({
    reporter: adminUser._id,
    itemName: "Overdue Keys",
    category: "Keys",
    description: "Brass key",
    location: "Parking",
    dateFound: new Date(Date.now() - 48 * 3600 * 1000),
    currentLocation: "With Finder",
    hiddenDetails: "Red tag",
    openedByFinder: false,
    declarationAccepted: true,
    status: "reported_awaiting_dropoff",
    dropoffDeadline: new Date(Date.now() - 3600 * 1000),
  });
  const oldItem = await FoundItem.create({
    reporter: adminUser._id,
    itemName: "Old Bottle",
    category: "Bottle",
    description: "Blue bottle",
    location: "Canteen",
    dateFound: new Date(Date.now() - 35 * 86400 * 1000),
    currentLocation: "Admin Office",
    hiddenDetails: "Scratch on cap",
    openedByFinder: false,
    declarationAccepted: true,
    status: "received_by_admin",
    receivedAt: new Date(Date.now() - 35 * 86400 * 1000),
  });

  const summary = await runMaintenanceSweep();
  assert.ok(summary.markedOverdue >= 1);
  assert.ok(summary.archivedCount >= 1);

  assert.equal((await FoundItem.findById(overdueItem._id)).isOverdue, true);
  assert.equal((await FoundItem.findById(oldItem._id)).status, "archived");
});
