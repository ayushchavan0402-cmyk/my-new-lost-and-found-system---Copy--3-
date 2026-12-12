(async function () {
  const user = await window.Auth.requireAuth(["admin"]);
  if (!user) return;
  window.Nav.renderNavbar(user);

  const root = document.getElementById("incidentRoot");
  const printBtn = document.getElementById("printIncidentBtn");
  printBtn.addEventListener("click", () => window.print());

  const params = new URLSearchParams(window.location.search);
  const caseId = params.get("id");
  if (!caseId) {
    root.innerHTML = `<div class="empty-state"><h3>Missing Case ID</h3><a href="/admin.html" class="btn btn-primary">Back to Admin</a></div>`;
    return;
  }

  try {
    const res = await window.API.get(`/admin/discrepancies/${caseId}`);
    const { discrepancyCase: dc, auditHistory = [] } = res.data || {};
    const { escapeHtml, formatDate, statusBadge } = window.UI;
    const item = dc.foundItemId || {};
    const finder = dc.finder || {};
    const snap = dc.countsSnapshot || {};

    const fmtCash = (v) => (v !== null && v !== undefined ? `INR ${v}` : "Not recorded");

    root.innerHTML = `
      <div class="card" style="padding:30px;">
        <div style="display:flex;justify-content:space-between;align-items:start;gap:12px;border-bottom:1px solid var(--border);padding-bottom:16px;margin-bottom:18px;">
          <div>
            <div style="font-size:0.78rem;text-transform:uppercase;color:var(--text-muted);font-weight:700;">CampusFind Official Incident Report</div>
            <h2 style="font-size:1.5rem;margin-top:4px;">Case #${escapeHtml(String(dc._id).slice(-8).toUpperCase())} — ${escapeHtml(item.itemName || "Found Item")}</h2>
            <div style="font-size:0.84rem;color:var(--text-muted);margin-top:4px;">
              Receipt Token: <strong>${escapeHtml(item.receiptToken || "N/A")}</strong> • Opened ${formatDate(dc.createdAt)}
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${statusBadge(dc.status)}
            ${dc.confirmedMisconduct ? '<span class="badge badge-banned">Confirmed Misconduct</span>' : ""}
            ${dc.escalatedToCollegeAuthority ? '<span class="badge badge-escalated">Escalated to College Authority</span>' : ""}
          </div>
        </div>

        <div class="grid grid-2" style="gap:16px;margin-bottom:20px;">
          <div style="padding:14px;background:var(--surface-muted);border-radius:var(--radius-sm);">
            <h3 style="font-size:0.95rem;margin-bottom:8px;">Finder Accountability Record</h3>
            <div style="font-size:0.86rem;display:grid;gap:4px;">
              <div><strong>Finder Name:</strong> ${escapeHtml(finder.name || "Unknown")}</div>
              <div><strong>Finder PRN:</strong> ${escapeHtml(dc.finderPRN || finder.prn || "—")}</div>
              <div><strong>Department:</strong> ${escapeHtml(finder.department || "—")}</div>
              <div><strong>Current Trust Score:</strong> ${finder.trustScore ?? 100} / 100</div>
              <div><strong>Flags:</strong> ${escapeHtml((dc.flags || []).join(", ") || "None")}</div>
            </div>
          </div>

          <div style="padding:14px;background:var(--surface-muted);border-radius:var(--radius-sm);">
            <h3 style="font-size:0.95rem;margin-bottom:8px;">Cash Counts Comparison</h3>
            <div style="font-size:0.86rem;display:grid;gap:4px;">
              <div><strong>Owner Lost Report Approx:</strong> ${escapeHtml(fmtCash(snap.lostReportCash))}</div>
              <div><strong>Finder Declared Cash:</strong> ${escapeHtml(fmtCash(snap.finderDeclaredCash))}</div>
              <div><strong>Admin Counted at Receipt:</strong> ${escapeHtml(fmtCash(snap.adminCountedCash))}</div>
              <div><strong>Claimant Claimed Cash:</strong> ${escapeHtml(fmtCash(snap.claimedCash))}</div>
              <div><strong>Cash Handed Over:</strong> ${escapeHtml(fmtCash(snap.handedOverCash))}</div>
            </div>
          </div>
        </div>

        <div style="margin-bottom:20px;">
          <h3 style="font-size:0.95rem;margin-bottom:8px;">Case Notes, Evidence &amp; Finder Explanation</h3>
          <div style="padding:12px;border:1px solid var(--border);border-radius:var(--radius-sm);font-size:0.86rem;display:grid;gap:8px;">
            <div><strong>Admin Case Notes:</strong> ${escapeHtml(dc.notes || "—")}</div>
            <div><strong>Finder Explanation:</strong> ${escapeHtml(dc.finderExplanation || "Not submitted yet")}</div>
            <div><strong>Resolution Note:</strong> ${escapeHtml(dc.resolutionNote || "—")}</div>
            ${
              (dc.evidenceFiles || []).length
                ? `<div><strong>Evidence / CCTV Notes:</strong>
                    <ul style="margin-left:18px;margin-top:4px;">
                      ${dc.evidenceFiles
                        .map(
                          (ev) => `<li>${escapeHtml(ev.note || "File attached")}${ev.path ? ` — <a href="${escapeHtml(ev.path)}" target="_blank" rel="noopener noreferrer">View Evidence</a>` : ""}</li>`
                        )
                        .join("")}
                    </ul>
                  </div>`
                : ""
            }
          </div>
        </div>

        <div>
          <h3 style="font-size:0.95rem;margin-bottom:8px;">Timeline &amp; Audit History</h3>
          ${
            auditHistory.length
              ? `<div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Details</th></tr>
                    </thead>
                    <tbody>
                      ${auditHistory
                        .map(
                          (a) => `
                        <tr>
                          <td style="font-size:0.8rem;">${escapeHtml(new Date(a.createdAt).toLocaleString("en-IN"))}</td>
                          <td style="font-size:0.82rem;">${escapeHtml(a.actorLabel)}</td>
                          <td><span class="badge badge-approved">${escapeHtml(a.action)}</span></td>
                          <td style="font-size:0.82rem;">${escapeHtml(a.details)}</td>
                        </tr>
                      `
                        )
                        .join("")}
                    </tbody>
                  </table>
                </div>`
              : `<p style="color:var(--text-muted);font-size:0.85rem;">No audit events linked.</p>`
          }
        </div>
      </div>
    `;
  } catch (err) {
    root.innerHTML = `<div class="empty-state"><h3>Failed to load report</h3><p>${window.UI.escapeHtml(err.message)}</p></div>`;
  }
})();
