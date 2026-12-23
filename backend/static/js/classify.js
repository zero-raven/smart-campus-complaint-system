/* New complaint: optional photos and a live routing suggestion. */
const form = document.getElementById("complaint-form");
const fields = document.getElementById("complaint-fields");
const suggestionBox = document.getElementById("suggestion-box");
const messageBox = document.getElementById("complaint-msg");
const submit = document.getElementById("submit-btn");
const photoMsg = document.getElementById("photo-msg");
const picker = photoPicker(
  document.getElementById("dropzone"), document.getElementById("photo-input"),
  document.getElementById("preview-grid"), photoMsg,
);
const routingHelp = suggestionBox.innerHTML;
const references = apiFetch("/reference/all").catch(() => null);
let suggestionTimer;
let suggestionRequest = 0;

function updateCounts() {
  for (const [field, count] of [[form.subject, "subject-count"], [form.description, "desc-count"]]) {
    document.getElementById(count).textContent =
      `${field.value.length.toLocaleString()} / ${field.maxLength.toLocaleString()} characters`;
  }
}

async function previewRouting(request) {
  suggestionBox.textContent = "Checking suggested routing…";
  try {
    const [data, ref] = await Promise.all([
      apiFetch("/ml/classify", {
        method: "POST",
        body: JSON.stringify({subject: form.subject.value.trim(), description: form.description.value.trim()}),
      }),
      references,
    ]);
    if (request !== suggestionRequest) return;
    const category = ref?.categories.find(row => row.category_id === data.predicted_category_id)?.category_name;
    const priority = ref?.priorities.find(row => row.priority_id === data.suggested_priority_id)?.priority_name;
    const department = ref?.departments.find(row => row.dept_id === data.suggested_dept_id)?.dept_name;
    suggestionBox.innerHTML = `<dl class="workspace-data mb-2">
      <dt>Category</dt><dd>${esc(category || "Unavailable")}</dd>
      <dt>Priority</dt><dd>${esc(priority || "Unavailable")}</dd>
      <dt>Department</dt><dd>${esc(department || "Unavailable")}</dd>
    </dl><p class="text-secondary small mb-0">Routing is confirmed when you submit.</p>`;
  } catch (err) {
    if (request === suggestionRequest) suggestionBox.textContent = "Routing preview is unavailable. You can still submit your complaint.";
  }
}

form.addEventListener("input", event => {
  if (![form.subject, form.description].includes(event.target)) return;
  event.target.setCustomValidity("");
  updateCounts();
  const request = ++suggestionRequest;
  clearTimeout(suggestionTimer);
  suggestionBox.innerHTML = routingHelp;
  if (form.description.value.trim().length >= 10) {
    suggestionTimer = setTimeout(() => previewRouting(request), 450);
  }
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (fields.disabled) return;
  for (const field of [form.subject, form.description]) {
    field.setCustomValidity(field.value.trim().length < field.minLength ? "Enter more detail." : "");
  }
  if (!form.checkValidity()) {
    form.classList.add("was-validated");
    form.querySelector(".form-control:invalid, .form-select:invalid")?.focus();
    return;
  }

  const payload = formToObject(form);
  payload.subject = payload.subject.trim();
  payload.description = payload.description.trim();
  const photos = picker.files;
  fields.disabled = true;
  submit.textContent = "Submitting complaint…";
  messageBox.textContent = "Submitting complaint…";
  let created;
  try {
    created = await apiFetch("/complaints", {method: "POST", body: JSON.stringify(payload)});
  } catch (err) {
    fields.disabled = false;
    submit.textContent = "Submit complaint";
    messageBox.innerHTML = `<p class="alert alert-danger">${esc(err.message)}</p>`;
    messageBox.focus();
    return;
  }

  const {complaint, suggestion} = created;
  const ticket = `<a href="/complaints/${complaint.complaint_id}">${esc(complaint.ticket_no)}</a>`;
  ++suggestionRequest;
  clearTimeout(suggestionTimer);
  const failed = await uploadComplaintPhotos(complaint.complaint_id, photos, (current, total) => {
    submit.textContent = "Uploading photos…";
    messageBox.innerHTML = `Complaint ${ticket} created. Uploading photo ${current} of ${total}…`;
  });
  const routing = [suggestion?.category_name, suggestion?.priority_name, suggestion?.dept_name].filter(Boolean);
  messageBox.innerHTML = `<div class="alert ${failed.length ? "alert-warning" : "alert-success"}">
    <strong>Complaint ${ticket} created.</strong>
    ${routing.length ? `<p class="mb-0">${routing.map(esc).join(" · ")}</p>` : ""}
    ${photos.length > failed.length ? `<p class="mb-0">${photos.length - failed.length} photo(s) uploaded.</p>` : ""}
    ${failed.length ? `<p class="mb-1 mt-2">These photos could not be uploaded. Open the complaint to try again.</p>
      <ul class="mb-0">${failed.map(result => `<li>${esc(result.file.name)}: ${esc(result.message)}</li>`).join("")}</ul>` : ""}
  </div>`;
  form.reset();
  form.classList.remove("was-validated");
  picker.setFiles([]);
  photoMsg.textContent = "";
  suggestionBox.innerHTML = routingHelp;
  updateCounts();
  submit.textContent = "Submit complaint";
  fields.disabled = false;
  messageBox.focus();
});
