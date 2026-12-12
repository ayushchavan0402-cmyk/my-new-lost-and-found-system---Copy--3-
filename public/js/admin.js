(async function () {
  const statsGrid = document.getElementById("adminStatsGrid");
  const tabContent = document.getElementById("adminTabContent");
  const statusFilterEl = document.getElementById("adminStatusFilter");
  const searchInputEl = document.getElementById("adminSearchInput");

  let user;
  try {
    user = await window.Auth.requireAuth(["admin"]);
  } catch (err) {
    tabContent.innerHTML = `
      <div class="empty-state">
        <h3>Unable to verify admin session</h3>
        <p>${window.UI.escapeHtml(err.message)}</p>
        <button type="button" class="btn btn-primary" id="retryAuthBtn">Retry</button>
      </div>
    `;
    const btn = document.getElementById("retryAuthBtn");
    if (btn) btn.addEventListener("click", () => window.location.reload());
    return;
  }
  if (!user) return;
  window.Nav.renderNavbar(user);

  document.getElementById("adminWelcome").textContent = `Admin Desk — ${user.name}`;
  document.getElementById("adminSubtext").textContent = `${user.prn} • Full Verification, Receipt, Cash Accountability & Audit`;

  const state = {
    tab: "claims",
    filter: "all",
    q: "",
    overview: {},
    claims: [],
    foundItems: [],
    lostItems: [],
    discrepancies: [],
    users: [],
  };

  const TAB_FILTERS = {
    claims: [
      { value: "all", label: "All Claims" },
      { value: "pending", label: "Pending" },
      { value: "more_info_needed", label: "More Info Needed" },
      { value: "approved", label: "Approved" },
      { value: "rejected", label: "Rejected" },
      { value: "collected", label: "Collected" },
    ],
    found: [
      { value: "all", label: "All Found" },
      { value: "reported_awaiting_dropoff", label: "Awaiting Drop-Off" },
      { value: "overdue", label: "Overdue (>24h)" },
      { value: "mismatch", label: "Cash Mismatch Flagged" },
      { value: "received_by_admin", label: "Received" },
      { value: "claim_pending", label: "Claim Pending" },
      { value: "claim_approved_awaiting_pickup", label: "Ready for Pickup" },
      { value: "returned", label: "Returned" },
      { value: "disputed", label: "Disputed" },
      { value: "archived", label: "Archived" },
    ],
    lost: [
      { value: "all", label: "All Lost" },
      { value: "open", label: "Open" },
      { value: "matched", label: "Matched" },
      { value: "resolved", label: "Resolved" },
    ],
    discrepancies: [
      { value: "all", label: "All Cases" },
      { value: "open", label: "Open" },
      { value: "investigating", label: "Investigating" },
      { value: "escalated", label: "Escalated" },
      { value: "resolved", label: "Resolved" },
    ],
    users: [
      { value: "all", label: "All Users" },
      { value: "student", label: "Students" },
      { value: "admin", label: "Admins" },
      { value: "banned", label: "Banned" },
    ],
  };

  function syncFilterOptions() {
    const opts = TAB_FILTERS[state.tab] || [];
    statusFilterEl.innerHTML = opts
      .map((o) => `<option value="${o.value}" ${state.filter === o.value ? "selected" : ""}>${o.label}</option>`)
      .join("");
  }

  function fmtInr(val) {
    if (val === null || val === undefined || val === "") return "Not recorded";
    return `INR ${val}`;
  }

  function renderStats() {
    const ov = state.overview || {};
    statsGrid.style.gridTemplateColumns = "repeat(auto-fit, minmax(175px, 1fr))";
    statsGrid.innerHTML = `
      <div class="stat-card">
        <div><div class="stat-label">Awaiting Drop-Off</div><div class="stat-value">${ov.awaitingDropoffCount || 0}</div></div>
        <div class="stat-icon" style="background:var(--status-pending-bg);color:var(--status-pending-text);">📦</div>
      </div>
      <div class="stat-card">
        <div><div class="stat-label">Overdue (&gt;24h)</div><div class="stat-value">${ov.overdueCount || 0}</div></div>
        <div class="stat-icon" style="background:var(--status-lost-bg);color:var(--status-lost-text);">🚨</div>
      </div>
      <div class="stat-card">
        <div><div class="stat-label">Received</div><div class="stat-value">${ov.receivedCount || 0}</div></div>
        <div class="stat-icon" style="background:var(--status-found-bg);color:var(--status-found-text);">🧾</div>
      </div>
      <div class="stat-card">
        <div><div class="stat-label">Pending Claims</div><div class="stat-value">${ov.pendingClaimsCount || 0}</div></div>
        <div class="stat-icon" style="background:var(--status-approved-bg);color:var(--status-approved-text);">🙋</div>
      </div>
      <div class="stat-card">
        <div><div class="stat-label">Open Discrepancies</div><div class="stat-value">${ov.openDiscrepancyCount || 0}</div></div>
        <div class="stat-icon" style="background:var(--status-lost-bg);color:var(--status-lost-text);">⚠️</div>
      </div>
      <div class="stat-card">
        <div><div class="stat-label">Returned This Month</div><div class="stat-value">${ov.returnedThisMonthCount || 0}</div></div>
        <div class="stat-icon" style="background:var(--status-collected-bg);color:var(--status-collected-text);">🤝</div>
      </div>
    `;
  }

  async function loadAll() {
    const foundParams = new URLSearchParams({ q: state.tab === "found" ? state.q : "" });
    if (state.tab === "found") {
      if (state.filter === "overdue") foundParams.set("overdue", "true");
      else if (state.filter === "mismatch") foundParams.set("mismatch", "true");
      else foundParams.set("status", state.filter);
    }

    const claimParams = new URLSearchParams({
      status: state.tab === "claims" ? state.filter : "all",
      q: state.tab === "claims" ? state.q : "",
    });
    const lostParams = new URLSearchParams({
      status: state.tab === "lost" ? state.filter : "all",
      q: state.tab === "lost" ? state.q : "",
    });
    const discParams = new URLSearchParams({
      status: state.tab === "discrepancies" ? state.filter : "all",
      q: state.tab === "discrepancies" ? state.q : "",
    });
    const userParams = new URLSearchParams({
      q: state.tab === "users" ? state.q : "",
    });
    if (state.tab === "users") {
      if (state.filter === "banned") userParams.set("banned", "true");
      else if (state.filter !== "all") userParams.set("role", state.filter);
    }

    const settled = await Promise.allSettled([
      window.API.get("/admin/overview"),
      window.API.get(`/admin/claims?${claimParams.toString()}`),
      window.API.get(`/admin/found?${foundParams.toString()}`),
      window.API.get(`/admin/lost?${lostParams.toString()}`),
      window.API.get(`/admin/discrepancies?${discParams.toString()}`),
      window.API.get(`/admin/users?${userParams.toString()}`),
    ]);

    if (settled.every((r) => r.status === "rejected")) {
      const msg = settled[0].reason?.message || "Failed to load admin data.";
      tabContent.innerHTML = `
        <div class="empty-state">
          <h3>Could not load admin workspace</h3>
          <p>${window.UI.escapeHtml(msg)}</p>
          <button type="button" class="btn btn-primary" id="retryAdminBtn">Retry</button>
        </div>
      `;
      const btn = document.getElementById("retryAdminBtn");
      if (btn) btn.addEventListener("click", loadAll);
      return;
    }

    state.overview = settled[0].status === "fulfilled" ? settled[0].value.data?.overview || {} : {};
    state.claims = settled[1].status === "fulfilled" ? settled[1].value.data?.claims || [] : [];
    state.foundItems = settled[2].status === "fulfilled" ? settled[2].value.data?.items || [] : [];
    state.lostItems = settled[3].status === "fulfilled" ? settled[3].value.data?.items || [] : [];
    state.discrepancies = settled[4].status === "fulfilled" ? settled[4].value.data?.cases || [] : [];
    state.users = settled[5].status === "fulfilled" ? settled[5].value.data?.users || [] : [];

    renderStats();
    renderActiveTab();
  }

  function renderActiveTab() {
    if (state.tab === "claims") renderClaimsTab();
    else if (state.tab === "found") renderFoundTab();
    else if (state.tab === "lost") renderLostTab();
    else if (state.tab === "discrepancies") renderDiscrepanciesTab();
    else renderUsersTab();
  }

  function renderClaimsTab() {
    const { escapeHtml, formatDate, statusBadge, itemImageUrl } = window.UI;
    if (!state.claims.length) {
      tabContent.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">🛡️</div>
          <h3>No Claims Found</h3>
          <p>No ownership claims match the current filter.</p>
        </div>
      `;
      return;
    }

    tabContent.innerHTML = `
      <div style="display:grid;gap:16px;">
        ${state.claims
          .map((c) => {
            const msgs = c.messages || [];
            const isReviewable = ["pending", "more_info_needed"].includes(c.status);
            const comp = c.cashComparison || {};
            const allFlags = Array.from(
              new Set([...(c.foundItem?.discrepancyFlags || []), ...(comp.flags || [])])
            );
            const hasCases = (c.discrepancyCases || []).length > 0;
            return `
            <div class="card" style="padding:18px;border-color:${allFlags.length ? "#ef4444" : "var(--border-strong)"};">
              <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px;">
                <div>
                  <strong style="font-size:1.05rem;">${escapeHtml(c.foundItem?.itemName || "Deleted Item")}</strong>
                  ${c.foundItem?.receiptToken ? `<span class="badge badge-approved" style="margin-left:8px;">${escapeHtml(c.foundItem.receiptToken)}</span>` : ""}
                  <span style="font-size:0.82rem;color:var(--text-muted);margin-left:8px;">Claimed ${formatDate(c.createdAt)}</span>
                </div>
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                  ${allFlags.map((f) => `<span class="badge badge-disputed">⚠️ ${escapeHtml(f)}</span>`).join("")}
                  ${statusBadge(c.status)}
                </div>
              </div>

              <!-- Side-by-side Cash & Accountability Comparison (Admin Only) -->
              <div style="padding:12px;margin-bottom:14px;border-radius:var(--radius-sm);background:var(--surface-muted);border:1px solid var(--border);">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                  <strong style="font-size:0.82rem;text-transform:uppercase;color:var(--text-muted);">💰 Cash &amp; Valuables Verification Comparison (Warnings Only — Not Automatic Verdicts)</strong>
                  ${hasCases ? `<span class="badge badge-pending">${c.discrepancyCases.length} Discrepancy Case(s)</span>` : ""}
                </div>
                <div class="grid grid-4" style="gap:10px;font-size:0.85rem;">
                  <div>
                    <div style="color:var(--text-muted);font-size:0.75rem;">Claimant Claimed</div>
                    <strong>${escapeHtml(fmtInr(comp.claimedCash))}</strong>
                  </div>
                  <div>
                    <div style="color:var(--text-muted);font-size:0.75rem;">Owner Lost Report</div>
                    <strong>${escapeHtml(fmtInr(comp.lostReportCash))}</strong>
                    ${c.ownerLostReport?.cardsOrIdInside ? `<div style="font-size:0.75rem;color:var(--text-muted);">Cards: ${escapeHtml(c.ownerLostReport.cardsOrIdInside)}</div>` : ""}
                  </div>
                  <div>
                    <div style="color:var(--text-muted);font-size:0.75rem;">Finder Declared (${c.foundItem?.openedByFinder ? "Opened" : "Sealed"})</div>
                    <strong>${escapeHtml(fmtInr(comp.finderDeclaredCash))}</strong>
                    ${c.foundItem?.declaredContents ? `<div style="font-size:0.75rem;color:var(--text-muted);">Cards: ${escapeHtml(c.foundItem.declaredContents)}</div>` : ""}
                  </div>
                  <div>
                    <div style="color:var(--text-muted);font-size:0.75rem;">Admin Counted at Receipt</div>
                    <strong>${escapeHtml(fmtInr(comp.adminCountedCash))}</strong>
                    ${c.receipt?.condition ? `<div style="font-size:0.75rem;color:var(--text-muted);">Condition: ${escapeHtml(c.receipt.condition)}</div>` : ""}
                  </div>
                </div>
              </div>

              <div class="grid grid-2" style="gap:16px;">
                <div style="padding:14px;background:var(--surface-muted);border-radius:var(--radius-md);">
                  <div style="font-size:0.78rem;font-weight:700;text-transform:uppercase;color:var(--text-muted);margin-bottom:8px;">Claimant Answers &amp; Proof</div>
                  <div style="font-size:0.88rem;margin-bottom:10px;">
                    <strong>${escapeHtml(c.student?.name || "Student")}</strong> (PRN: <strong>${escapeHtml(c.claimantPRN || c.student?.prn || "")}</strong>)
                    ${c.student?.isVerified ? '<span class="badge badge-collected" style="margin-left:6px;">Verified ID</span>' : ""}
                    <div style="color:var(--text-muted);font-size:0.8rem;">${escapeHtml(c.student?.department || "")}${c.student?.phone ? ` • 📞 ${escapeHtml(c.student.phone)}` : ""}</div>
                  </div>
                  <div style="display:grid;gap:4px;font-size:0.86rem;">
                    <div><strong>Color:</strong> ${escapeHtml(c.answers?.color || "—")}</div>
                    <div><strong>Brand:</strong> ${escapeHtml(c.answers?.brand || "—")}</div>
                    <div><strong>Contents / Unique Marks:</strong> ${escapeHtml(c.answers?.uniqueMark || "—")}</div>
                    <div><strong>Claimed Cash:</strong> ${escapeHtml(fmtInr(c.answers?.claimedCash))}</div>
                    <div><strong>When &amp; Where Lost:</strong> ${escapeHtml(c.answers?.additionalDetails || "—")}</div>
                  </div>
                  ${
                    c.proofFile
                      ? `<div style="margin-top:10px;">
                          <div style="font-size:0.78rem;font-weight:600;margin-bottom:4px;">Uploaded Proof:</div>
                          <a href="${escapeHtml(c.proofFile)}" target="_blank" rel="noopener noreferrer">
                            <img src="${escapeHtml(c.proofFile)}" alt="Claimant proof" style="max-height:110px;border-radius:8px;border:1px solid var(--border);">
                          </a>
                        </div>`
                      : ""
                  }
                  ${
                    msgs.length
                      ? `<div style="margin-top:12px;">
                          <div style="font-size:0.78rem;font-weight:700;text-transform:uppercase;color:var(--text-muted);">Private Q&amp;A Thread</div>
                          <div class="qa-thread">
                            ${msgs
                              .map(
                                (m) => `
                              <div class="qa-msg ${m.senderRole === "admin" ? "qa-msg-admin" : "qa-msg-student"}">
                                <strong>${m.senderRole === "admin" ? "Admin" : "Claimant"}:</strong> ${escapeHtml(m.message)}
                              </div>
                            `
                              )
                              .join("")}
                          </div>
                        </div>`
                      : ""
                  }
                </div>

                <div style="padding:14px;background:var(--surface-muted);border-radius:var(--radius-md);">
                  <div style="font-size:0.78rem;font-weight:700;text-transform:uppercase;color:var(--text-muted);margin-bottom:8px;">Found Item &amp; Private Hidden Details (Clear Photo)</div>
                  <div style="display:flex;gap:12px;align-items:start;">
                    <img src="${escapeHtml(itemImageUrl(c.foundItem?.image))}" alt="${escapeHtml(c.foundItem?.itemName || "Item")}" style="width:96px;height:96px;border-radius:8px;object-fit:cover;border:1px solid var(--border);">
                    <div style="font-size:0.85rem;">
                      <div><strong>Category:</strong> ${escapeHtml(c.foundItem?.category || "—")}</div>
                      <div><strong>Found At:</strong> ${escapeHtml(c.foundItem?.location || "—")}</div>
                      <div><strong>Held At:</strong> ${escapeHtml(c.foundItem?.currentLocation || "—")}</div>
                      <div><strong>Finder:</strong> ${escapeHtml(c.foundItem?.reporter?.name || "Unknown")} (${escapeHtml(c.foundItem?.reporter?.prn || "—")} • Trust: ${c.foundItem?.reporter?.trustScore ?? 100})</div>
                      <div><strong>Public Desc:</strong> ${escapeHtml(c.foundItem?.description || "—")}</div>
                    </div>
                  </div>
                  <div style="margin-top:10px;padding:10px;border-radius:var(--radius-sm);background:var(--status-pending-bg);color:var(--status-pending-text);font-size:0.85rem;">
                    <strong>🔒 Private Hidden Details:</strong><br>
                    ${escapeHtml(c.foundItem?.hiddenDetails || "None recorded")}
                  </div>
                  ${
                    c.handover?.handedOverAt
                      ? `<div style="margin-top:10px;padding:10px;border-radius:var(--radius-sm);background:var(--status-collected-bg);color:var(--status-collected-text);font-size:0.82rem;">
                          <strong>Handover Recorded:</strong> Collected by ${escapeHtml(c.handover.collectedByName)} (${escapeHtml(c.handover.collectedByPrn)}) • Cash: ${escapeHtml(fmtInr(c.handover.cashHandedOver))} on ${formatDate(c.handover.handedOverAt)}
                        </div>`
                      : ""
                  }
                </div>
              </div>

              <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-top:14px;">
                <div style="font-size:0.84rem;color:var(--text-secondary);">
                  ${c.adminNote ? `<strong>Admin Note:</strong> ${escapeHtml(c.adminNote)}` : ""}
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  ${
                    c.foundItem?._id
                      ? `<button type="button" class="btn btn-outline btn-sm open-case-btn" data-found-id="${c.foundItem._id}" data-claim-id="${c._id}" data-lost-id="${c.ownerLostReport?._id || ""}" data-name="${escapeHtml(c.foundItem.itemName)}">⚠️ Open Discrepancy Case</button>`
                      : ""
                  }
                  ${
                    isReviewable
                      ? `<button type="button" class="btn btn-outline btn-sm ask-claim-btn" data-id="${c._id}">❓ Ask Question</button>
                         <button type="button" class="btn btn-accent btn-sm review-claim-btn" data-id="${c._id}" data-action="approve">✅ Approve</button>
                         <button type="button" class="btn btn-danger btn-sm review-claim-btn" data-id="${c._id}" data-action="reject">❌ Reject</button>`
                      : ""
                  }
                  ${
                    c.status === "approved"
                      ? `<button type="button" class="btn btn-primary btn-sm handover-claim-btn" data-id="${c._id}" data-name="${escapeHtml(c.student?.name || "")}" data-prn="${escapeHtml(c.claimantPRN || c.student?.prn || "")}" data-item="${escapeHtml(c.foundItem?.itemName || "Item")}" data-cash="${comp.adminCountedCash ?? 0}">🤝 Confirm Handover</button>`
                      : ""
                  }
                </div>
              </div>
            </div>
          `;
          })
          .join("")}
      </div>
    `;

    tabContent.querySelectorAll(".open-case-btn").forEach((btn) => {
      btn.addEventListener("click", () =>
        openDiscrepancyModal({
          foundItemId: btn.dataset.foundId,
          claimId: btn.dataset.claimId,
          lostItemId: btn.dataset.lostId,
          itemName: btn.dataset.name,
        })
      );
    });
    tabContent.querySelectorAll(".ask-claim-btn").forEach((btn) => {
      btn.addEventListener("click", () => openAskModal(btn.dataset.id));
    });
    tabContent.querySelectorAll(".review-claim-btn").forEach((btn) => {
      btn.addEventListener("click", () => openReviewModal(btn.dataset.id, btn.dataset.action));
    });
    tabContent.querySelectorAll(".handover-claim-btn").forEach((btn) => {
      btn.addEventListener("click", () =>
        openHandoverModal({
          claimId: btn.dataset.id,
          defaultName: btn.dataset.name,
          defaultPrn: btn.dataset.prn,
          itemName: btn.dataset.item,
          defaultCash: btn.dataset.cash,
        })
      );
    });
  }

  function renderFoundTab() {
    const { escapeHtml, formatDate, statusBadge, itemImageUrl } = window.UI;
    if (!state.foundItems.length) {
      tabContent.innerHTML = `<div class="empty-state"><h3>No Found Items</h3><p>No found reports match this filter.</p></div>`;
      return;
    }

    tabContent.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Item (Clear Photo)</th>
              <th>Finder PRN</th>
              <th>Cash (Decl / Count)</th>
              <th>Token / Flags</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${state.foundItems
              .map(
                (i) => `
              <tr>
                <td>
                  <div style="display:flex;align-items:center;gap:10px;">
                    <img src="${escapeHtml(itemImageUrl(i.image))}" alt="${escapeHtml(i.itemName)}" style="width:48px;height:48px;border-radius:8px;object-fit:cover;">
                    <div>
                      <div style="font-weight:600;">${escapeHtml(i.itemName)}</div>
                      <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(i.category)} • ${escapeHtml(i.location)} • ${formatDate(i.dateFound)}</div>
                      <div style="font-size:0.76rem;color:var(--text-secondary);">Hidden: ${escapeHtml(i.hiddenDetails || "—")}</div>
                    </div>
                  </div>
                </td>
                <td style="font-size:0.84rem;">
                  <strong>${escapeHtml(i.reporter?.prn || "—")}</strong><br>
                  <span style="color:var(--text-muted);">${escapeHtml(i.reporter?.name || "")} (Trust: ${i.reporter?.trustScore ?? 100})</span>
                </td>
                <td style="font-size:0.82rem;">
                  <div>Opened: <strong>${i.openedByFinder ? "Yes" : "No"}</strong></div>
                  <div>Decl: <strong>${escapeHtml(fmtInr(i.declaredCash))}</strong></div>
                  <div>Count: <strong>${escapeHtml(fmtInr(i.countedCash ?? i.receipt?.countedCash))}</strong></div>
                </td>
                <td style="font-size:0.82rem;">
                  ${i.receiptToken ? `<span class="badge badge-approved">${escapeHtml(i.receiptToken)}</span>` : `Due: ${formatDate(i.dropoffDeadline)}`}
                  ${i.computedOverdue ? `<div style="margin-top:4px;"><span class="badge badge-overdue">🚨 Overdue</span></div>` : ""}
                  ${(i.discrepancyFlags || []).length ? `<div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap;">${i.discrepancyFlags.map((f) => `<span class="badge badge-disputed">⚠️ ${escapeHtml(f)}</span>`).join("")}</div>` : ""}
                </td>
                <td>${statusBadge(i.status)}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${
                      i.status === "reported_awaiting_dropoff"
                        ? `<button type="button" class="btn btn-accent btn-sm confirm-receipt-btn" data-id="${i._id}" data-name="${escapeHtml(i.itemName)}" data-decl-cash="${i.declaredCash ?? ""}" data-opened="${i.openedByFinder ? "Yes" : "No"}" data-decl-contents="${escapeHtml(i.declaredContents || "")}">✅ Confirm Receipt</button>`
                        : ""
                    }
                    ${
                      ["received_by_admin", "claim_pending"].includes(i.status)
                        ? `<button type="button" class="btn btn-outline btn-sm match-suggest-btn" data-id="${i._id}" data-name="${escapeHtml(i.itemName)}">✨ Matches</button>`
                        : ""
                    }
                    <button type="button" class="btn btn-outline btn-sm open-case-found-btn" data-id="${i._id}" data-name="${escapeHtml(i.itemName)}">⚠️ Case</button>
                    <button type="button" class="btn btn-outline btn-sm edit-found-btn" data-id="${i._id}">Edit</button>
                    <button type="button" class="btn btn-outline btn-sm merge-found-btn" data-id="${i._id}">Merge</button>
                    ${
                      i.status !== "archived"
                        ? `<button type="button" class="btn btn-outline btn-sm archive-found-btn" data-id="${i._id}">Archive</button>`
                        : ""
                    }
                    <button type="button" class="btn btn-danger btn-sm delete-item-btn" data-type="found" data-id="${i._id}" data-name="${escapeHtml(i.itemName)}">Delete</button>
                  </div>
                </td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    tabContent.querySelectorAll(".confirm-receipt-btn").forEach((btn) => {
      btn.addEventListener("click", () =>
        openReceiptModal({
          foundId: btn.dataset.id,
          itemName: btn.dataset.name,
          declaredCash: btn.dataset.declCash,
          opened: btn.dataset.opened,
          declaredContents: btn.dataset.declContents,
        })
      );
    });
    tabContent.querySelectorAll(".match-suggest-btn").forEach((btn) => {
      btn.addEventListener("click", () => openMatchSuggestionsModal(btn.dataset.id, btn.dataset.name));
    });
    tabContent.querySelectorAll(".open-case-found-btn").forEach((btn) => {
      btn.addEventListener("click", () =>
        openDiscrepancyModal({ foundItemId: btn.dataset.id, itemName: btn.dataset.name })
      );
    });
    tabContent.querySelectorAll(".edit-found-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = state.foundItems.find((x) => x._id === btn.dataset.id);
        if (item) openEditItemModal("found", item);
      });
    });
    tabContent.querySelectorAll(".merge-found-btn").forEach((btn) => {
      btn.addEventListener("click", () => openMergeModal(btn.dataset.id));
    });
    tabContent.querySelectorAll(".archive-found-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await window.API.patch(`/admin/found/${btn.dataset.id}/archive`, {});
          window.UI.showToast("Item archived.", "success");
          await loadAll();
        } catch (err) {
          window.UI.showToast(err.message, "error");
        }
      });
    });
    attachDeleteHandlers();
  }

  function renderLostTab() {
    const { escapeHtml, formatDate, statusBadge } = window.UI;
    if (!state.lostItems.length) {
      tabContent.innerHTML = `<div class="empty-state"><h3>No Lost Reports</h3><p>No lost reports match this filter.</p></div>`;
      return;
    }

    tabContent.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Reporter PRN</th>
              <th>Location / Date</th>
              <th>Private Valuables (Admin Only)</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${state.lostItems
              .map(
                (i) => `
              <tr>
                <td>
                  <strong>${escapeHtml(i.itemName)}</strong>
                  <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(i.category)}</div>
                  <div style="font-size:0.78rem;max-width:220px;">${escapeHtml(i.description)}</div>
                </td>
                <td style="font-size:0.84rem;">
                  <strong>${escapeHtml(i.reporter?.prn || "—")}</strong><br>
                  <span style="color:var(--text-muted);">${escapeHtml(i.reporter?.name || "")}</span>
                </td>
                <td style="font-size:0.82rem;">${escapeHtml(i.location)}<br>${formatDate(i.dateLost)}</td>
                <td style="font-size:0.82rem;">
                  <div>Cash: <strong>${escapeHtml(fmtInr(i.approxCash))}</strong></div>
                  <div>Cards/ID: ${escapeHtml(i.cardsOrIdInside || "—")}</div>
                </td>
                <td>${statusBadge(i.status)}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-outline btn-sm edit-lost-btn" data-id="${i._id}">Edit</button>
                    <button type="button" class="btn btn-danger btn-sm delete-item-btn" data-type="lost" data-id="${i._id}" data-name="${escapeHtml(i.itemName)}">Delete</button>
                  </div>
                </td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    tabContent.querySelectorAll(".edit-lost-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = state.lostItems.find((x) => x._id === btn.dataset.id);
        if (item) openEditItemModal("lost", item);
      });
    });
    attachDeleteHandlers();
  }

  function renderDiscrepanciesTab() {
    const { escapeHtml, formatDate, statusBadge } = window.UI;
    if (!state.discrepancies.length) {
      tabContent.innerHTML = `<div class="empty-state"><h3>No Discrepancy Cases</h3><p>No discrepancy cases match this filter.</p></div>`;
      return;
    }

    tabContent.innerHTML = `
      <div style="display:grid;gap:14px;">
        ${state.discrepancies
          .map((dc) => {
            const snap = dc.countsSnapshot || {};
            return `
            <div class="card" style="padding:16px;border-color:${dc.confirmedMisconduct ? "#ef4444" : "var(--border-strong)"};">
              <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px;">
                <div>
                  <strong>${escapeHtml(dc.foundItemId?.itemName || "Found Item")}</strong>
                  ${dc.foundItemId?.receiptToken ? `<span class="badge badge-approved" style="margin-left:6px;">${escapeHtml(dc.foundItemId.receiptToken)}</span>` : ""}
                  <span style="font-size:0.8rem;color:var(--text-muted);margin-left:8px;">Opened ${formatDate(dc.createdAt)}</span>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  ${(dc.flags || []).map((f) => `<span class="badge badge-disputed">⚠️ ${escapeHtml(f)}</span>`).join("")}
                  ${dc.confirmedMisconduct ? '<span class="badge badge-banned">Confirmed Misconduct</span>' : ""}
                  ${dc.escalatedToCollegeAuthority ? '<span class="badge badge-escalated">Escalated</span>' : ""}
                  ${statusBadge(dc.status)}
                </div>
              </div>

              <div class="grid grid-2" style="gap:12px;font-size:0.84rem;background:var(--surface-muted);padding:12px;border-radius:var(--radius-sm);">
                <div>
                  <div><strong>Finder:</strong> ${escapeHtml(dc.finder?.name || "Unknown")} (${escapeHtml(dc.finderPRN)}) • Trust Score: <strong>${dc.finder?.trustScore ?? 100}/100</strong></div>
                  <div style="margin-top:4px;"><strong>Admin Notes:</strong> ${escapeHtml(dc.notes || "—")}</div>
                  <div style="margin-top:4px;"><strong>Finder Explanation:</strong> ${escapeHtml(dc.finderExplanation || "Awaiting response")}</div>
                  ${dc.resolutionNote ? `<div style="margin-top:4px;"><strong>Resolution:</strong> ${escapeHtml(dc.resolutionNote)}</div>` : ""}
                </div>
                <div>
                  <div><strong>Counts Snapshot:</strong></div>
                  <div>Lost Report: ${escapeHtml(fmtInr(snap.lostReportCash))} • Finder Declared: ${escapeHtml(fmtInr(snap.finderDeclaredCash))}</div>
                  <div>Admin Counted: ${escapeHtml(fmtInr(snap.adminCountedCash))} • Claimed: ${escapeHtml(fmtInr(snap.claimedCash))} • Handed Over: ${escapeHtml(fmtInr(snap.handedOverCash))}</div>
                  ${
                    (dc.evidenceFiles || []).length
                      ? `<div style="margin-top:4px;"><strong>Evidence (${dc.evidenceFiles.length}):</strong> ${dc.evidenceFiles.map((ev) => escapeHtml(ev.note || "File")).join("; ")}</div>`
                      : ""
                  }
                </div>
              </div>

              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;flex-wrap:wrap;">
                <a href="/incident-report.html?id=${dc._id}" class="btn btn-outline btn-sm">📄 Printable Incident Report</a>
                <button type="button" class="btn btn-primary btn-sm update-case-btn" data-id="${dc._id}">Update Case</button>
              </div>
            </div>
          `;
          })
          .join("")}
      </div>
    `;

    tabContent.querySelectorAll(".update-case-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const dc = state.discrepancies.find((x) => x._id === btn.dataset.id);
        if (dc) openUpdateDiscrepancyModal(dc);
      });
    });
  }

  function renderUsersTab() {
    const { escapeHtml } = window.UI;
    if (!state.users.length) {
      tabContent.innerHTML = `<div class="empty-state"><h3>No Users Found</h3></div>`;
      return;
    }

    tabContent.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>User</th>
              <th>PRN</th>
              <th>Role</th>
              <th>Rewards &amp; Trust</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${state.users
              .map(
                (u) => `
              <tr>
                <td>
                  <div style="font-weight:600;">${escapeHtml(u.name)}</div>
                  <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(u.email || "No email")} ${u.department ? `• ${escapeHtml(u.department)}` : ""}</div>
                </td>
                <td><strong>${escapeHtml(u.prn)}</strong></td>
                <td><span class="role-chip">${escapeHtml(u.role)}</span></td>
                <td style="font-size:0.82rem;">⭐ ${u.rewardPoints || 0} pts (${u.returnedCount || 0} ret) • 🛡️ Trust: <strong>${u.trustScore ?? 100}</strong></td>
                <td>
                  ${u.isBanned ? '<span class="badge badge-banned">Banned</span>' : '<span class="badge badge-found">Active</span>'}
                  ${u.mustChangePassword ? ' <span class="badge badge-pending">Default PW</span>' : ""}
                </td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="btn btn-sm ${u.isVerified ? "btn-accent" : "btn-outline"} user-verify-btn" data-id="${u._id}" data-verified="${u.isVerified}">
                      ${u.isVerified ? "✔ Verified" : "Verify"}
                    </button>
                    ${
                      String(u._id) !== String(user._id)
                        ? `<button type="button" class="btn btn-sm ${u.isBanned ? "btn-primary" : "btn-danger"} user-ban-btn" data-id="${u._id}" data-banned="${u.isBanned}">
                            ${u.isBanned ? "Unban" : "Ban"}
                          </button>`
                        : ""
                    }
                    ${
                      String(u.role).toLowerCase() !== "admin"
                        ? `<button type="button" class="btn btn-outline btn-sm user-resetpw-btn" data-id="${u._id}" data-prn="${escapeHtml(u.prn)}">Reset PW</button>`
                        : ""
                    }
                  </div>
                </td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    tabContent.querySelectorAll(".user-verify-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await window.API.patch(`/admin/users/${btn.dataset.id}`, {
            isVerified: btn.dataset.verified !== "true",
          });
          window.UI.showToast("User verification updated.", "success");
          await loadAll();
        } catch (err) {
          window.UI.showToast(err.message, "error");
        }
      });
    });

    tabContent.querySelectorAll(".user-ban-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const nextBanned = btn.dataset.banned !== "true";
        try {
          await window.API.patch(`/admin/users/${btn.dataset.id}`, { isBanned: nextBanned });
          window.UI.showToast(nextBanned ? "User banned." : "User unbanned.", "success");
          await loadAll();
        } catch (err) {
          window.UI.showToast(err.message, "error");
        }
      });
    });

    tabContent.querySelectorAll(".user-resetpw-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const ok = await window.UI.confirmModal({
          title: "Reset Student Password",
          message: `Reset password for ${btn.dataset.prn} to "1234" and force a password change on next login?`,
          confirmText: "Reset to 1234",
          confirmVariant: "btn-danger",
        });
        if (!ok) return;
        try {
          const res = await window.API.post(`/admin/users/${btn.dataset.id}/reset-password`, {});
          window.UI.showToast(res.message || "Password reset.", "success");
          await loadAll();
        } catch (err) {
          window.UI.showToast(err.message, "error");
        }
      });
    });
  }

  function attachDeleteHandlers() {
    tabContent.querySelectorAll(".delete-item-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const ok = await window.UI.confirmModal({
          title: "Delete Item",
          message: `Delete "${btn.dataset.name}" permanently?`,
          confirmText: "Delete",
          confirmVariant: "btn-danger",
        });
        if (!ok) return;
        try {
          await window.API.del(`/items/${btn.dataset.type}/${btn.dataset.id}`);
          window.UI.showToast("Item deleted.", "success");
          await loadAll();
        } catch (err) {
          window.UI.showToast(err.message, "error");
        }
      });
    });
  }

  function openReceiptModal({ foundId, itemName, declaredCash, opened, declaredContents }) {
    const { escapeHtml } = window.UI;
    const modal = window.UI.openModal({
      title: `Confirm Physical Receipt: ${itemName}`,
      bodyHtml: `
        <div class="card" style="margin-bottom:14px;padding:10px 12px;background:var(--surface-muted);font-size:0.84rem;">
          <div><strong>Finder Declaration:</strong> Opened = <strong>${escapeHtml(opened)}</strong> • Declared Cash = <strong>${escapeHtml(declaredCash !== "" ? `INR ${declaredCash}` : "Not declared")}</strong></div>
          ${declaredContents ? `<div><strong>Declared Cards/ID:</strong> ${escapeHtml(declaredContents)}</div>` : ""}
        </div>
        <div class="form-group">
          <label class="form-label" for="rcCountedCash">Admin-Counted Cash (INR) *</label>
          <input type="number" id="rcCountedCash" class="form-control" min="0" max="1000000" step="1" value="${escapeHtml(declaredCash || "0")}" required>
        </div>
        <div class="form-group">
          <label class="form-label" for="rcCondition">Item Condition *</label>
          <select id="rcCondition" class="form-control">
            <option value="sealed">Sealed</option>
            <option value="opened">Opened</option>
            <option value="damaged">Damaged</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="rcChecklist">Contents Checklist *</label>
          <textarea id="rcChecklist" class="form-control" rows="2" placeholder="List cash notes, cards, IDs, or contents verified at desk..."></textarea>
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:0.88rem;cursor:pointer;">
          <input type="checkbox" id="rcFinderConfirmed">
          <span>Finder present and confirmed the count</span>
        </label>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="rcCancelBtn">Cancel</button>
        <button type="button" class="btn btn-accent" id="rcSubmitBtn">Confirm Receipt &amp; Issue Token</button>
      `,
    });

    modal.querySelector("#rcCancelBtn").addEventListener("click", window.UI.closeModal);
    const submitBtn = modal.querySelector("#rcSubmitBtn");
    submitBtn.addEventListener("click", async () => {
      const countedCash = modal.querySelector("#rcCountedCash").value.trim();
      const condition = modal.querySelector("#rcCondition").value;
      const contentsChecklist = modal.querySelector("#rcChecklist").value.trim();
      const finderPresentConfirmed = modal.querySelector("#rcFinderConfirmed").checked;

      if (countedCash === "" || Number(countedCash) < 0) {
        window.UI.showToast("Enter valid counted cash (INR >= 0).", "warning");
        return;
      }
      if (contentsChecklist.length < 2) {
        window.UI.showToast("Enter contents checklist (min 2 chars).", "warning");
        return;
      }
      if (!finderPresentConfirmed) {
        window.UI.showToast("Confirm finder presence and count.", "warning");
        return;
      }

      window.UI.setButtonLoading(submitBtn, true, "Issuing receipt...");
      try {
        const res = await window.API.patch(`/admin/found/${foundId}/receive`, {
          countedCash: Number(countedCash),
          condition,
          contentsChecklist,
          finderPresentConfirmed,
        });
        window.UI.closeModal();
        const { receiptToken, item, matchSuggestions = [], hasMismatch } = res.data || {};
        window.UI.showToast(res.message || `Receipt confirmed: ${receiptToken}`, hasMismatch ? "warning" : "success");
        showMatchSuggestionsDialog(foundId, item?.itemName || itemName, matchSuggestions, receiptToken, hasMismatch);
        await loadAll();
      } catch (err) {
        window.UI.showToast(err.message, "error");
      } finally {
        window.UI.setButtonLoading(submitBtn, false);
      }
    });
  }

  async function openMatchSuggestionsModal(foundId, itemName) {
    try {
      const res = await window.API.get(`/admin/found/${foundId}/matches`);
      showMatchSuggestionsDialog(foundId, itemName, res.data?.matchSuggestions || [], "", false);
    } catch (err) {
      window.UI.showToast(err.message, "error");
    }
  }

  function showMatchSuggestionsDialog(foundId, itemName, suggestions, receiptToken, hasMismatch) {
    const { escapeHtml, formatDate } = window.UI;
    const modal = window.UI.openModal({
      title: `Receipt & Match Suggestions: ${itemName}`,
      size: "lg",
      bodyHtml: `
        ${
          receiptToken
            ? `<div class="card" style="margin-bottom:14px;background:var(--status-found-bg);color:var(--status-found-text);">
                <strong>🧾 Physical Receipt Token:</strong> <code>${escapeHtml(receiptToken)}</code> (Sent to finder)
              </div>`
            : ""
        }
        ${
          hasMismatch
            ? `<div class="card" style="margin-bottom:14px;background:var(--status-lost-bg);color:var(--status-lost-text);">
                <strong>⚠️ Receipt Mismatch Flagged:</strong> Admin-counted cash differs from finder's declared cash.
              </div>`
            : ""
        }
        <h4 style="margin-bottom:10px;">✨ Matching Lost Reports (Same category, similar location, ±7 days)</h4>
        ${
          suggestions.length
            ? `<div style="display:grid;gap:10px;">
                ${suggestions
                  .map(
                    (s) => `
                  <div style="padding:12px;border:1px solid var(--border);border-radius:var(--radius-sm);display:flex;justify-content:space-between;align-items:center;gap:12px;">
                    <div>
                      <strong>${escapeHtml(s.lostItem.itemName)}</strong> <span class="badge badge-found">${s.score}%</span>
                      <div style="font-size:0.8rem;color:var(--text-muted);">
                        Owner: ${escapeHtml(s.lostItem.reporter?.name || "Student")} (${escapeHtml(s.lostItem.reporter?.prn || "")}) • ${escapeHtml(s.lostItem.location)} • ${formatDate(s.lostItem.dateLost)}
                      </div>
                      <div style="font-size:0.8rem;color:var(--text-secondary);margin-top:4px;">${escapeHtml(s.lostItem.description)}</div>
                    </div>
                    <button type="button" class="btn btn-primary btn-sm notify-owner-btn" data-lost-id="${s.lostItem._id}">Notify Owner</button>
                  </div>
                `
                  )
                  .join("")}
              </div>`
            : `<p style="color:var(--text-muted);">No matching open lost reports within 7 days right now.</p>`
        }
      `,
      footerHtml: `<button type="button" class="btn btn-outline" id="closeMatchModalBtn">Close</button>`,
    });

    modal.querySelector("#closeMatchModalBtn").addEventListener("click", window.UI.closeModal);
    modal.querySelectorAll(".notify-owner-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        window.UI.setButtonLoading(btn, true, "Notifying...");
        try {
          await window.API.post(`/admin/found/${foundId}/notify-match`, {
            lostItemId: btn.dataset.lostId,
          });
          btn.textContent = "Notified ✔";
          btn.disabled = true;
          window.UI.showToast("Owner notified and lost report marked matched!", "success");
          await loadAll();
        } catch (err) {
          window.UI.setButtonLoading(btn, false);
          window.UI.showToast(err.message, "error");
        }
      });
    });
  }

  function openDiscrepancyModal({ foundItemId, claimId = "", lostItemId = "", itemName }) {
    const modal = window.UI.openModal({
      title: `Open Discrepancy Case: ${itemName}`,
      bodyHtml: `
        <p style="font-size:0.86rem;color:var(--text-secondary);margin-bottom:12px;">
          Opening a case sends a neutral clarification request to the finder (without revealing owner identity or amounts).
        </p>
        <div class="form-group">
          <label class="form-label" for="dcNotes">Investigation Notes *</label>
          <textarea id="dcNotes" class="form-control" rows="3" placeholder="Describe the mismatch or discrepancy observed..."></textarea>
        </div>
        <div class="form-group">
          <label class="form-label" for="dcEvidenceNote">Evidence / CCTV Note (Optional)</label>
          <input type="text" id="dcEvidenceNote" class="form-control" placeholder="e.g. Library Desk CCTV clip 14:20-14:25">
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="dcEvidenceFile">Evidence File (Optional, JPG/PNG/WEBP)</label>
          <input type="file" id="dcEvidenceFile" class="form-control" accept="image/jpeg,image/png,image/webp">
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="dcCancelBtn">Cancel</button>
        <button type="button" class="btn btn-danger" id="dcSubmitBtn">Open Discrepancy Case</button>
      `,
    });

    modal.querySelector("#dcCancelBtn").addEventListener("click", window.UI.closeModal);
    const submitBtn = modal.querySelector("#dcSubmitBtn");
    submitBtn.addEventListener("click", async () => {
      const notes = modal.querySelector("#dcNotes").value.trim();
      const evidenceNote = modal.querySelector("#dcEvidenceNote").value.trim();
      const fileInput = modal.querySelector("#dcEvidenceFile");
      const file = fileInput.files && fileInput.files[0] ? fileInput.files[0] : null;

      const fd = new FormData();
      fd.append("foundItemId", foundItemId);
      if (claimId) fd.append("claimId", claimId);
      if (lostItemId) fd.append("lostItemId", lostItemId);
      fd.append("notes", notes);
      if (evidenceNote) fd.append("evidenceNote", evidenceNote);
      if (file) fd.append("evidenceFile", file);

      window.UI.setButtonLoading(submitBtn, true, "Opening case...");
      try {
        await window.API.post("/admin/discrepancies", fd);
        window.UI.closeModal();
        window.UI.showToast("Discrepancy case opened and finder notified neutrally.", "success");
        await loadAll();
      } catch (err) {
        window.UI.showToast(err.message, "error");
      } finally {
        window.UI.setButtonLoading(submitBtn, false);
      }
    });
  }

  function openUpdateDiscrepancyModal(dc) {
    const { escapeHtml } = window.UI;
    const modal = window.UI.openModal({
      title: `Update Discrepancy Case`,
      bodyHtml: `
        <div class="form-group">
          <label class="form-label" for="udStatus">Case Status</label>
          <select id="udStatus" class="form-control">
            ${["open", "investigating", "resolved", "escalated"]
              .map((s) => `<option value="${s}" ${dc.status === s ? "selected" : ""}>${escapeHtml(window.UI.formatStatusLabel(s))}</option>`)
              .join("")}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="udNotes">Notes</label>
          <textarea id="udNotes" class="form-control" rows="2">${escapeHtml(dc.notes || "")}</textarea>
        </div>
        <div class="form-group">
          <label class="form-label" for="udResolution">Resolution Note</label>
          <input type="text" id="udResolution" class="form-control" value="${escapeHtml(dc.resolutionNote || "")}" placeholder="Summary of findings or resolution...">
        </div>
        <div class="form-group">
          <label class="form-label" for="udEvidenceNote">Add CCTV / Evidence Note (Optional)</label>
          <input type="text" id="udEvidenceNote" class="form-control" placeholder="e.g. Verified CCTV footage">
        </div>
        <div class="form-group">
          <label class="form-label" for="udEvidenceFile">Add Evidence File (Optional)</label>
          <input type="file" id="udEvidenceFile" class="form-control" accept="image/jpeg,image/png,image/webp">
        </div>
        <div style="display:grid;gap:8px;font-size:0.86rem;">
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input type="checkbox" id="udMisconduct" ${dc.confirmedMisconduct ? "checked" : ""}>
            <span>Mark Confirmed Misconduct (lowers finder Trust Score &amp; blocks rewards)</span>
          </label>
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input type="checkbox" id="udEscalated" ${dc.escalatedToCollegeAuthority ? "checked" : ""}>
            <span>Escalate to College Authority (unlocks official incident report)</span>
          </label>
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input type="checkbox" id="udRestoreReward">
            <span>Restore finder reward eligibility if resolved cleanly (no misconduct)</span>
          </label>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="udCancelBtn">Cancel</button>
        <button type="button" class="btn btn-primary" id="udSaveBtn">Save Case Update</button>
      `,
    });

    modal.querySelector("#udCancelBtn").addEventListener("click", window.UI.closeModal);
    const saveBtn = modal.querySelector("#udSaveBtn");
    saveBtn.addEventListener("click", async () => {
      const fd = new FormData();
      fd.append("status", modal.querySelector("#udStatus").value);
      fd.append("notes", modal.querySelector("#udNotes").value.trim());
      fd.append("resolutionNote", modal.querySelector("#udResolution").value.trim());
      const evNote = modal.querySelector("#udEvidenceNote").value.trim();
      if (evNote) fd.append("evidenceNote", evNote);
      const evFile = modal.querySelector("#udEvidenceFile").files[0];
      if (evFile) fd.append("evidenceFile", evFile);
      fd.append("confirmedMisconduct", String(modal.querySelector("#udMisconduct").checked));
      fd.append("escalatedToCollegeAuthority", String(modal.querySelector("#udEscalated").checked));
      fd.append("restoreRewardEligibility", String(modal.querySelector("#udRestoreReward").checked));

      window.UI.setButtonLoading(saveBtn, true, "Saving...");
      try {
        await window.API.patch(`/admin/discrepancies/${dc._id}`, fd);
        window.UI.closeModal();
        window.UI.showToast("Discrepancy case updated.", "success");
        await loadAll();
      } catch (err) {
        window.UI.showToast(err.message, "error");
      } finally {
        window.UI.setButtonLoading(saveBtn, false);
      }
    });
  }

  function openAskModal(claimId) {
    const modal = window.UI.openModal({
      title: "Ask Claimant Verification Question",
      bodyHtml: `
        <p style="color:var(--text-secondary);font-size:0.88rem;margin-bottom:12px;">
          The claimant will see this question on their dashboard and reply directly. Claim status changes to <strong>More Info Needed</strong>.
        </p>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="adminQuestionInput">Question *</label>
          <textarea id="adminQuestionInput" class="form-control" rows="3" placeholder="e.g. What is the lock-screen wallpaper or exact cash amount inside?"></textarea>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="askCancelBtn">Cancel</button>
        <button type="button" class="btn btn-primary" id="askSendBtn">Send Question</button>
      `,
    });

    modal.querySelector("#askCancelBtn").addEventListener("click", window.UI.closeModal);
    const sendBtn = modal.querySelector("#askSendBtn");
    sendBtn.addEventListener("click", async () => {
      const message = modal.querySelector("#adminQuestionInput").value.trim();
      if (message.length < 2) {
        window.UI.showToast("Enter a question (min 2 chars).", "warning");
        return;
      }
      window.UI.setButtonLoading(sendBtn, true, "Sending...");
      try {
        await window.API.post(`/admin/claims/${claimId}/ask`, { message });
        window.UI.closeModal();
        window.UI.showToast("Question sent to claimant!", "success");
        await loadAll();
      } catch (err) {
        window.UI.showToast(err.message, "error");
      } finally {
        window.UI.setButtonLoading(sendBtn, false);
      }
    });
  }

  function openReviewModal(claimId, action) {
    const isApprove = action === "approve";
    const modal = window.UI.openModal({
      title: isApprove ? "Approve Ownership Claim" : "Reject Ownership Claim",
      bodyHtml: `
        <p style="color:var(--text-secondary);font-size:0.9rem;margin-bottom:12px;">
          ${isApprove ? "Approving sets the item to Ready for Pickup until physical handover is confirmed." : "Please provide a clear rejection reason."}
        </p>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="reviewNoteInput">Admin Note ${isApprove ? "(Optional)" : "*"}</label>
          <textarea id="reviewNoteInput" class="form-control" rows="3" placeholder="${isApprove ? "e.g. Bring your College ID card to Admin Office" : "e.g. Details did not match private hidden details"}"></textarea>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="revCancelBtn">Cancel</button>
        <button type="button" class="btn ${isApprove ? "btn-accent" : "btn-danger"}" id="revConfirmBtn">${isApprove ? "Approve Claim" : "Reject Claim"}</button>
      `,
    });

    modal.querySelector("#revCancelBtn").addEventListener("click", window.UI.closeModal);
    const confirmBtn = modal.querySelector("#revConfirmBtn");
    confirmBtn.addEventListener("click", async () => {
      const adminNote = modal.querySelector("#reviewNoteInput").value.trim();
      if (!isApprove && !adminNote) {
        window.UI.showToast("Rejection note is required.", "warning");
        return;
      }
      window.UI.setButtonLoading(confirmBtn, true, "Saving...");
      try {
        await window.API.patch(`/admin/claims/${claimId}/review`, { action, adminNote });
        window.UI.closeModal();
        window.UI.showToast(isApprove ? "Claim approved!" : "Claim rejected.", "success");
        await loadAll();
      } catch (err) {
        window.UI.showToast(err.message, "error");
      } finally {
        window.UI.setButtonLoading(confirmBtn, false);
      }
    });
  }

  function openHandoverModal({ claimId, defaultName, defaultPrn, itemName, defaultCash }) {
    const { escapeHtml } = window.UI;
    const modal = window.UI.openModal({
      title: `Confirm Physical Handover: ${itemName}`,
      bodyHtml: `
        <div class="grid grid-2" style="gap:12px;">
          <div class="form-group">
            <label class="form-label" for="hoName">Collected By (Owner Name) *</label>
            <input type="text" id="hoName" class="form-control" value="${escapeHtml(defaultName)}" required>
          </div>
          <div class="form-group">
            <label class="form-label" for="hoPrn">Owner College ID PRN *</label>
            <input type="text" id="hoPrn" class="form-control" value="${escapeHtml(defaultPrn)}" required>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="hoCash">Cash Handed Over (INR) *</label>
          <input type="number" id="hoCash" class="form-control" min="0" max="1000000" step="1" value="${escapeHtml(defaultCash ?? "0")}" required>
        </div>
        <div class="form-group">
          <label class="form-label" for="hoNotes">Handover Notes (Optional)</label>
          <input type="text" id="hoNotes" class="form-control" placeholder="e.g. Verified physical college ID card">
        </div>
        <div style="display:grid;gap:8px;font-size:0.86rem;margin-bottom:10px;">
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input type="checkbox" id="hoIdChecked">
            <span>Owner's physical College ID card verified *</span>
          </label>
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
            <input type="checkbox" id="hoCounted">
            <span>Owner counted in front of the admin *</span>
          </label>
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;color:#dc2626;">
            <input type="checkbox" id="hoDisputed">
            <span>Owner disputes the amount / contents (marks item Disputed &amp; opens Discrepancy Case)</span>
          </label>
        </div>
        <div class="form-group" id="hoDisputeWrap" style="display:none;margin-bottom:0;">
          <label class="form-label" for="hoDisputeNote">Dispute Note *</label>
          <textarea id="hoDisputeNote" class="form-control" rows="2" placeholder="Record owner's dispute statement..."></textarea>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="hoCancelBtn">Cancel</button>
        <button type="button" class="btn btn-primary" id="hoConfirmBtn">Save Handover Record</button>
      `,
    });

    const disputedChk = modal.querySelector("#hoDisputed");
    const disputeWrap = modal.querySelector("#hoDisputeWrap");
    disputedChk.addEventListener("change", () => {
      disputeWrap.style.display = disputedChk.checked ? "block" : "none";
    });

    modal.querySelector("#hoCancelBtn").addEventListener("click", window.UI.closeModal);
    const confirmBtn = modal.querySelector("#hoConfirmBtn");
    confirmBtn.addEventListener("click", async () => {
      const collectedByName = modal.querySelector("#hoName").value.trim();
      const collectedByPrn = modal.querySelector("#hoPrn").value.trim();
      const cashHandedOver = modal.querySelector("#hoCash").value.trim();
      const notes = modal.querySelector("#hoNotes").value.trim();
      const verifiedIdChecked = modal.querySelector("#hoIdChecked").checked;
      const ownerCountedInFrontOfAdmin = modal.querySelector("#hoCounted").checked;
      const disputed = disputedChk.checked;
      const disputeNote = modal.querySelector("#hoDisputeNote").value.trim();

      if (!verifiedIdChecked || !ownerCountedInFrontOfAdmin) {
        window.UI.showToast("Confirm physical College ID check and owner count first.", "warning");
        return;
      }
      if (cashHandedOver === "" || Number(cashHandedOver) < 0) {
        window.UI.showToast("Enter valid cash handed over (INR >= 0).", "warning");
        return;
      }
      if (!collectedByName || !collectedByPrn) {
        window.UI.showToast("Collector name and PRN are required.", "warning");
        return;
      }
      if (disputed && disputeNote.length < 3) {
        window.UI.showToast("Enter a dispute note (min 3 chars).", "warning");
        return;
      }

      window.UI.setButtonLoading(confirmBtn, true, "Recording handover...");
      try {
        const res = await window.API.patch(`/admin/claims/${claimId}/handover`, {
          collectedByName,
          collectedByPrn,
          cashHandedOver: Number(cashHandedOver),
          verifiedIdChecked,
          ownerCountedInFrontOfAdmin,
          disputed,
          disputeNote,
          notes,
        });
        window.UI.closeModal();
        window.UI.showToast(res.message || "Handover saved!", res.data?.disputed ? "warning" : "success");
        await loadAll();
      } catch (err) {
        window.UI.showToast(err.message, "error");
      } finally {
        window.UI.setButtonLoading(confirmBtn, false);
      }
    });
  }

  function openEditItemModal(type, item) {
    const { escapeHtml } = window.UI;
    const isFound = type === "found";
    const statusOpts = isFound
      ? [
          "reported_awaiting_dropoff",
          "received_by_admin",
          "claim_pending",
          "claim_approved_awaiting_pickup",
          "returned",
          "disputed",
          "archived",
        ]
      : ["open", "matched", "resolved"];

    const modal = window.UI.openModal({
      title: `Edit ${isFound ? "Found" : "Lost"} Item`,
      bodyHtml: `
        <div class="form-group">
          <label class="form-label" for="admEditName">Item Name</label>
          <input type="text" id="admEditName" class="form-control" value="${escapeHtml(item.itemName)}">
        </div>
        <div class="form-group">
          <label class="form-label" for="admEditLoc">Location</label>
          <input type="text" id="admEditLoc" class="form-control" value="${escapeHtml(item.location)}">
        </div>
        <div class="form-group">
          <label class="form-label" for="admEditDesc">Description</label>
          <textarea id="admEditDesc" class="form-control" rows="3">${escapeHtml(item.description)}</textarea>
        </div>
        ${
          isFound
            ? `<div class="form-group">
                <label class="form-label" for="admEditHidden">Private Hidden Details</label>
                <input type="text" id="admEditHidden" class="form-control" value="${escapeHtml(item.hiddenDetails || "")}">
              </div>`
            : `<div class="grid grid-2" style="gap:10px;">
                <div class="form-group">
                  <label class="form-label" for="admEditApproxCash">Approx. Cash (INR)</label>
                  <input type="number" id="admEditApproxCash" class="form-control" min="0" max="1000000" value="${escapeHtml(item.approxCash ?? "")}">
                </div>
                <div class="form-group">
                  <label class="form-label" for="admEditCards">Cards/ID Inside</label>
                  <input type="text" id="admEditCards" class="form-control" value="${escapeHtml(item.cardsOrIdInside || "")}">
                </div>
              </div>`
        }
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="admEditStatus">Status</label>
          <select id="admEditStatus" class="form-control">
            ${statusOpts
              .map((s) => `<option value="${s}" ${item.status === s ? "selected" : ""}>${escapeHtml(window.UI.formatStatusLabel(s))}</option>`)
              .join("")}
          </select>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="admEditCancelBtn">Cancel</button>
        <button type="button" class="btn btn-primary" id="admEditSaveBtn">Save Changes</button>
      `,
    });

    modal.querySelector("#admEditCancelBtn").addEventListener("click", window.UI.closeModal);
    const saveBtn = modal.querySelector("#admEditSaveBtn");
    saveBtn.addEventListener("click", async () => {
      const payload = {
        itemName: modal.querySelector("#admEditName").value.trim(),
        location: modal.querySelector("#admEditLoc").value.trim(),
        description: modal.querySelector("#admEditDesc").value.trim(),
        status: modal.querySelector("#admEditStatus").value,
      };
      if (isFound) {
        payload.hiddenDetails = modal.querySelector("#admEditHidden").value.trim();
      } else {
        const cashVal = modal.querySelector("#admEditApproxCash").value.trim();
        if (cashVal !== "") payload.approxCash = Number(cashVal);
        payload.cardsOrIdInside = modal.querySelector("#admEditCards").value.trim();
      }
      window.UI.setButtonLoading(saveBtn, true, "Saving...");
      try {
        await window.API.put(`/items/${type}/${item._id}`, payload);
        window.UI.closeModal();
        window.UI.showToast("Item updated.", "success");
        await loadAll();
      } catch (err) {
        window.UI.showToast(err.message, "error");
      } finally {
        window.UI.setButtonLoading(saveBtn, false);
      }
    });
  }

  function openMergeModal(sourceId) {
    const { escapeHtml } = window.UI;
    const candidates = state.foundItems.filter((f) => f._id !== sourceId && f.status !== "archived");
    if (!candidates.length) {
      window.UI.showToast("No other active found items to merge into.", "warning");
      return;
    }

    const modal = window.UI.openModal({
      title: "Merge Duplicate Found Report",
      bodyHtml: `
        <p style="color:var(--text-secondary);font-size:0.88rem;margin-bottom:12px;">
          Select the primary found item to keep. Claims from the duplicate will be moved and the duplicate archived.
        </p>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="mergeTargetSelect">Merge Into Primary Item</label>
          <select id="mergeTargetSelect" class="form-control">
            ${candidates
              .map(
                (c) => `<option value="${c._id}">${escapeHtml(c.itemName)} (${escapeHtml(c.location)} • ${escapeHtml(c.receiptToken || c.status)})</option>`
              )
              .join("")}
          </select>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="mergeCancelBtn">Cancel</button>
        <button type="button" class="btn btn-primary" id="mergeConfirmBtn">Merge Duplicate</button>
      `,
    });

    modal.querySelector("#mergeCancelBtn").addEventListener("click", window.UI.closeModal);
    const confirmBtn = modal.querySelector("#mergeConfirmBtn");
    confirmBtn.addEventListener("click", async () => {
      window.UI.setButtonLoading(confirmBtn, true, "Merging...");
      try {
        await window.API.post("/admin/found/merge", {
          sourceId,
          targetId: modal.querySelector("#mergeTargetSelect").value,
        });
        window.UI.closeModal();
        window.UI.showToast("Duplicate item merged.", "success");
        await loadAll();
      } catch (err) {
        window.UI.showToast(err.message, "error");
      } finally {
        window.UI.setButtonLoading(confirmBtn, false);
      }
    });
  }

  document.querySelectorAll("#adminMainTabs .tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.tab = btn.dataset.tab;
      state.filter = "all";
      document.querySelectorAll("#adminMainTabs .tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      syncFilterOptions();
      loadAll();
    });
  });

  statusFilterEl.addEventListener("change", () => {
    state.filter = statusFilterEl.value;
    loadAll();
  });

  let searchTimer;
  searchInputEl.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.q = searchInputEl.value.trim();
      loadAll();
    }, 300);
  });

  document.getElementById("refreshAdminBtn").addEventListener("click", loadAll);
  document.getElementById("runMaintenanceBtn").addEventListener("click", async () => {
    try {
      const res = await window.API.post("/admin/run-maintenance", {});
      const s = res.data?.summary || {};
      window.UI.showToast(
        `Sweep done: ${s.markedOverdue || 0} overdue, ${s.archivedCount || 0} archived.`,
        "success"
      );
      await loadAll();
    } catch (err) {
      window.UI.showToast(err.message, "error");
    }
  });

  syncFilterOptions();
  await loadAll();
})();
