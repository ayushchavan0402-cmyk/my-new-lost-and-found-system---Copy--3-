(function (window) {
  function escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function initTheme() {
    const saved = localStorage.getItem("lf_theme");
    const prefersDark =
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = saved || (prefersDark ? "dark" : "light");
    document.documentElement.setAttribute("data-theme", theme);
    updateThemeButtons(theme);
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("lf_theme", next);
    updateThemeButtons(next);
  }

  function updateThemeButtons(theme) {
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      btn.textContent = theme === "dark" ? "☀️" : "🌙";
      btn.setAttribute(
        "aria-label",
        theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
      );
      btn.title = theme === "dark" ? "Light mode" : "Dark mode";
    });
  }

  function ensureToastContainer() {
    let container = document.getElementById("toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "toast-container";
      container.className = "toast-container";
      container.setAttribute("aria-live", "polite");
      document.body.appendChild(container);
    }
    return container;
  }

  function showToast(message, type = "info", duration = 3800) {
    const container = ensureToastContainer();
    const icons = {
      success: "✅",
      error: "❌",
      warning: "⚠️",
      info: "ℹ️",
    };

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `
      <span>${icons[type] || "ℹ️"}</span>
      <span style="flex:1;">${escapeHtml(message)}</span>
      <button type="button" aria-label="Close notification" style="background:none;border:none;color:var(--text-muted);cursor:pointer;font-size:1rem;">✕</button>
    `;

    const closeBtn = toast.querySelector("button");
    const remove = () => {
      toast.style.opacity = "0";
      toast.style.transform = "translateX(20px)";
      toast.style.transition = "all 0.2s ease";
      setTimeout(() => toast.remove(), 200);
    };

    closeBtn.addEventListener("click", remove);
    container.appendChild(toast);

    if (duration > 0) {
      setTimeout(remove, duration);
    }
  }

  function ensureModalRoot() {
    let backdrop = document.getElementById("global-modal-backdrop");
    if (!backdrop) {
      backdrop = document.createElement("div");
      backdrop.id = "global-modal-backdrop";
      backdrop.className = "modal-backdrop";
      backdrop.innerHTML = `<div class="modal" role="dialog" aria-modal="true"></div>`;
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) closeModal();
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && backdrop.classList.contains("open")) {
          closeModal();
        }
      });
      document.body.appendChild(backdrop);
    }
    return backdrop;
  }

  function openModal({ title, bodyHtml, footerHtml = "", size = "md" }) {
    const backdrop = ensureModalRoot();
    const modal = backdrop.querySelector(".modal");
    modal.className = size === "lg" ? "modal modal-lg" : "modal";
    modal.innerHTML = `
      <div class="modal-header">
        <h3>${escapeHtml(title)}</h3>
        <button type="button" class="icon-btn" id="modal-close-btn" aria-label="Close modal">✕</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ""}
    `;
    modal.querySelector("#modal-close-btn").addEventListener("click", closeModal);
    backdrop.classList.add("open");
    return modal;
  }

  function closeModal() {
    const backdrop = document.getElementById("global-modal-backdrop");
    if (backdrop) backdrop.classList.remove("open");
  }

  function confirmModal({
    title = "Confirm Action",
    message = "Are you sure?",
    confirmText = "Confirm",
    confirmVariant = "btn-danger",
  }) {
    return new Promise((resolve) => {
      const modal = openModal({
        title,
        bodyHtml: `<p style="color:var(--text-secondary);">${escapeHtml(message)}</p>`,
        footerHtml: `
          <button type="button" class="btn btn-outline" id="confirm-cancel-btn">Cancel</button>
          <button type="button" class="btn ${confirmVariant}" id="confirm-ok-btn">${escapeHtml(confirmText)}</button>
        `,
      });

      const cleanup = (result) => {
        closeModal();
        resolve(result);
      };

      modal.querySelector("#confirm-cancel-btn").addEventListener("click", () => cleanup(false));
      modal.querySelector("#confirm-ok-btn").addEventListener("click", () => cleanup(true));
    });
  }

  function setButtonLoading(btn, isLoading, loadingText = "Please wait...") {
    if (!btn) return;
    if (isLoading) {
      btn.dataset.originalHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${escapeHtml(loadingText)}</span>`;
    } else {
      btn.disabled = false;
      if (btn.dataset.originalHtml) {
        btn.innerHTML = btn.dataset.originalHtml;
      }
    }
  }

  const STATUS_LABELS = {
    open: "Open",
    matched: "Matched",
    resolved: "Resolved",
    reported_awaiting_dropoff: "Awaiting Drop-Off",
    received_by_admin: "Received by Admin",
    claim_pending: "Claim Pending",
    claim_approved_awaiting_pickup: "Ready for Pickup",
    returned: "Returned",
    disputed: "Disputed",
    archived: "Archived",
    investigating: "Investigating",
    escalated: "Escalated",
    pending: "Pending",
    more_info_needed: "More Info Needed",
    approved: "Approved",
    rejected: "Rejected",
    collected: "Collected",
  };

  function formatStatusLabel(status) {
    const key = String(status || "").toLowerCase();
    return STATUS_LABELS[key] || String(status || "");
  }

  function statusBadge(status) {
    const s = String(status || "").toLowerCase();
    return `<span class="badge badge-${escapeHtml(s)}">${escapeHtml(formatStatusLabel(status))}</span>`;
  }

  function formatDate(dateVal) {
    if (!dateVal) return "—";
    const d = new Date(dateVal);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }

  function timeAgo(dateVal) {
    const d = new Date(dateVal);
    const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diffSec < 60) return "Just now";
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 7) return `${days}d ago`;
    return formatDate(dateVal);
  }

  function animateCounter(el, target) {
    if (!el) return;
    const end = Number(target) || 0;
    const duration = 650;
    const start = performance.now();
    function tick(now) {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = Math.round(eased * end);
      if (progress < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function itemImageUrl(imgPath) {
    if (imgPath && imgPath.trim()) return imgPath;
    return "/images/placeholder-item.svg";
  }

  /**
   * Initialize drag-and-drop + click image upload with 5 MB & JPG/PNG/WEBP validation,
   * preview rendering, and remove-image support.
   */
  function initImageDropzone({
    fileInput,
    dropzone,
    dropzoneText,
    previewBox,
    previewImg,
    removeImgBtn,
    onError,
    onChange,
  }) {
    const MAX_BYTES = 5 * 1024 * 1024;
    const ALLOWED_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    const ALLOWED_EXT_RE = /\.(jpe?g|png|webp)$/i;
    let selectedFile = null;
    let previewObjectUrl = null;

    function reportError(msg) {
      if (typeof onError === "function") onError(msg);
    }

    function clearPreviewUrl() {
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
        previewObjectUrl = null;
      }
    }

    function setFile(file) {
      reportError("");
      if (!file) {
        selectedFile = null;
        clearPreviewUrl();
        previewImg.removeAttribute("src");
        previewBox.style.display = "none";
        dropzoneText.style.display = "block";
        if (typeof onChange === "function") onChange(null);
        return;
      }

      const typeValid = file.type ? ALLOWED_TYPES.includes(file.type.toLowerCase()) : ALLOWED_EXT_RE.test(file.name || "");
      if (!typeValid || !ALLOWED_EXT_RE.test(file.name || "")) {
        reportError("Only JPG, PNG, or WEBP images are allowed.");
        fileInput.value = "";
        return;
      }

      if (file.size > MAX_BYTES) {
        reportError("Image must be 5 MB or smaller.");
        fileInput.value = "";
        return;
      }

      selectedFile = file;
      clearPreviewUrl();
      previewObjectUrl = URL.createObjectURL(file);
      previewImg.src = previewObjectUrl;
      previewBox.style.display = "block";
      dropzoneText.style.display = "none";
      if (typeof onChange === "function") onChange(file);
    }

    dropzone.addEventListener("click", (e) => {
      if (e.target === removeImgBtn || removeImgBtn.contains(e.target)) return;
      fileInput.click();
    });

    dropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        fileInput.click();
      }
    });

    dropzone.addEventListener("dragenter", (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.add("dragover");
    });

    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      dropzone.classList.add("dragover");
    });

    dropzone.addEventListener("dragleave", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!dropzone.contains(e.relatedTarget)) {
        dropzone.classList.remove("dragover");
      }
    });

    dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove("dragover");
      const droppedFile = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (droppedFile) {
        setFile(droppedFile);
      }
    });

    fileInput.addEventListener("change", () => {
      setFile(fileInput.files && fileInput.files[0] ? fileInput.files[0] : null);
    });

    removeImgBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      fileInput.value = "";
      setFile(null);
    });

    return {
      getFile: () => selectedFile,
      clear: () => {
        fileInput.value = "";
        setFile(null);
      },
    };
  }

  initTheme();

  window.UI = {
    escapeHtml,
    initTheme,
    toggleTheme,
    showToast,
    openModal,
    closeModal,
    confirmModal,
    setButtonLoading,
    formatStatusLabel,
    statusBadge,
    formatDate,
    timeAgo,
    animateCounter,
    itemImageUrl,
    initImageDropzone,
  };
})(window);
