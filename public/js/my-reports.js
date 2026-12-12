(async function () {
  const tabContent = document.getElementById("tabContent");

  let user;
  try {
    user = await window.Auth.requireAuth();
  } catch (err) {
    tabContent.innerHTML = `
      <div class="empty-state">
        <h3>Session check failed</h3>
        <p>${window.UI.escapeHtml(err.message || "Please try again.")}</p>
        <button type="button" class="btn btn-primary" id="retrySessionBtn">Retry</button>
      </div>
    `;
    const btn = document.getElementById("retrySessionBtn");
    if (btn) btn.addEventListener("click", () => window.location.reload());
    return;
  }
  if (!user) return;
  window.Nav.renderNavbar(user);

  let activeTab = "lost";
  let myReports = { lostItems: [], foundItems: [] };
  let myClaims = [];
  let myClarifications = [];

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTab = btn.dataset.tab;
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderActiveTab();
    });
  });

  async function loadAllData() {
    try {
      const [reportsRes, claimsRes, clarRes] = await Promise.allSettled([
        window.API.get("/items/my"),
        window.API.get("/claims/my"),
        window.API.get("/items/clarifications/my"),
      ]);

      if (reportsRes.status === "rejected" && claimsRes.status === "rejected") {
        const msg = reportsRes.reason?.message || "Failed to load reports";
        window.UI.showToast(msg, "error");
        tabContent.innerHTML = `
          <div class="empty-state">
            <div class="empty-state-icon">⚠️</div>
            <h3>Unable to Load Reports</h3>
            <p>${window.UI.escapeHtml(msg)}</p>
            <button type="button" class="btn btn-primary" id="retryReportsBtn">Retry</button>
          </div>
        `;
        const retryBtn = document.getElementById("retryReportsBtn");
        if (retryBtn) retryBtn.addEventListener("click", loadAllData);
        return;
      }

      myReports =
        reportsRes.status === "fulfilled"
          ? reportsRes.value.data || { lostItems: [], foundItems: [] }
          : { lostItems: [], foundItems: [] };
      myClaims =
        claimsRes.status === "fulfilled" ? claimsRes.value.data?.claims || [] : [];
      myClarifications =
        clarRes.status === "fulfilled" ? clarRes.value.data?.clarifications || [] : [];

      renderClarificationsBanner();
      renderActiveTab();
    } catch (err) {
      window.UI.showToast(err.message || "Failed to load reports", "error");
      tabContent.innerHTML = `
        <div class="empty-state">
          <h3>Unable to Load Reports</h3>
          <p>${window.UI.escapeHtml(err.message || "Please try again.")}</p>
          <button type="button" class="btn btn-primary" id="retryReportsBtn">Retry</button>
        </div>
      `;
      const retryBtn = document.getElementById("retryReportsBtn");
      if (retryBtn) retryBtn.addEventListener("click", loadAllData);
    }
  }

  function renderClarificationsBanner() {
    let box = document.getElementById("clarificationsBox");
    if (!box) {
      box = document.createElement("div");
      box.id = "clarificationsBox";
      tabContent.parentNode.insertBefore(box, tabContent);
    }
    const openOnes = myClarifications.filter((c) => c.status !== "resolved" || c.finderExplanation);
    if (!openOnes.length) {
      box.innerHTML = "";
      return;
    }

    const { escapeHtml, statusBadge } = window.UI;
    box.innerHTML = `
      <div class="card" style="margin-bottom:20px;border-left:4px solid #f59e0b;">
        <h3 style="font-size:1.05rem;margin-bottom:8px;">⚠️ Admin Clarification Requests</h3>
        <div style="display:grid;gap:10px;">
          ${openOnes
            .map(
              (c) => `
            <div style="padding:12px;background:var(--surface-muted);border-radius:var(--radius-sm);">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <strong>${escapeHtml(c.foundItemName)}${c.receiptToken ? ` (${escapeHtml(c.receiptToken)})` : ""}</strong>
                ${statusBadge(c.status)}
              </div>
              <p style="font-size:0.86rem;color:var(--text-secondary);margin-top:4px;">${escapeHtml(c.prompt)}</p>
              ${
                c.finderExplanation
                  ? `<div style="margin-top:8px;font-size:0.84rem;"><strong>Your Explanation:</strong> ${escapeHtml(c.finderExplanation)}</div>`
                  : ""
              }
              ${
                c.status !== "resolved"
                  ? `<form class="finder-clarify-form" data-case-id="${c._id}" style="margin-top:8px;display:flex;gap:8px;">
                      <input type="text" class="form-control finder-clarify-input" placeholder="Enter your explanation for the admin..." style="padding:7px 10px;font-size:0.85rem;" required>
                      <button type="submit" class="btn btn-primary btn-sm">${c.finderExplanation ? "Update Explanation" : "Submit Explanation"}</button>
                    </form>`
                  : ""
              }
            </div>
          `
            )
            .join("")}
        </div>
      </div>
    `;

    box.querySelectorAll(".finder-clarify-form").forEach((form) => {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const input = form.querySelector(".finder-clarify-input");
        const btn = form.querySelector("button[type='submit']");
        const explanation = input.value.trim();
        if (explanation.length < 3) {
          window.UI.showToast("Please enter at least 3 characters.", "warning");
          return;
        }
        window.UI.setButtonLoading(btn, true, "Sending...");
        try {
          await window.API.post(`/items/clarifications/${form.dataset.caseId}/explain`, {
            explanation,
          });
          window.UI.showToast("Explanation sent to Admin.", "success");
          await loadAllData();
        } catch (err) {
          window.UI.setButtonLoading(btn, false);
          window.UI.showToast(err.message || "Failed to send explanation", "error");
        }
      });
    });
  }

  function renderActiveTab() {
    if (activeTab === "lost") renderLostTab();
    else if (activeTab === "found") renderFoundTab();
    else renderClaimsTab();
  }

  function renderLostTab() {
    const items = myReports.lostItems || [];
    if (!items.length) {
      tabContent.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">📦</div>
          <h3>No Lost Reports Yet</h3>
          <p>You haven't reported any lost belongings.</p>
          <a href="/lost.html" class="btn btn-primary">Report Lost Item</a>
        </div>
      `;
      return;
    }

    tabContent.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Category</th>
              <th>Last Seen</th>
              <th>Date Lost</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${items
              .map(
                (i) => `
              <tr>
                <td>
                  <div style="display:flex;align-items:center;gap:10px;">
                    <img src="${window.UI.escapeHtml(window.UI.itemImageUrl(i.image))}" alt="${window.UI.escapeHtml(i.itemName)}" style="width:44px;height:44px;border-radius:8px;object-fit:cover;">
                    <div>
                      <div style="font-weight:600;">${window.UI.escapeHtml(i.itemName)}</div>
                      <div style="font-size:0.78rem;color:var(--text-muted);max-width:240px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${window.UI.escapeHtml(i.description)}</div>
                    </div>
                  </div>
                </td>
                <td>${window.UI.escapeHtml(i.category)}</td>
                <td>${window.UI.escapeHtml(i.location)}</td>
                <td>${window.UI.formatDate(i.dateLost)}</td>
                <td>${window.UI.statusBadge(i.status)}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${
                      i.status !== "resolved"
                        ? `<button type="button" class="btn btn-accent btn-sm resolve-btn" data-id="${i._id}">Mark Resolved</button>`
                        : ""
                    }
                    <button type="button" class="btn btn-outline btn-sm edit-btn" data-type="lost" data-id="${i._id}">Edit</button>
                    <button type="button" class="btn btn-danger btn-sm delete-btn" data-type="lost" data-id="${i._id}" data-name="${window.UI.escapeHtml(i.itemName)}">Delete</button>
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
    attachReportActions();
  }

  function renderFoundTab() {
    const items = myReports.foundItems || [];
    if (!items.length) {
      tabContent.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">🎁</div>
          <h3>No Found Reports Yet</h3>
          <p>Found something on campus? Log it here and drop it off within 24 hours.</p>
          <a href="/found.html" class="btn btn-accent">Report Found Item</a>
        </div>
      `;
      return;
    }

    tabContent.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Receipt Token / Drop-Off</th>
              <th>Date Found</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${items
              .map(
                (i) => `
              <tr>
                <td>
                  <div style="display:flex;align-items:center;gap:10px;">
                    <img src="${window.UI.escapeHtml(window.UI.itemImageUrl(i.image))}" alt="${window.UI.escapeHtml(i.itemName)}" style="width:44px;height:44px;border-radius:8px;object-fit:cover;">
                    <div>
                      <div style="font-weight:600;">${window.UI.escapeHtml(i.itemName)}</div>
                      <div style="font-size:0.78rem;color:var(--text-muted);">${window.UI.escapeHtml(i.category)} • ${window.UI.escapeHtml(i.location)}</div>
                    </div>
                  </div>
                </td>
                <td style="font-size:0.82rem;">
                  ${
                    i.receiptToken
                      ? `<span class="badge badge-approved">${window.UI.escapeHtml(i.receiptToken)}</span>`
                      : `Due: ${window.UI.formatDate(i.dropoffDeadline)}${i.isOverdue ? ' <span class="badge badge-overdue">Overdue</span>' : ""}`
                  }
                </td>
                <td>${window.UI.formatDate(i.dateFound)}</td>
                <td>${window.UI.statusBadge(i.status)}</td>
                <td>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${
                      i.status === "reported_awaiting_dropoff"
                        ? `<button type="button" class="btn btn-outline btn-sm edit-btn" data-type="found" data-id="${i._id}">Edit</button>
                           <button type="button" class="btn btn-danger btn-sm delete-btn" data-type="found" data-id="${i._id}" data-name="${window.UI.escapeHtml(i.itemName)}">Delete</button>`
                        : `<span style="font-size:0.78rem;color:var(--text-muted);">With Admin</span>`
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
    attachReportActions();
  }

  function renderClaimsTab() {
    if (!myClaims.length) {
      tabContent.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">🙋</div>
          <h3>No Claims Submitted</h3>
          <p>Browse found items and click "This is mine" if you recognize your belonging.</p>
          <a href="/search.html?type=found" class="btn btn-primary">Browse Found Items</a>
        </div>
      `;
      return;
    }

    tabContent.innerHTML = `
      <div class="grid grid-2">
        ${myClaims
          .map((c) => {
            const isRejected = c.status === "rejected";
            const isApproved = c.status === "approved";
            const isCollected = c.status === "collected";
            const needsInfo = c.status === "more_info_needed";
            const msgs = c.messages || [];
            return `
              <div class="card">
                <div style="display:flex;justify-content:space-between;align-items:start;gap:12px;">
                  <div>
                    <h3 style="font-size:1.1rem;">${window.UI.escapeHtml(c.foundItem?.itemName || "Removed Item")}</h3>
                    <div style="font-size:0.82rem;color:var(--text-muted);">
                      📍 ${window.UI.escapeHtml(c.foundItem?.currentLocation || "Admin Office")} • Submitted ${window.UI.timeAgo(c.createdAt)}
                    </div>
                  </div>
                  ${window.UI.statusBadge(c.status)}
                </div>

                <div class="timeline">
                  <div class="timeline-step done">
                    <strong>1. Submitted</strong><br>
                    <span>${window.UI.formatDate(c.createdAt)}</span>
                  </div>
                  <div class="timeline-step ${isRejected ? "rejected" : isApproved || isCollected ? "done" : "active"}">
                    <strong>2. ${isRejected ? "Rejected" : isApproved || isCollected ? "Approved" : needsInfo ? "Reply Needed" : "Pending Review"}</strong><br>
                    <span>${c.reviewedAt ? window.UI.formatDate(c.reviewedAt) : "Awaiting Admin"}</span>
                  </div>
                  <div class="timeline-step ${isCollected ? "done" : isApproved ? "active" : ""}">
                    <strong>3. Collected</strong><br>
                    <span>${c.collectedAt ? window.UI.formatDate(c.collectedAt) : isApproved ? "Ready for pickup" : "—"}</span>
                  </div>
                </div>

                ${
                  c.adminNote
                    ? `<div style="margin-top:12px;padding:10px 12px;border-radius:var(--radius-sm);background:var(--surface-muted);font-size:0.85rem;">
                        <strong>Admin Note:</strong> ${window.UI.escapeHtml(c.adminNote)}
                      </div>`
                    : ""
                }
                ${
                  msgs.length
                    ? `<div class="qa-thread">
                        ${msgs
                          .map(
                            (m) => `
                          <div class="qa-msg ${m.senderRole === "admin" ? "qa-msg-admin" : "qa-msg-student"}">
                            <strong>${m.senderRole === "admin" ? "Admin Question" : "Your Reply"}:</strong> ${window.UI.escapeHtml(m.message)}
                          </div>
                        `
                          )
                          .join("")}
                      </div>`
                    : ""
                }
                ${
                  !isRejected && !isCollected && (needsInfo || msgs.length > 0)
                    ? `<form class="claim-reply-form" data-claim-id="${c._id}" style="margin-top:10px;display:flex;gap:8px;">
                        <input type="text" class="form-control claim-reply-input" placeholder="Reply to Admin's question..." style="padding:7px 10px;font-size:0.85rem;" required>
                        <button type="submit" class="btn btn-primary btn-sm">Reply</button>
                      </form>`
                    : ""
                }
              </div>
            `;
          })
          .join("")}
      </div>
    `;

    tabContent.querySelectorAll(".claim-reply-form").forEach((form) => {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const input = form.querySelector(".claim-reply-input");
        const submitBtn = form.querySelector("button[type='submit']");
        const message = input.value.trim();
        if (message.length < 2) {
          window.UI.showToast("Please enter a reply (min 2 chars).", "warning");
          return;
        }
        window.UI.setButtonLoading(submitBtn, true, "Sending...");
        try {
          await window.API.post(`/claims/${form.dataset.claimId}/reply`, { message });
          window.UI.showToast("Reply sent to Admin!", "success");
          await loadAllData();
        } catch (err) {
          window.UI.setButtonLoading(submitBtn, false);
          window.UI.showToast(err.message || "Failed to send reply", "error");
        }
      });
    });
  }

  function attachReportActions() {
    tabContent.querySelectorAll(".resolve-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const ok = await window.UI.confirmModal({
          title: "Mark Lost Item Resolved",
          message: "Have you recovered this item? Marking it resolved closes active matching.",
          confirmText: "Mark Resolved",
          confirmVariant: "btn-accent",
        });
        if (!ok) return;
        try {
          await window.API.put(`/items/lost/${btn.dataset.id}`, { status: "resolved" });
          window.UI.showToast("Lost report marked as resolved!", "success");
          await loadAllData();
        } catch (err) {
          window.UI.showToast(err.message, "error");
        }
      });
    });

    tabContent.querySelectorAll(".delete-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const ok = await window.UI.confirmModal({
          title: "Delete Report",
          message: `Permanently delete "${btn.dataset.name}"? This cannot be undone.`,
          confirmText: "Delete",
          confirmVariant: "btn-danger",
        });
        if (!ok) return;
        try {
          await window.API.del(`/items/${btn.dataset.type}/${btn.dataset.id}`);
          window.UI.showToast("Report deleted.", "success");
          await loadAllData();
        } catch (err) {
          window.UI.showToast(err.message, "error");
        }
      });
    });

    tabContent.querySelectorAll(".edit-btn").forEach((btn) => {
      btn.addEventListener("click", () => openEditModal(btn.dataset.type, btn.dataset.id));
    });
  }

  function openEditModal(type, id) {
    const list = type === "lost" ? myReports.lostItems : myReports.foundItems;
    const item = list.find((i) => i._id === id);
    if (!item) return;

    const { escapeHtml } = window.UI;
    const modal = window.UI.openModal({
      title: `Edit ${type === "lost" ? "Lost" : "Found"} Report`,
      bodyHtml: `
        <form id="editItemForm">
          <div class="form-group">
            <label class="form-label" for="editName">Item Name</label>
            <input type="text" id="editName" class="form-control" value="${escapeHtml(item.itemName)}" required>
          </div>
          <div class="form-group">
            <label class="form-label" for="editLocation">${type === "lost" ? "Last Seen Location" : "Found Location"}</label>
            <input type="text" id="editLocation" class="form-control" value="${escapeHtml(item.location)}" required>
          </div>
          ${
            type === "found"
              ? `<div class="form-group">
                  <label class="form-label" for="editCurrentLocation">Current Holding Location</label>
                  <select id="editCurrentLocation" class="form-control">
                    ${["Admin Office", "Security Office", "Department Office", "Library Desk", "With Finder"]
                      .map((loc) => `<option ${item.currentLocation === loc ? "selected" : ""}>${loc}</option>`)
                      .join("")}
                  </select>
                </div>`
              : ""
          }
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" for="editDescription">Description</label>
            <textarea id="editDescription" class="form-control" rows="3" required>${escapeHtml(item.description)}</textarea>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="editCancelBtn">Cancel</button>
        <button type="button" class="btn btn-primary" id="editSaveBtn">Save Changes</button>
      `,
    });

    modal.querySelector("#editCancelBtn").addEventListener("click", window.UI.closeModal);
    const saveBtn = modal.querySelector("#editSaveBtn");
    saveBtn.addEventListener("click", async () => {
      const payload = {
        itemName: modal.querySelector("#editName").value.trim(),
        location: modal.querySelector("#editLocation").value.trim(),
        description: modal.querySelector("#editDescription").value.trim(),
      };
      if (type === "found") {
        payload.currentLocation = modal.querySelector("#editCurrentLocation").value;
      }
      if (payload.description.length < 3) {
        window.UI.showToast("Provide at least 3 characters of description.", "warning");
        return;
      }
      window.UI.setButtonLoading(saveBtn, true, "Saving...");
      try {
        await window.API.put(`/items/${type}/${id}`, payload);
        window.UI.closeModal();
        window.UI.showToast("Report updated!", "success");
        await loadAllData();
      } catch (err) {
        window.UI.showToast(err.message, "error");
      } finally {
        window.UI.setButtonLoading(saveBtn, false);
      }
    });
  }

  await loadAllData();
})();
