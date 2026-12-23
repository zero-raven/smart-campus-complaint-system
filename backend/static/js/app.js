/* Shared front-end helpers: token storage and JSON fetch wrappers. */

const API = "/api/v1";

function getToken() {
  // Try localStorage first (set by login form)
  const lsToken = localStorage.getItem("access_token");
  if (lsToken) return lsToken;

  // Fallback: use token injected by server (from cookie)
  if (typeof window !== "undefined" && window.accessToken) return window.accessToken;

  return null;
}

function getRefreshToken() {
  // Try localStorage first
  const lsToken = localStorage.getItem("refresh_token");
  if (lsToken) return lsToken;

  // Fallback: read from cookie
  const cookies = document.cookie.split(';');
  for (const cookie of cookies) {
    const [name, value] = cookie.trim().split('=');
    if (name === 'refresh_token') return value;
  }
  return null;
}

function setTokens(access, refresh) {
  localStorage.setItem("access_token", access);
  localStorage.setItem("refresh_token", refresh);
}

function clearTokens() {
  localStorage.removeItem("access_token");
  localStorage.removeItem("refresh_token");
  // Clear cookies
  document.cookie = "access_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
  document.cookie = "refresh_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
}

let isRefreshing = false;
let refreshPromise = null;

async function refreshAccessToken() {
  const refreshToken = getRefreshToken();
  if (!refreshToken) {
    clearTokens();
    throw new Error("No refresh token available");
  }

  // Prevent multiple simultaneous refresh attempts
  if (isRefreshing) {
    return refreshPromise;
  }

  isRefreshing = true;
  refreshPromise = (async () => {
    try {
      const response = await fetch(`${API}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
        credentials: "include",
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.detail || "Token refresh failed");
      }
      const data = await response.json();
      setTokens(data.access_token, data.refresh_token);
      return data.access_token;
    } catch (err) {
      clearTokens();
      throw err;
    } finally {
      isRefreshing = false;
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

/* Fetch wrapper.
 *
 * IMPORTANT: Content-Type is only set for JSON bodies. Passing a FormData body
 * (file upload) must let the browser set multipart/form-data itself, including
 * the boundary. Forcing application/json on FormData produces a request the
 * server cannot parse - 400 with an unhelpful message.
 *
 * Automatically refreshes access token on 401 Unauthorized.
 */
async function apiFetch(path, options = {}) {
  const { raw, headers: customHeaders, body, ...rest } = options;
  const headers = Object.assign({}, customHeaders || {});

  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  if (!isFormData && body !== undefined && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const token = getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const response = await fetch(`${API}${path}`, Object.assign({}, rest, { body, headers, credentials: "include" }));
  
  // If token expired, try to refresh and retry once
  if (response.status === 401 && path !== "/auth/login") {
    try {
      const newToken = await refreshAccessToken();
      headers["Authorization"] = `Bearer ${newToken}`;
      const retryResponse = await fetch(`${API}${path}`, Object.assign({}, rest, { body, headers, credentials: "include" }));
      return handleResponse(retryResponse);
    } catch (refreshErr) {
      // Refresh failed, redirect to login
      if (window.location.pathname !== "/login" && window.location.pathname !== "/register") {
        window.location.href = "/login";
      }
      throw refreshErr;
    }
  }

  return handleResponse(response);
}

async function handleResponse(response) {
  let data = null;
  try {
    data = await response.json();
  } catch (e) {
    data = { detail: `Unexpected response (HTTP ${response.status})` };
  }
  if (!response.ok) {
    const err = new Error(data.detail || "Request failed");
    err.status = response.status;
    throw err;
  }
  return data;
}

// Make apiFetch globally available for other scripts (classify.js, etc.)
window.apiFetch = apiFetch;

function formToObject(form) {
  const out = {};
  new FormData(form).forEach((value, key) => {
    if (value !== "") out[key] = value;
  });
  return out;
}

/* Escape text before interpolating into innerHTML. Complaint subjects and
   comments are user-supplied; injecting them raw is a stored-XSS vector. */
function esc(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&")
    .replace(/</g, "<")
    .replace(/>/g, ">")
    .replace(/"/g, '"')
    .replace(/'/g, "'");
}

const STATUS_LABELS = {
  SUBMITTED: "Submitted",
  TRIAGED: "Triaged",
  ASSIGNED: "Assigned",
  IN_PROGRESS: "In progress",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
  REJECTED: "Rejected",
};

const PRIORITY_CLASS = {
  LOW: "bg-success",
  MEDIUM: "bg-primary",
  HIGH: "bg-warning",
  CRITICAL: "bg-danger",
};

const STATUS_CLASS = {
  SUBMITTED: "bg-secondary",
  TRIAGED: "bg-primary",
  ASSIGNED: "bg-primary",
  IN_PROGRESS: "bg-warning",
  RESOLVED: "bg-success",
  CLOSED: "bg-secondary",
  REJECTED: "bg-danger",
};

function statusBadge(code) {
  const cls = STATUS_CLASS[code] || "text-bg-secondary";
  return `<span class="badge ${cls}">${esc(STATUS_LABELS[code] || code || "")}</span>`;
}

function priorityBadge(code) {
  const cls = PRIORITY_CLASS[code] || "text-bg-secondary";
  const label = code ? code[0] + code.slice(1).toLowerCase() : "—";
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

/* ---- Complaint list ---- */
const complaintsContainer = document.getElementById("complaints-container");

if (complaintsContainer) {
  const search = document.getElementById("search");
  const subtitle = document.getElementById("list-subtitle");
  const feedback = document.getElementById("list-feedback");
  const pager = document.getElementById("list-pagination");
  const previous = document.getElementById("list-previous");
  const next = document.getElementById("list-next");
  const pageLabel = document.getElementById("list-page");
  const isAdmin = window.currentUser?.role === "ADMIN";
  const filters = [
    ["status", "statuses", "status_id", "status_name"],
    ["priority", "priorities", "priority_id", "priority_name"],
    ["category", "categories", "category_id", "category_name"],
    ["dept", "departments", "dept_id", "dept_name"],
  ].map(([id, endpoint, param, label]) => ({
    field: document.getElementById(`filter-${id}`), endpoint, param, label,
  }));
  const initial = new URLSearchParams(location.search);
  const appliedFilters = new URLSearchParams([...initial].filter(([key]) => filters.some(({param}) => param === key)));
  let page = Math.max(1, Number.parseInt(initial.get("page"), 10) || 1);
  let sequence = 0;
  let searchTimer;
  search.value = initial.get("search") || "";

  function renderComplaints({items, total, page: current, page_size}, hasFilters, retriedPage) {
    const pageCount = Math.max(1, Math.ceil(total / page_size));
    if (current > pageCount && !retriedPage) {
      page = pageCount;
      loadComplaints(true);
      return;
    }
    subtitle.textContent = total ? `Showing ${(current - 1) * page_size + 1}–${(current - 1) * page_size + items.length} of ${total}` : "0 complaints";
    pager.hidden = pageCount === 1;
    pageLabel.textContent = `Page ${current} of ${pageCount}`;
    previous.disabled = current <= 1;
    next.disabled = current >= pageCount;
    if (!items.length) {
      complaintsContainer.innerHTML = `<div class="state-panel"><h2 class="section-title mb-2">${hasFilters ? "No matching complaints" : "No complaints yet"}</h2>
        <p class="text-secondary">${hasFilters ? "Try changing your search or filters." : "Complaints will appear here when they’re available to you."}</p></div>`;
      return;
    }
    const showReporter = items.some(row => row.reporter_name);
    complaintsContainer.innerHTML = `<div class="card"><table class="table queue-table" role="table">
      <caption class="visually-hidden">Complaint results</caption>
      <thead role="rowgroup"><tr role="row">
        <th scope="col" role="columnheader">Complaint</th><th scope="col" role="columnheader">Status</th>
        <th scope="col" role="columnheader">Priority</th><th scope="col" role="columnheader">Department</th>
        <th scope="col" role="columnheader">Submitted</th>${showReporter ? '<th scope="col" role="columnheader">Reporter</th>' : ""}
        ${isAdmin ? '<th scope="col" role="columnheader">Actions</th>' : ""}
      </tr></thead>
      <tbody role="rowgroup">${items.map(c => `<tr role="row">
        <th scope="row" role="rowheader"><span class="queue-ticket">${esc(c.ticket_no)}</span><a href="/complaints/${c.complaint_id}">${esc(c.subject)}</a></th>
        <td role="cell" data-label="Status">${statusBadge(c.status_code)}</td>
        <td role="cell" data-label="Priority">${priorityBadge(c.priority_code)}</td>
        <td role="cell" data-label="Department">${esc(c.dept_name || "—")}</td>
        <td role="cell" data-label="Submitted">${c.created_at ? esc(new Date(c.created_at).toLocaleDateString()) : "—"}</td>
        ${showReporter ? `<td role="cell" data-label="Reporter">${esc(c.reporter_name || "—")}</td>` : ""}
        ${isAdmin ? `<td role="cell"><button class="btn btn-sm btn-outline-danger delete-btn" type="button" data-id="${c.complaint_id}" data-ticket="${esc(c.ticket_no)}" aria-label="Delete ${esc(c.ticket_no)}">Delete</button></td>` : ""}
      </tr>`).join("")}</tbody></table></div>`;
  }

  async function loadComplaints(retriedPage = false) {
    const request = ++sequence;
    const params = new URLSearchParams(appliedFilters);
    if (search.value.trim()) params.set("search", search.value.trim());
    const hasFilters = params.size > 0;
    if (page > 1) params.set("page", page);
    history.replaceState(history.state, "", location.pathname + (params.size ? "?" + params : ""));
    complaintsContainer.setAttribute("aria-busy", "true");
    subtitle.textContent = "Loading complaints…";
    previous.disabled = next.disabled = true;
    try {
      const data = await apiFetch(`/complaints?${params}`);
      if (request !== sequence) return;
      renderComplaints(data, hasFilters, retriedPage);
    } catch (err) {
      if (request !== sequence) return;
      complaintsContainer.innerHTML = '<div class="state-panel"><p>Could not load complaints. ' +
        esc(err.message) + '</p><button class="btn btn-secondary" type="button" id="retry-complaints">Retry</button></div>';
      pager.hidden = true;
      subtitle.textContent = "";
    } finally {
      if (request === sequence) complaintsContainer.setAttribute("aria-busy", "false");
    }
  }

  complaintsContainer.addEventListener("click", async event => {
    if (event.target.closest("#retry-complaints")) {
      loadComplaints();
      return;
    }
    const button = event.target.closest(".delete-btn");
    if (!button || !confirm(`Delete complaint ${button.dataset.ticket}? This permanently removes the complaint.`)) return;
    button.disabled = true;
    try {
      await apiFetch(`/complaints/${button.dataset.id}`, {method: "DELETE"});
      feedback.textContent = `Complaint ${button.dataset.ticket} deleted.`;
      await loadComplaints();
      if (!document.activeElement || document.activeElement === document.body) search.focus();
    } catch (err) {
      feedback.innerHTML = `<p class="alert alert-danger">${esc(err.message)}</p>`;
      button.disabled = false;
    }
  });

  search.addEventListener("input", () => {
    ++sequence;
    clearTimeout(searchTimer);
    page = 1;
    previous.disabled = next.disabled = true;
    complaintsContainer.setAttribute("aria-busy", "true");
    searchTimer = setTimeout(loadComplaints, 300);
  });
  for (const {field, param} of filters) field.addEventListener("change", () => {
    clearTimeout(searchTimer);
    if (field.value) appliedFilters.set(param, field.value);
    else appliedFilters.delete(param);
    page = 1;
    loadComplaints();
  });
  previous.addEventListener("click", () => { page -= 1; loadComplaints(); });
  next.addEventListener("click", () => { page += 1; loadComplaints(); });

  apiFetch("/reference/all").then(reference => {
    for (const {field, endpoint, param, label} of filters) {
      for (const item of reference[endpoint]) field.add(new Option(item[label], item[param]));
      field.value = appliedFilters.get(param) || "";
      if (field.selectedIndex === -1) field.selectedIndex = 0;
    }
  }).catch(() => {
    feedback.textContent = "Filters are unavailable. Reload the page to try again.";
  });
  loadComplaints();
}

/* ---- Complaint photos ---- */
function photoPicker(dropzone, input, grid, feedback, onChange, limit = () => 3) {
  let files = [];
  let objectUrls = [];

  function setFiles(selection, focusIndex) {
    files = selection;
    objectUrls.forEach(url => URL.revokeObjectURL(url));
    objectUrls = [];
    grid.replaceChildren();
    files.forEach((file, index) => {
      const item = document.createElement("div");
      item.className = "preview-item";
      const url = URL.createObjectURL(file);
      objectUrls.push(url);
      const image = document.createElement("img");
      image.src = url;
      image.alt = file.name;
      image.addEventListener("error", () => {
        const unavailable = document.createElement("span");
        unavailable.textContent = "Preview unavailable";
        image.replaceWith(unavailable);
      });
      const name = document.createElement("div");
      name.className = "small text-secondary mt-1";
      name.textContent = file.name;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "preview-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove ${file.name}`);
      remove.addEventListener("click", () => {
        feedback.textContent = "";
        setFiles(files.filter((_, i) => i !== index), index);
      });
      item.append(image, remove, name);
      grid.append(item);
    });
    onChange?.(files);
    if (focusIndex !== undefined) (grid.querySelectorAll("button")[Math.min(focusIndex, files.length - 1)] || dropzone).focus();
  }

  function addFiles(incoming) {
    if (dropzone.matches(':disabled')) return;
    const next = [...files];
    const errors = [];
    for (const file of incoming) {
      if (next.length >= limit()) {
        errors.push(`${file.name} (limit of 3 photos per complaint)`);
      } else if (!file.size || file.size > 5 * 1024 * 1024) {
        errors.push(`${file.name} (must be between 1 byte and 5 MB)`);
      } else if (!/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(file.type) && !(!file.type && /\.(heic|heif)$/i.test(file.name))) {
        errors.push(`${file.name} (choose JPEG, PNG, WebP, GIF or HEIC)`);
      } else {
        next.push(file);
      }
    }
    setFiles(next);
    feedback.innerHTML = errors.length ? `<p class="alert alert-danger mb-0">${esc(errors.join(", "))}</p>` : "";
  }

  dropzone.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    addFiles(input.files);
    input.value = "";
  });
  dropzone.addEventListener("dragover", event => {
    event.preventDefault();
    if (!dropzone.matches(":disabled")) dropzone.classList.add("is-dragover");
  });
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("is-dragover"));
  dropzone.addEventListener("drop", event => {
    event.preventDefault();
    dropzone.classList.remove("is-dragover");
    addFiles(event.dataTransfer.files);
  });
  return {get files() { return files; }, setFiles};
}

