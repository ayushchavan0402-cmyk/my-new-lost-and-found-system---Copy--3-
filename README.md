# CampusFind — College Lost & Found Portal

A full-stack College Lost & Found management portal built with **Node.js, Express 5, MongoDB (Mongoose 9)**, and a responsive **HTML / CSS / Vanilla JavaScript** frontend served from one port under strict `script-src 'self'` Content Security Policy.

## Key Features
- **Authentication & Lowercase RBAC (`student`, `admin`)**: PRN-based login, default student password (`1234`) with forced password change on first login (`/change-password.html`), `bcryptjs` hashing, `express-rate-limit` on auth and upload routes, and backend `requireRole('admin')` guards on all admin endpoints.
- **Cash & Valuables Accountability**:
  - **Found Reports**: Require private `hiddenDetails`, declaration of whether the wallet/bag was opened (`openedByFinder`), cash found (`declaredCash`), cards/ID (`declaredContents`), honesty declaration checkbox, and 24-hour physical drop-off tracking (`node-cron` reminders & overdue flags).
  - **Lost Reports**: Optional private `approxCash` and `cardsOrIdInside` fields (admin-only, immutable after submission).
  - **Admin Receipt Check**: Confirms physical drop-off with `countedCash`, condition (`sealed` / `opened` / `damaged`), contents checklist, finder presence confirmation, sequential `CF-YYYY-NNNNN` receipt token, and automatic `receipt_mismatch` flagging.
- **Verified Claim & Q&A Workflow**: Blind claim submissions (up to 3 attempts per item per user, optional proof upload), side-by-side cash/contents comparison with auto-calculated mismatch warnings, private `ClaimMessage` Q&A thread (`more_info_needed`), Discrepancy Cases with neutral finder clarification & trust scoring, and ID-verified physical handover (or dispute escalation with printable incident report `/incident-report.html`).
- **Privacy & Security**: Sensitive category photos (`Wallet`, `ID Card`, `Phone`, `Mobile`, `Documents`), Lost item details, claim proofs, and discrepancy evidence are gated behind `/uploads/:filename` authorization and never exposed publicly; append-only `AuditLog` tracks every admin action with old/new values.
- **Finder Rewards & Scheduled Archival**: Clean returns award `+10` points, **Good Samaritan** badge, leaderboard visibility, and a printable Appreciation Certificate (`/certificate.html`) at 5+ returns. Unclaimed items older than 30 days are auto-archived by `node-cron`.

## Setup Instructions
1. **Install dependencies**
   ```powershell
   npm install
   ```
2. **Configure environment variables**
   Copy `.env.example` to `.env` and fill in `MONGO_URI`, `JWT_SECRET`, `ADMIN_PRN`, and `ADMIN_PASSWORD`.
3. **Seed accounts & migrate legacy data (if upgrading)**
   ```powershell
   npm run seed:admin
   npm run seed:students
   npm run migrate
   ```
4. **Start the server & run tests**
   ```powershell
   npm start
   npm test
   ```
   Open `http://localhost:5000` in your browser.
