(async function () {
  const user = await window.Auth.requireAuth(["admin"]);
  if (!user) return;
  window.Nav.renderNavbar(user);

  const root = document.getElementById("auditRoot");
  const searchInput = document.getElementById("auditSearch");
  const actionSelect = document.getElementById("auditActionFilter");
  const refreshBtn = document.getElementById("refreshAuditBtn");

  async function loadLogs() {
    const params = new URLSearchParams({
      action: actionSelect.value,
      q: searchInput.value.trim(),
      limit: "100",
    });

    try {
      const res = await window.API.get(`/admin/audit-logs?${params.toString()}`);
      const logs = res.data?.logs || [];
      const { escapeHtml } = window.UI;

      if (!logs.length) {
        root.innerHTML = `
          <div class="empty-state">
            <div class="empty-state-icon">📜</div>
            <h3>No Audit Entries</h3>
            <p>No log entries match your current filter.</p>
          </div>
        `;
        return;
      }

      root.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Target</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              ${logs
                .map(
                  (l) => `
                <tr>
                  <td style="white-space:nowrap;font-size:0.82rem;color:var(--text-muted);">${escapeHtml(new Date(l.createdAt).toLocaleString("en-IN"))}</td>
                  <td style="font-weight:600;font-size:0.86rem;">${escapeHtml(l.actorLabel)}</td>
                  <td><span class="badge badge-approved">${escapeHtml(l.action)}</span></td>
                  <td style="font-size:0.82rem;">${escapeHtml(l.targetType)}${l.targetId ? ` #${escapeHtml(String(l.targetId).slice(-6))}` : ""}</td>
                  <td style="font-size:0.85rem;">
                    <div>${escapeHtml(l.details)}</div>
                    ${
                      l.oldValues || l.newValues
                        ? `<div style="font-size:0.75rem;color:var(--text-muted);margin-top:4px;">
                            ${l.oldValues ? `<span>Old: <code>${escapeHtml(JSON.stringify(l.oldValues))}</code></span> ` : ""}
                            ${l.newValues ? `<span>New: <code>${escapeHtml(JSON.stringify(l.newValues))}</code></span>` : ""}
                          </div>`
                        : ""
                    }
                  </td>
                </tr>
              `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      `;
    } catch (err) {
      window.UI.showToast(err.message || "Failed to load audit logs", "error");
      root.innerHTML = `
        <div class="empty-state">
          <h3>Could not load audit logs</h3>
          <p>${window.UI.escapeHtml(err.message)}</p>
          <button type="button" class="btn btn-primary" id="retryAuditBtn">Retry</button>
        </div>
      `;
      const btn = document.getElementById("retryAuditBtn");
      if (btn) btn.addEventListener("click", loadLogs);
    }
  }

  let timer;
  searchInput.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(loadLogs, 300);
  });
  actionSelect.addEventListener("change", loadLogs);
  refreshBtn.addEventListener("click", loadLogs);

  await loadLogs();
})();
