/* Triage rule inventory, creation, and dry run. */
const rulesBody = document.getElementById("rules-body");
const ruleForm = document.getElementById("rule-form");
const fields = document.getElementById("rule-fields");
const ruleMsg = document.getElementById("rule-msg");
const inventoryFeedback = document.getElementById("inventory-feedback");
const ruleCount = document.getElementById("rule-count");
const createButton = document.getElementById("create-rule-btn");
const categoryField = ruleForm.elements.category_id;
const departmentField = ruleForm.elements.dept_id;
const keywordField = ruleForm.elements.keyword;
const typeField = ruleForm.elements.rule_type;
const previewBtn = document.getElementById("preview-btn");
const previewText = document.getElementById("preview-text");
const previewResult = document.getElementById("preview-result");
let reference;
let previewSequence = 0;
let inventorySequence = 0;

const ruleNames = Object.fromEntries([...typeField.options].map(option => [option.value, option.textContent]));
function referenceLabel(group, id, fallback) {
  const item = reference?.[group].find(row => row.id === id);
  return item?.name || item?.code || fallback || "—";
}

function updateFields() {
  const keyword = typeField.value === "KEYWORD";
  categoryField.required = keyword || typeField.value === "CATEGORY_DEFAULT";
  departmentField.required = typeField.value === "DEPARTMENT_DEFAULT";
  keywordField.required = keyword;
  keywordField.disabled = !keyword;
  document.getElementById("keyword-field").hidden = !keyword;
}

async function loadReference() {
  ruleMsg.textContent = "Loading rule options…";
  try {
    reference = await apiFetch("/admin/reference-data");
    const groups = {categories: categoryField, departments: departmentField, priorities: ruleForm.elements.priority_id};
    for (const [key, select] of Object.entries(groups)) {
      select.replaceChildren(new Option("Select " + select.labels[0].textContent.toLowerCase(), ""));
      for (const item of reference[key]) {
        const defaultPriority = key === "priorities" && item.code === "MEDIUM";
        select.add(new Option(item.name || item.code, item.id, defaultPriority, defaultPriority));
      }
    }
    fields.disabled = false;
    updateFields();
    ruleMsg.textContent = "";
  } catch (err) {
    ruleMsg.innerHTML = `<p class="text-danger">${esc(err.message)}</p><button class="btn btn-secondary btn-sm" type="button">Retry rule options</button>`;
    ruleMsg.querySelector("button").addEventListener("click", async () => { await loadReference(); loadRules(); });
  }
}

async function loadRules() {
  const request = ++inventorySequence;
  rulesBody.setAttribute("aria-busy", "true");
  try {
    const [rules] = await Promise.all([apiFetch("/admin/rules"), referenceReady]);
    if (request !== inventorySequence) return;
    ruleCount.textContent = `${rules.length} ${rules.length === 1 ? "rule" : "rules"}`;
    rulesBody.innerHTML = rules.length ? rules.map(rule => {
      const category = referenceLabel("categories", rule.category_id, rule.category_code);
      const department = referenceLabel("departments", rule.dept_id, rule.dept_code);
      const priority = referenceLabel("priorities", rule.priority_id, rule.priority_code);
      return `<tr role="row">
        <th scope="row" role="rowheader"><span class="queue-ticket">Rule ${rule.rule_id}</span>${esc(ruleNames[rule.rule_type] || rule.rule_type)}</th>
        <td role="cell" data-label="Matches">${esc(category !== "—" ? category : department)}
          ${rule.keyword ? `<div class="small text-secondary">Keyword · ${esc(rule.keyword)}</div>` : ""}
          <div class="small text-secondary">Weight ${esc(rule.match_weight)}</div></td>
        <td role="cell" data-label="Priority and routing">${esc(priority)}
          ${rule.dept_id ? `<div class="small text-secondary">${esc(department)}</div>` : ""}</td>
        <td role="cell" data-label="State"><span class="badge bg-secondary">${rule.is_active ? "Active" : "Inactive"}</span>
          ${rule.is_active ? `<button class="btn btn-outline-secondary btn-sm d-block mt-2 deactivate-btn" type="button"
            data-id="${rule.rule_id}" aria-label="Deactivate rule ${rule.rule_id}">Deactivate</button>` : ""}</td>
      </tr>`;
    }).join("") : '<tr role="row"><td role="cell" colspan="4" class="text-secondary">No rules configured.</td></tr>';
  } catch (err) {
    if (request !== inventorySequence) return;
    ruleCount.textContent = "Rules unavailable";
    rulesBody.innerHTML = `<tr role="row"><td role="cell" colspan="4"><p class="text-danger">${esc(err.message)}</p>
      <button type="button" class="btn btn-secondary btn-sm" id="retry-rules">Retry rules</button></td></tr>`;
  } finally {
    if (request === inventorySequence) rulesBody.setAttribute("aria-busy", "false");
  }
}

