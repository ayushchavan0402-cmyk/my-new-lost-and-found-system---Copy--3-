(async function () {
  const root = document.getElementById("dashboardRoot");
  const welcomeHeading = document.getElementById("welcomeHeading");
  const welcomeRoleChip = document.getElementById("welcomeRoleChip");
  const welcomeSubtext = document.getElementById("welcomeSubtext");

  function renderErrorState(message, retryHandler) {
    root.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">⚠️</div>
        <h3>Could not load dashboard</h3>
        <p>${window.UI.escapeHtml(message || "Something went wrong while fetching your data.")}</p>
        <button type="button" class="btn btn-primary" id="retryDashboardBtn">Retry</button>
      </div>
    `;
    const retryBtn = document.getElementById("retryDashboardBtn");
    if (retryBtn) retryBtn.addEventListener("click", retryHandler);
  }

  let user;
  try {
    user = await window.Auth.requireAuth();
  } catch (err) {
    welcomeSubtext.textContent = "Unable to verify your session.";
    renderErrorState(err.message, () => window.location.reload());
    return;
  }
  if (!user) return;

  if (String(user.role || "").toLowerCase() === "admin") {
    window.location.href = "/admin.html";
    return;
  }

  window.Nav.renderNavbar(user);

  welcomeHeading.textContent = `Welcome back, ${user.name}`;
  welcomeRoleChip.textContent = user.role;
  welcomeSubtext.textContent = [
    user.prn,
    user.department,
    "Track your reports, matches, claims, and Good Samaritan rewards",
  ]
    .filter(Boolean)
    .join(" • ");

  async function loadDashboard() {
    try {
      const settled = await Promise.allSettled([
        window.API.get("/admin/dashboard"),
        window.API.get("/items/matches"),
        window.API.get("/claims/my"),
      ]);

      const dashRes = settled[0];
      const matchesRes = settled[1];
      const claimsRes = settled[2];

      const failures = settled
        .filter((r) => r.status === "rejected")
        .map((r) => r.reason?.message || "Request failed");

      if (dashRes.status === "rejected" && failures.length === settled.length) {
        const msg = dashRes.reason?.message || "Failed to load dashboard data.";
        window.UI.showToast(msg, "error");
        renderErrorState(msg, loadDashboard);
        return;
      }

      const dashData = dashRes.status === "fulfilled" ? dashRes.value.data || {} : {};
      const matches = matchesRes.status === "fulfilled" ? (matchesRes.value.data?.matches || []) : [];
      const myClaims = claimsRes.status === "fulfilled" ? (claimsRes.value.data?.claims || []) : [];

      renderStudentDashboard(dashData, matches, myClaims);

      if (failures.length > 0) {
        const warningBanner = document.createElement("div");
        warningBanner.className = "card";
        warningBanner.style.cssText =
          "margin-bottom:20px;border-left:4px solid #d97706;background:var(--status-pending-bg);color:var(--status-pending-text);display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;";
        warningBanner.innerHTML = `
          <span>Some dashboard sections could not load (${window.UI.escapeHtml(failures[0])}).</span>
          <button type="button" class="btn btn-outline btn-sm" id="retryPartialDashboardBtn">Retry</button>
        `;
        root.prepend(warningBanner);
        const partialRetryBtn = document.getElementById("retryPartialDashboardBtn");
        if (partialRetryBtn) partialRetryBtn.addEventListener("click", loadDashboard);
      }
    } catch (err) {
      window.UI.showToast(err.message || "Failed to load dashboard", "error");
      renderErrorState(err.message, loadDashboard);
    }
  }

  function renderStudentDashboard(dashData, matches, myClaims) {
    const s = dashData.studentStats || {};
    const fs = dashData.finderStats || {};
    const leaderboard = dashData.leaderboard || [];
    const activity = dashData.recentActivity || [];
    const { escapeHtml, formatDate, timeAgo, statusBadge } = window.UI;

    const badgesHtml = (fs.badges || []).length
      ? fs.badges.map((b) => `<span class="badge badge-found">🏅 ${escapeHtml(b)}</span>`).join(" ")
      : `<span style="font-size:0.82rem;color:var(--text-muted);">Return an item to earn your Good Samaritan badge!</span>`;

    root.innerHTML = `
      <div class="grid grid-4" style="margin-bottom:24px;">
        <div class="stat-card">
          <div><div class="stat-label">My Lost Reports</div><div class="stat-value" data-count="${s.myLostCount || 0}">0</div></div>
          <div class="stat-icon" style="background:var(--status-lost-bg);color:var(--status-lost-text);">📦</div>
        </div>
        <div class="stat-card">
          <div><div class="stat-label">My Found Reports</div><div class="stat-value" data-count="${s.myFoundCount || 0}">0</div></div>
          <div class="stat-icon" style="background:var(--status-found-bg);color:var(--status-found-text);">🎁</div>
        </div>
        <div class="stat-card">
          <div><div class="stat-label">My Claims</div><div class="stat-value" data-count="${s.myClaimsCount || 0}">0</div></div>
          <div class="stat-icon" style="background:var(--status-pending-bg);color:var(--status-pending-text);">🙋</div>
        </div>
        <div class="stat-card">
          <div><div class="stat-label">Reward Points</div><div class="stat-value" data-count="${fs.rewardPoints || 0}">0</div></div>
          <div class="stat-icon" style="background:var(--status-collected-bg);color:var(--status-collected-text);">🏅</div>
        </div>
      </div>

      <div class="grid grid-4" style="margin-bottom:24px;">
        <a href="/lost.html" class="card card-hover" style="text-align:center;">
          <div style="font-size:1.8rem;margin-bottom:8px;">📦</div>
          <h3 style="font-size:1rem;">Report Lost Item</h3>
          <p style="font-size:0.83rem;color:var(--text-muted);margin-top:4px;">Log missing belongings</p>
        </a>
        <a href="/found.html" class="card card-hover" style="text-align:center;">
          <div style="font-size:1.8rem;margin-bottom:8px;">🎁</div>
          <h3 style="font-size:1rem;">Report Found Item</h3>
          <p style="font-size:0.83rem;color:var(--text-muted);margin-top:4px;">Earn +10 pts on return</p>
        </a>
        <a href="/search.html" class="card card-hover" style="text-align:center;">
          <div style="font-size:1.8rem;margin-bottom:8px;">🔍</div>
          <h3 style="font-size:1rem;">Browse &amp; Claim</h3>
          <p style="font-size:0.83rem;color:var(--text-muted);margin-top:4px;">Search found inventory</p>
        </a>
        <a href="/my-reports.html" class="card card-hover" style="text-align:center;">
          <div style="font-size:1.8rem;margin-bottom:8px;">📋</div>
          <h3 style="font-size:1rem;">My Reports</h3>
          <p style="font-size:0.83rem;color:var(--text-muted);margin-top:4px;">Tokens, resolve &amp; manage</p>
        </a>
      </div>

      <div class="grid grid-2" style="align-items:start;">
        <!-- Claim Tracker + Admin Q&A -->
        <section class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h2 style="font-size:1.2rem;">🙋 My Claim Tracker &amp; Admin Q&amp;A</h2>
            <a href="/my-reports.html" class="btn btn-ghost btn-sm">View All →</a>
          </div>
          ${
            myClaims.length
              ? `<div style="display:grid;gap:14px;">
                  ${myClaims
                    .slice(0, 5)
                    .map((c) => {
                      const rej = c.status === "rejected";
                      const app = c.status === "approved";
                      const col = c.status === "collected";
                      const needsInfo = c.status === "more_info_needed";
                      const msgs = c.messages || [];
                      return `
                        <div style="padding:14px;border:1px solid ${needsInfo ? "#f59e0b" : "var(--border)"};border-radius:var(--radius-md);">
                          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                            <strong>${escapeHtml(c.foundItem?.itemName || "Found Item")}</strong>
                            ${statusBadge(c.status)}
                          </div>
                          <div style="font-size:0.8rem;color:var(--text-muted);margin-top:4px;">
                            Pickup: ${escapeHtml(c.foundItem?.currentLocation || "Admin Office")} • Submitted ${formatDate(c.createdAt)}
                          </div>
                          <div class="timeline">
                            <div class="timeline-step done">1. Submitted<br><small>${formatDate(c.createdAt)}</small></div>
                            <div class="timeline-step ${rej ? "rejected" : app || col ? "done" : "active"}">2. ${rej ? "Rejected" : app || col ? "Approved" : needsInfo ? "Reply Needed" : "In Review"}</div>
                            <div class="timeline-step ${col ? "done" : app ? "active" : ""}">3. ${col ? "Collected" : app ? "Ready!" : "Handover"}</div>
                          </div>
                          ${c.adminNote ? `<div style="font-size:0.82rem;margin-top:8px;color:var(--text-secondary);"><strong>Admin Note:</strong> ${escapeHtml(c.adminNote)}</div>` : ""}
                          ${
                            msgs.length
                              ? `<div class="qa-thread">
                                  ${msgs
                                    .map(
                                      (m) => `
                                    <div class="qa-msg ${m.senderRole === "admin" ? "qa-msg-admin" : "qa-msg-student"}">
                                      <strong>${m.senderRole === "admin" ? "Admin Question" : "Your Reply"}:</strong> ${escapeHtml(m.message)}
                                    </div>
                                  `
                                    )
                                    .join("")}
                                </div>`
                              : ""
                          }
                          ${
                            !rej && !col && (needsInfo || msgs.length > 0)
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
                </div>`
              : `<div class="empty-state" style="padding:28px 16px;">
                  <div class="empty-state-icon">🙋</div>
                  <h3>No Active Claims</h3>
                  <p>If you spot your item in Browse, click "This is mine" to verify ownership.</p>
                </div>`
          }
        </section>

        <div style="display:grid;gap:20px;">
          <!-- Finder Rewards & Leaderboard -->
          <section class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px;">
              <h2 style="font-size:1.2rem;">🏅 Good Samaritan Rewards</h2>
              ${
                fs.certificateUnlocked
                  ? `<a href="/certificate.html" class="btn btn-accent btn-sm">🖨️ Certificate</a>`
                  : `<span style="font-size:0.78rem;color:var(--text-muted);">${fs.returnedCount || 0}/5 returns for certificate</span>`
              }
            </div>
            <div style="margin-bottom:12px;display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              ${badgesHtml}
            </div>
            <div style="font-size:0.84rem;font-weight:600;margin-bottom:8px;">Top Campus Finders</div>
            ${
              leaderboard.length
                ? `<div style="display:grid;gap:6px;">
                    ${leaderboard
                      .map(
                        (l, idx) => `
                      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;background:var(--surface-muted);border-radius:var(--radius-sm);font-size:0.84rem;">
                        <span><strong>#${idx + 1}</strong> ${escapeHtml(l.name)}${l.department ? ` (${escapeHtml(l.department)})` : ""}</span>
                        <span><strong>${l.rewardPoints || 0} pts</strong> • ${l.returnedCount || 0} returned</span>
                      </div>
                    `
                      )
                      .join("")}
                  </div>`
                : `<p style="color:var(--text-muted);font-size:0.86rem;">No verified returns yet. Be the first Good Samaritan!</p>`
            }
          </section>

          <!-- Smart Matches -->
          <section class="card">
            <h2 style="font-size:1.2rem;margin-bottom:14px;">✨ Possible Matches For You</h2>
            ${
              matches.length
                ? `<div style="display:grid;gap:10px;">
                    ${matches
                      .slice(0, 4)
                      .map(
                        (m) => `
                      <div style="padding:12px;border:1px solid var(--border);border-radius:var(--radius-sm);display:flex;justify-content:space-between;align-items:center;gap:10px;">
                        <div>
                          <div style="font-weight:600;font-size:0.92rem;">${escapeHtml(m.foundItem.itemName)} <span class="badge badge-found">${m.score}%</span></div>
                          <div style="font-size:0.78rem;color:var(--text-muted);">Matches lost: ${escapeHtml(m.lostItem.itemName)}</div>
                          <div style="font-size:0.76rem;color:var(--accent);">${escapeHtml(m.reasons.join(" • "))}</div>
                        </div>
                        <a href="/search.html?openType=found&openId=${escapeHtml(m.foundItem._id)}" class="btn btn-primary btn-sm">Inspect</a>
                      </div>
                    `
                      )
                      .join("")}
                  </div>`
                : `<p style="color:var(--text-muted);font-size:0.9rem;">No automatic matches detected for your open lost reports yet.</p>`
            }
          </section>

          <!-- Recent Activity -->
          <section class="card">
            <h2 style="font-size:1.2rem;margin-bottom:14px;">🕒 Recent Activity</h2>
            ${
              activity.length
                ? `<div style="display:grid;gap:10px;">
                    ${activity
                      .map(
                        (a) => `
                      <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:8px;border-bottom:1px solid var(--border);">
                        <div>
                          <div style="font-weight:600;font-size:0.88rem;">${escapeHtml(a.title)}</div>
                          <div style="font-size:0.76rem;color:var(--text-muted);">${escapeHtml(a.kind)} • ${timeAgo(a.date)}</div>
                        </div>
                        ${statusBadge(a.status)}
                      </div>
                    `
                      )
                      .join("")}
                  </div>`
                : `<p style="color:var(--text-muted);font-size:0.9rem;">No recent activity yet.</p>`
            }
          </section>
        </div>
      </div>
    `;

    root.querySelectorAll("[data-count]").forEach((el) =>
      window.UI.animateCounter(el, el.dataset.count)
    );

    root.querySelectorAll(".claim-reply-form").forEach((form) => {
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
          await loadDashboard();
        } catch (err) {
          window.UI.setButtonLoading(submitBtn, false);
          window.UI.showToast(err.message || "Failed to send reply", "error");
        }
      });
    });
  }

  await loadDashboard();
})();
