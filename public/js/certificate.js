(async function () {
  const user = await window.Auth.requireAuth();
  if (!user) return;
  window.Nav.renderNavbar(user);

  const root = document.getElementById("certificateRoot");
  const printBtn = document.getElementById("printCertBtn");
  const { escapeHtml, formatDate } = window.UI;

  const returns = Number(user.returnedCount || 0);
  const points = Number(user.rewardPoints || 0);

  if (returns < 5) {
    root.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">🏅</div>
        <h3>Certificate Locked (${returns} / 5 Returns)</h3>
        <p>Help return 5 found items to their rightful owners to unlock your downloadable Good Samaritan Appreciation Certificate.</p>
        <a href="/found.html" class="btn btn-accent">Report a Found Item</a>
      </div>
    `;
    return;
  }

  printBtn.style.display = "inline-flex";
  printBtn.addEventListener("click", () => window.print());

  root.innerHTML = `
    <div class="card" style="padding:44px 36px;border:3px double var(--primary);text-align:center;">
      <div style="font-size:2.4rem;margin-bottom:8px;">🏅</div>
      <div style="text-transform:uppercase;letter-spacing:0.14em;font-size:0.82rem;color:var(--accent);font-weight:700;">
        CampusFind College Lost & Found Portal
      </div>
      <h2 style="font-size:2rem;margin:12px 0 8px;">Certificate of Appreciation</h2>
      <p style="color:var(--text-secondary);margin-bottom:22px;">Proudly presented to</p>
      <div style="font-size:1.85rem;font-weight:800;color:var(--primary);margin-bottom:6px;">
        ${escapeHtml(user.name)}
      </div>
      <div style="color:var(--text-muted);font-size:0.95rem;margin-bottom:24px;">
        PRN: <strong>${escapeHtml(user.prn)}</strong>${user.department ? ` • ${escapeHtml(user.department)}` : ""}
      </div>
      <p style="max-width:560px;margin:0 auto 28px;color:var(--text-secondary);line-height:1.7;">
        In recognition of outstanding integrity and campus citizenship for successfully returning
        <strong>${returns}</strong> found item(s) to their rightful owners and earning
        <strong>${points} Good Samaritan points</strong>.
      </p>
      <div style="display:flex;justify-content:space-between;align-items:center;padding-top:24px;border-top:1px solid var(--border);font-size:0.85rem;color:var(--text-muted);">
        <span>Issued on ${escapeHtml(formatDate(new Date()))}</span>
        <span>Verified by CampusFind Administration</span>
      </div>
    </div>
  `;
})();