async function uploadComplaintPhotos(id, files, progress) {
  const failed = [];
  for (const [index, file] of files.entries()) {
    progress(index + 1, files.length);
    const body = new FormData();
    body.append("file", file);
    try {
      await apiFetch(`/complaints/${id}/attachments`, {method: "POST", body});
    } catch (err) {
      failed.push({file, message: err.message});
    }
  }
  return failed;
}

function announceSuccess(message) {
  const region = document.getElementById("detail-announcement");
  region.textContent = message;
  const container = document.getElementById("toast-container");
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.innerHTML = `<div class="toast-body">${esc(message)}</div>`;
  container.append(toast);
  const instance = new bootstrap.Toast(toast, {delay: 3500});
  toast.addEventListener("hidden.bs.toast", () => { instance.dispose(); toast.remove(); }, {once: true});
  instance.show();
}

/* ---- Complaint detail ---- */
const detail = document.getElementById("complaint-detail");
if (detail) {
  const $ = id => document.getElementById(id);
  const path = `/complaints/${detail.dataset.id}`;
  const user = window.currentUser;
  const workflow = [...detail.querySelectorAll(".workflow-form")];
  const comment = $("comment-form");
  const terminal = new Set(["RESOLVED", "CLOSED", "REJECTED"]);
  let complaint;
  let reference;
  let timelineRequest = 0;
  let photoRequest = 0;

  function mayWork() {
    return user.role === "ADMIN" || (user.role === "STAFF" && user.dept_id === complaint.dept_id);
  }

  function renderComplaint() {
    const c = complaint;
    $("detail-title").textContent = c.subject;
    $("detail-ticket").textContent = c.ticket_no;
    $("detail-badges").innerHTML = statusBadge(c.status_code) + priorityBadge(c.priority_code);
    $("detail-description").textContent = c.description;
    const values = {
      category: c.category_name, department: c.dept_name, assignee: c.assigned_to_name || "Unassigned",
      reporter: c.reporter_name, location: c.location_name, channel: c.channel,
      created: c.created_at && new Date(c.created_at).toLocaleString(),
      updated: c.updated_at && new Date(c.updated_at).toLocaleString(),
      sla: c.sla_hours != null ? `${c.sla_hours} hours` : null,
    };
    for (const [key, value] of Object.entries(values)) $(`detail-${key}`).textContent = value || "—";
    $("photo-count").textContent = c.attachment_count;
    if ($("actions-card")) $("actions-card").hidden = !mayWork();
    if ($("btn-assign")) $("btn-assign").textContent = c.assigned_to ? "Reassign staff" : "Assign staff";
    if (comment) comment.hidden = !mayWork() && user.role !== "STUDENT";
    if (reference) populateWorkflow();
  }

  const resources = {status: "statuses", priority: "priorities", category: "categories", department: "departments"};
  function populateWorkflow() {
    for (const form of workflow) {
      const kind = form.dataset.kind;
      const select = form.querySelector("select");
      const prefix = kind === "department" ? "dept" : kind;
      const current = complaint[select.name];
      const items = reference[kind];
      select.replaceChildren(new Option("Select a value", ""));
      for (const item of items) {
        const id = item[select.name];
        const transition = reference.transitions.find(row => row.from_status_id === current && row.to_status_id === id);
        if (kind === "status" && user.role === "STAFF" && id !== current &&
            (!transition || !["STAFF", "ADMIN"].includes(transition.required_role))) continue;
        const option = new Option(item[`${prefix}_name`], id);
        option.dataset.code = item[`${prefix}_code`] || "";
        option.dataset.requiresRemark = String(kind === "department" ||
          (kind === "status" && (transition?.requires_remark || terminal.has(option.dataset.code))));
        select.add(option);
      }
      select.value = current;
      select.disabled = false;
      updateWorkflow(form);
    }
    const options = [...($("status-select")?.options || [])];
    $("btn-resolve").hidden = terminal.has(complaint.status_code) || !options.some(opt => opt.dataset.code === "RESOLVED");
    if ($("btn-reopen")) $("btn-reopen").hidden = !["CLOSED", "RESOLVED"].includes(complaint.status_code);
  }

  function updateWorkflow(form) {
    const select = form.querySelector("select");
    const changed = !!select.value && Number(select.value) !== complaint[select.name];
    const remark = form.querySelector("[data-remark]");
    if (remark) {
      const required = changed && (select.selectedOptions[0]?.dataset.requiresRemark === "true" || form.dataset.reopening === "true");
      remark.hidden = !required;
      remark.querySelector("textarea").required = required;
    }
    form.querySelector("button").disabled = !changed;
  }

  async function loadWorkflow() {
    const state = $("workflow-reference");
    state.textContent = "Loading workflow options…";
    try {
      const keys = [...workflow.map(form => form.dataset.kind), "transitions"];
      const results = await Promise.all(keys.map(kind => apiFetch(`/reference/${resources[kind] || kind}`)));
      reference = Object.fromEntries(keys.map((key, i) => [key, results[i].items]));
      populateWorkflow();
      state.textContent = "";
    } catch (err) {
      state.innerHTML = `<p class="text-danger">${esc(err.message)}</p><button class="btn btn-secondary btn-sm" type="button">Retry workflow options</button>`;
      state.querySelector("button").addEventListener("click", loadWorkflow);
    }
  }

  for (const form of workflow) {
    const select = form.querySelector("select");
    const button = form.querySelector("button");
    const error = form.querySelector("[data-error]");
    select.addEventListener("change", () => {
      delete form.dataset.reopening;
      error.textContent = "";
      updateWorkflow(form);
    });
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const remark = form.querySelector("textarea");
      if (remark?.required && !remark.value.trim()) {
        error.textContent = "Enter a remark before saving.";
        remark.focus();
        return;
      }
      const kind = form.dataset.kind;
      const payload = {[select.name]: Number(select.value), remark: remark?.value.trim() || null};
      const reopening = form.dataset.reopening === "true";
      workflow.forEach(group => { group.querySelector("select").disabled = group.querySelector("button").disabled = true; });
      error.textContent = "";
      try {
        complaint = await apiFetch(`${path}/${kind}`, {method: "POST", body: JSON.stringify(payload)});
        if (remark) remark.value = "";
        delete form.dataset.reopening;
        renderComplaint();
        announceSuccess(reopening ? "Complaint reopened." : `${kind[0].toUpperCase() + kind.slice(1)} updated.`);
        loadTimeline();
      } catch (err) {
        error.textContent = err.message;
      } finally {
        workflow.forEach(group => { group.querySelector("select").disabled = false; updateWorkflow(group); });
      }
    });
  }

  function selectQuickStatus(code, reopening) {
    const select = $("status-select");
    const form = select.form;
    select.value = [...select.options].find(opt => opt.dataset.code === code).value;
    form.dataset.reopening = String(reopening);
    updateWorkflow(form);
    $("status-remark").focus();
  }
  $("btn-resolve")?.addEventListener("click", () => selectQuickStatus("RESOLVED", false));
  $("btn-reopen")?.addEventListener("click", () => selectQuickStatus("SUBMITTED", true));

  async function loadTimeline() {
    const request = ++timelineRequest;
    const target = $("timeline");
    try {
      const {events} = await apiFetch(`${path}/timeline`);
      if (request !== timelineRequest) return;
      const rows = [...events].sort((a, b) => new Date(a.occurred_at) - new Date(b.occurred_at));
      target.innerHTML = rows.length ? `<ol class="list-unstyled mb-0">${rows.map(event => {
        const payload = event.payload || {};
        const label = event.event_type.replaceAll("_", " ").toLowerCase();
        const change = payload.to_status_code && (STATUS_LABELS[payload.to_status_code] || payload.to_status_code);
        const notes = [change, payload.body || payload.file_name || payload.remark].filter(Boolean);
        return `<li class="timeline-item"><strong>${esc(label[0].toUpperCase() + label.slice(1))}</strong>
          <div class="small text-secondary">${esc(new Date(event.occurred_at).toLocaleString())}${event.actor?.username ? " · " + esc(event.actor.username) : ""}</div>
          ${notes.length ? `<p class="mb-0 mt-1 complaint-description">${esc(notes.join(" · "))}</p>` : ""}</li>`;
      }).join("")}</ol>` : '<p class="text-secondary mb-0">No activity recorded yet.</p>';
    } catch (err) {
      if (request === timelineRequest) target.innerHTML = `<p class="text-danger mb-0">Could not load activity. ${esc(err.message)}</p>`;
    }
  }

  comment?.addEventListener("submit", async event => {
    event.preventDefault();
    const field = $("comment-body");
    const button = comment.querySelector("button");
    const error = comment.querySelector("[data-error]");
    if (!field.value.trim()) {
      error.textContent = "Enter a comment before posting.";
      field.focus();
      return;
    }
    button.disabled = true;
    error.textContent = "";
    try {
      await apiFetch(`${path}/comments`, {method: "POST", body: JSON.stringify({body: field.value.trim()})});
      comment.reset();
      announceSuccess("Comment posted.");
      loadTimeline();
    } catch (err) {
      error.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  });

  const gallery = $("attachments-grid");
  const upload = $("upload-photos-btn");
  const dropzone = $("dropzone-detail");
  const fileFeedback = $("attach-msg-detail");
  const picker = photoPicker(dropzone, $("photo-input-detail"), $("preview-grid-detail"), fileFeedback,
    files => { $("preview-actions").hidden = !files.length; }, () => 3 - (complaint?.attachment_count || 0));

  async function loadPhotos() {
    const request = ++photoRequest;
    try {
      const {items} = await apiFetch(`${path}/attachments`);
      if (request !== photoRequest) return;
      complaint.attachment_count = items.length;
      $("photo-count").textContent = items.length;
      dropzone.disabled = items.length >= 3;
      dropzone.querySelector("strong").textContent = items.length >= 3 ? "Photo limit reached" : "Add photos";
      gallery.innerHTML = items.length ? items.map(photo => `<div><button class="attachment-button" type="button"
          data-bs-toggle="modal" data-bs-target="#image-modal" data-src="${esc(photo.url)}" data-name="${esc(photo.file_name)}">
          <img class="attachment-thumb" src="${esc(photo.url)}" alt="" loading="lazy">
          <span class="small text-secondary">${esc(photo.file_name)}</span></button></div>`).join("")
        : '<p class="text-secondary mb-0 photo-state">No photos attached.</p>';
    } catch (err) {
      if (request !== photoRequest) return;
      gallery.innerHTML = `<p class="text-danger photo-state">Could not load photos. ${esc(err.message)}</p>`;
    }
  }

  $("image-modal").addEventListener("shown.bs.modal", event => {
    event.currentTarget.querySelector(".btn-close").focus();
  });
  $("image-modal").addEventListener("show.bs.modal", event => {
    const button = event.relatedTarget;
    const photo = new Image();
    photo.className = "img-fluid";
    photo.alt = $("image-title").textContent = button.dataset.name;
    photo.src = button.dataset.src;
    $("image-preview").replaceChildren(photo);
  });
  $("image-modal").addEventListener("hidden.bs.modal", () => $("image-preview").replaceChildren());
  $("clear-photos-btn").addEventListener("click", () => {
    picker.setFiles([]);
    fileFeedback.textContent = "";
    dropzone.focus();
  });
  upload.addEventListener("click", async () => {
    const files = picker.files;
    dropzone.disabled = true;
    const buttons = [...$("preview-grid-detail").querySelectorAll("button"), upload, $("clear-photos-btn")];
    buttons.forEach(button => { button.disabled = true; });
    const failed = await uploadComplaintPhotos(detail.dataset.id, files, (current, total) => {
      fileFeedback.textContent = `Uploading photo ${current} of ${total}…`;
    });
    picker.setFiles(failed.map(result => result.file));
    dropzone.disabled = false;
    buttons.forEach(button => { button.disabled = false; });
    fileFeedback.innerHTML = failed.length ? `<p class="alert alert-danger mb-0">${failed.map(result => esc(`${result.file.name}: ${result.message}`)).join("<br>")}</p>` : "";
    if (failed.length < files.length) {
      announceSuccess(failed.length ? `${files.length - failed.length} photo(s) uploaded.` : "Photos uploaded.");
      await loadPhotos();
      loadTimeline();
    }
    (failed.length ? upload : dropzone.disabled ? $("attachments-grid").querySelector("button") : dropzone)?.focus();
  });

  const assign = $("assign-form");
  if (assign) {
    const modal = $("assign-staff-modal");
    const search = $("assign-staff-search");
    const options = $("assign-staff-options");
    const button = $("assign-staff-confirm");
    const error = assign.querySelector("[data-error]");
    let staff;
    function renderStaff() {
      const query = search.value.trim().toLowerCase();
      const matches = staff.filter(person => `${person.name} ${person.department}`.toLowerCase().includes(query));
      button.disabled = true;
      options.innerHTML = matches.length ? matches.map(person => `<label class="staff-option">
        <input type="radio" name="staff_id" value="${person.staff_id}" required>
        <span><strong>${esc(person.name)}</strong><br><span class="small text-secondary">${esc(person.department)}</span></span></label>`).join("")
        : '<p class="text-secondary">No matching staff.</p>';
    }
    modal.addEventListener("shown.bs.modal", () => search.focus());
    modal.addEventListener("show.bs.modal", async () => {
      staff = undefined;
      search.value = error.textContent = "";
      button.disabled = true;
      options.textContent = "Loading staff…";
      try {
        const data = await apiFetch("/admin/reference-data");
        staff = data.staff.map(person => ({
          ...person, department: data.departments.find(dept => dept.id === person.dept_id)?.name || "",
        }));
        renderStaff();
      } catch (err) {
        options.textContent = "";
        error.textContent = `Could not load staff. ${err.message}`;
      }
    });
    search.addEventListener("input", () => { if (staff) renderStaff(); });
    options.addEventListener("change", () => { button.disabled = false; });
    assign.addEventListener("submit", async event => {
      event.preventDefault();
      button.disabled = true;
      search.disabled = true;
      error.textContent = "";
      const staff_id = Number(new FormData(assign).get("staff_id"));
      $("assign-staff-list").disabled = true;
      try {
        complaint = await apiFetch(`${path}/assign`, {method: "POST", body: JSON.stringify({staff_id})});
        renderComplaint();
        bootstrap.Modal.getInstance(modal).hide();
        announceSuccess("Complaint assigned.");
        loadTimeline();
      } catch (err) {
        error.textContent = err.message;
        button.disabled = false;
      } finally {
        search.disabled = $("assign-staff-list").disabled = false;
      }
    });
  }

  async function loadDetail() {
    const state = $("detail-state");
    state.innerHTML = '<span class="spinner" aria-hidden="true"></span> Loading complaint…';
    try {
      complaint = await apiFetch(path);
      renderComplaint();
      state.hidden = true;
      $("detail-main").hidden = false;
      loadPhotos();
      loadTimeline();
      if (workflow.length && mayWork()) loadWorkflow();
    } catch (err) {
      const unavailable = [403, 404].includes(err.status);
      state.innerHTML = unavailable ? '<p>This complaint is unavailable to your account.</p>'
        : `<p>Could not load the complaint. ${esc(err.message)}</p><button class="btn btn-secondary" type="button">Retry</button>`;
      state.querySelector("button")?.addEventListener("click", loadDetail);
    }
  }
  loadDetail();
}