rulesBody.addEventListener("click", async event => {
  if (event.target.closest("#retry-rules")) { loadRules(); return; }
  const button = event.target.closest(".deactivate-btn");
  if (!button) return;
  button.disabled = true;
  inventoryFeedback.textContent = "";
  try {
    await apiFetch(`/admin/rules/${button.dataset.id}/deactivate`, {method: "POST"});
    inventoryFeedback.textContent = `Rule ${button.dataset.id} deactivated.`;
    await loadRules();
    inventoryFeedback.focus();
  } catch (err) {
    inventoryFeedback.innerHTML = `<p class="text-danger mb-0">${esc(err.message)}</p>`;
    button.disabled = false;
  }
});

typeField.addEventListener("change", updateFields);
ruleForm.addEventListener("submit", async event => {
  event.preventDefault();
  const raw = formToObject(ruleForm);
  if (!raw.category_id && !raw.dept_id) {
    ruleMsg.textContent = "Choose a category or department.";
    categoryField.focus();
    return;
  }
  if (typeField.value === "KEYWORD" && !raw.keyword?.trim()) {
    ruleMsg.textContent = "Enter a keyword.";
    keywordField.focus();
    return;
  }
  const payload = {
    rule_type: raw.rule_type,
    category_id: Number(raw.category_id) || null,
    dept_id: Number(raw.dept_id) || null,
    priority_id: Number(raw.priority_id) || null,
    keyword: raw.keyword?.trim() || null,
    match_weight: Number(raw.match_weight) || 0,
  };
  fields.disabled = true;
  createButton.textContent = "Creating rule…";
  ruleMsg.textContent = "";
  try {
    const saved = await apiFetch("/admin/rules", {method: "POST", body: JSON.stringify(payload)});
    ruleMsg.textContent = `Rule ${saved.rule_id} created.`;
    ruleForm.reset();
    updateFields();
    loadRules();
  } catch (err) {
    ruleMsg.innerHTML = `<p class="text-danger mb-0">${esc(err.message)}</p>`;
  } finally {
    fields.disabled = false;
    createButton.textContent = "Create rule";
  }
});

function resetPreviewResult() {
  ++previewSequence;
  previewResult.textContent = "";
  previewBtn.disabled = false;
}
previewText.addEventListener("input", resetPreviewResult);
document.getElementById("preview-fill-example").addEventListener("click", () => {
  previewText.value = "The tap outside the Hostel A washroom is leaking and the floor is flooded.";
  resetPreviewResult();
  previewText.focus();
});
document.getElementById("clear-preview").addEventListener("click", () => {
  previewText.value = "";
  resetPreviewResult();
  previewText.focus();
});
previewBtn.addEventListener("click", async () => {
  const description = previewText.value.trim();
  if (description.length < 3) {
    previewResult.textContent = "Enter at least 3 characters to run a preview.";
    previewText.focus();
    return;
  }
  const request = ++previewSequence;
  previewBtn.disabled = true;
  previewResult.textContent = "Running preview…";
  try {
    const classification = await apiFetch("/ml/classify", {
      method: "POST", body: JSON.stringify({subject: "Preview", description}),
    });
    if (request !== previewSequence) return;
    const result = await apiFetch("/admin/rules/preview", {
      method: "POST", body: JSON.stringify({category_id: classification.predicted_category_id, description}),
    });
    if (request !== previewSequence) return;
    previewResult.innerHTML = `<div class="dry-run-result">
      <h3 class="section-title mb-2">Preview result</h3>
      <dl class="workspace-data mb-0">
        <dt>Category</dt><dd>${esc(result.category_name || referenceLabel("categories", classification.predicted_category_id, classification.predicted_category_code))}</dd>
        <dt>Priority</dt><dd>${esc(result.priority_name || referenceLabel("priorities", result.priority_id, result.priority_code))}</dd>
        <dt>Department</dt><dd>${esc(result.dept_name || referenceLabel("departments", result.dept_id))}</dd>
      </dl>
      ${result.matched_rules?.length ? `<p class="text-secondary small mt-2 mb-0">Matched ${result.matched_rules.map(rule => esc(ruleNames[rule.type] || rule.type)).join(", ")}.</p>` : ""}
    </div>`;
  } catch (err) {
    if (request === previewSequence) previewResult.innerHTML = `<p class="text-danger mb-0">${esc(err.message)}</p>`;
  } finally {
    if (request === previewSequence) previewBtn.disabled = false;
  }
});

const referenceReady = loadReference();
loadRules();
