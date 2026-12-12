(async function () {
  const reporterInfo = document.getElementById("reporterInfo");

  let user;
  try {
    user = await window.Auth.requireAuth();
  } catch (err) {
    reporterInfo.textContent = "Unable to load profile.";
    window.UI.showToast(err.message || "Authentication check failed", "error");
    return;
  }
  if (!user) return;

  window.Nav.renderNavbar(user);
  const profileParts = [user.name, user.prn, user.department].filter(Boolean).join(" • ");
  reporterInfo.textContent = user.phone ? `${profileParts} (${user.phone})` : profileParts;

  const dateInput = document.getElementById("dateLost");
  const today = new Date();
  const localToday = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  dateInput.max = localToday;
  dateInput.value = localToday;

  function setError(id, msg) {
    const el = document.getElementById(id + "Error");
    const input = document.getElementById(id);
    if (el) el.textContent = msg;
    if (input && input.classList) input.classList.toggle("is-invalid", Boolean(msg));
  }

  const dropzoneController = window.UI.initImageDropzone({
    fileInput: document.getElementById("image"),
    dropzone: document.getElementById("dropzone"),
    dropzoneText: document.getElementById("dropzoneText"),
    previewBox: document.getElementById("previewBox"),
    previewImg: document.getElementById("previewImg"),
    removeImgBtn: document.getElementById("removeImgBtn"),
    onError: (msg) => setError("image", msg),
  });

  const form = document.getElementById("lostForm");
  const submitBtn = document.getElementById("submitBtn");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    ["itemName", "category", "location", "dateLost", "description", "approxCash", "cardsOrIdInside", "image"].forEach((k) =>
      setError(k, "")
    );

    const itemName = document.getElementById("itemName").value.trim();
    const category = document.getElementById("category").value;
    const location = document.getElementById("location").value;
    const dateLost = dateInput.value;
    const description = document.getElementById("description").value.trim();
    const approxCashRaw = document.getElementById("approxCash").value.trim();
    const cardsOrIdInside = document.getElementById("cardsOrIdInside").value.trim();
    const selectedFile = dropzoneController.getFile();

    let valid = true;
    if (itemName.length < 2) { setError("itemName", "Enter the item name (min 2 chars)."); valid = false; }
    if (!category) { setError("category", "Please choose a category."); valid = false; }
    if (!location) { setError("location", "Please select the last seen location."); valid = false; }
    if (!dateLost) { setError("dateLost", "Please select the date lost."); valid = false; }
    if (description.length < 3) { setError("description", "Provide at least 3 characters of description."); valid = false; }
    if (approxCashRaw !== "" && (Number.isNaN(Number(approxCashRaw)) || Number(approxCashRaw) < 0 || Number(approxCashRaw) > 1000000)) {
      setError("approxCash", "Enter a valid non-negative amount (max 1,000,000).");
      valid = false;
    }
    if (!valid) return;

    const fd = new FormData();
    fd.append("itemName", itemName);
    fd.append("category", category);
    fd.append("location", location);
    fd.append("dateLost", dateLost);
    fd.append("description", description);
    if (approxCashRaw !== "") fd.append("approxCash", approxCashRaw);
    if (cardsOrIdInside) fd.append("cardsOrIdInside", cardsOrIdInside);
    if (selectedFile) fd.append("image", selectedFile);

    window.UI.setButtonLoading(submitBtn, true, "Submitting report...");
    try {
      await window.API.post("/items/lost", fd);
      window.UI.showToast("Lost item report submitted! Redirecting to dashboard...", "success");
      setTimeout(() => {
        window.location.href = "/dashboard.html";
      }, 600);
    } catch (err) {
      window.UI.setButtonLoading(submitBtn, false);
      if (err.errors && err.errors.length) {
        err.errors.forEach((fe) => setError(fe.field, fe.message));
      }
      window.UI.showToast(err.message || "Failed to submit report", "error");
    }
  });
})();
