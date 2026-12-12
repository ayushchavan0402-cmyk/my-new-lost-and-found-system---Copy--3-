(async function () {
  const finderInfo = document.getElementById("finderInfo");

  let user;
  try {
    user = await window.Auth.requireAuth();
  } catch (err) {
    finderInfo.textContent = "Unable to load profile.";
    window.UI.showToast(err.message || "Authentication check failed", "error");
    return;
  }
  if (!user) return;

  window.Nav.renderNavbar(user);
  const profileParts = [user.name, user.prn, user.department].filter(Boolean).join(" • ");
  finderInfo.textContent = user.phone ? `${profileParts} (${user.phone})` : profileParts;

  const dateInput = document.getElementById("dateFound");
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

  const openedSelect = document.getElementById("openedByFinder");
  const cashReqMark = document.getElementById("declaredCashReqMark");
  if (openedSelect && cashReqMark) {
    const syncCashReq = () => {
      cashReqMark.textContent = openedSelect.value === "yes" ? "*" : "(Optional)";
    };
    openedSelect.addEventListener("change", syncCashReq);
    syncCashReq();
  }

  const form = document.getElementById("foundForm");
  const submitBtn = document.getElementById("submitBtn");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    [
      "itemName",
      "category",
      "location",
      "dateFound",
      "currentLocation",
      "description",
      "hiddenDetails",
      "openedByFinder",
      "declaredCash",
      "declaredContents",
      "declarationAccepted",
      "image",
    ].forEach((k) => setError(k, ""));

    const itemName = document.getElementById("itemName").value.trim();
    const category = document.getElementById("category").value;
    const location = document.getElementById("location").value;
    const dateFound = dateInput.value;
    const currentLocation = document.getElementById("currentLocation").value;
    const description = document.getElementById("description").value.trim();
    const hiddenDetails = document.getElementById("hiddenDetails").value.trim();
    const openedByFinder = document.getElementById("openedByFinder").value;
    const declaredCashRaw = document.getElementById("declaredCash").value.trim();
    const declaredContents = document.getElementById("declaredContents").value.trim();
    const declarationAccepted = document.getElementById("declarationAccepted").checked;
    const selectedFile = dropzoneController.getFile();

    let valid = true;
    if (itemName.length < 2) { setError("itemName", "Enter the item name (min 2 chars)."); valid = false; }
    if (!category) { setError("category", "Please choose a category."); valid = false; }
    if (!location) { setError("location", "Please select where it was found."); valid = false; }
    if (!dateFound) { setError("dateFound", "Please select the date found."); valid = false; }
    if (!currentLocation) { setError("currentLocation", "Select where the item is currently held."); valid = false; }
    if (description.length < 3) { setError("description", "Provide at least 3 characters of description."); valid = false; }
    if (hiddenDetails.length < 3) { setError("hiddenDetails", "Provide at least 3 characters of private hidden details."); valid = false; }
    if (openedByFinder === "yes" && declaredCashRaw === "") {
      setError("declaredCash", "Cash found (INR) is required if you opened the wallet/bag.");
      valid = false;
    } else if (declaredCashRaw !== "" && (Number.isNaN(Number(declaredCashRaw)) || Number(declaredCashRaw) < 0 || Number(declaredCashRaw) > 1000000)) {
      setError("declaredCash", "Enter a valid non-negative amount (max 1,000,000).");
      valid = false;
    }
    if (!declarationAccepted) {
      setError("declarationAccepted", "You must confirm the honesty declaration.");
      valid = false;
    }
    if (!valid) return;

    const fd = new FormData();
    fd.append("itemName", itemName);
    fd.append("category", category);
    fd.append("location", location);
    fd.append("dateFound", dateFound);
    fd.append("currentLocation", currentLocation);
    fd.append("description", description);
    fd.append("hiddenDetails", hiddenDetails);
    fd.append("openedByFinder", openedByFinder);
    if (declaredCashRaw !== "") fd.append("declaredCash", declaredCashRaw);
    if (declaredContents) fd.append("declaredContents", declaredContents);
    fd.append("declarationAccepted", String(declarationAccepted));
    if (selectedFile) fd.append("image", selectedFile);

    window.UI.setButtonLoading(submitBtn, true, "Submitting report...");
    try {
      await window.API.post("/items/found", fd);
      window.UI.showToast("Found item report submitted! Redirecting to dashboard...", "success");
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
