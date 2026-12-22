/* Dashboard summary and count breakdowns. */
const metrics = document.getElementById("dashboard-metrics");
const breakdown = document.getElementById("dashboard-breakdown");
const refresh = document.getElementById("refresh-dashboard");
const dashboardFeedback = document.getElementById("dashboard-feedback");
const dimensions = ["status", "priority", "category", "department"];
const charts = {};
const colors = {
  Submitted: "#a0a0a0", Triaged: "#a0bbdb", Assigned: "#a0bbdb", "In progress": "#dbbd85",
  Resolved: "#a5c9b1", Closed: "#a0a0a0", Rejected: "#d59f9f",
  Low: "#a5c9b1", Medium: "#a0bbdb", High: "#dbbd85", Critical: "#d59f9f",
};

function showMetrics(summary) {
  for (const cell of metrics.querySelectorAll("dd")) {
    const key = cell.id.slice("metric-".length);
    const value = summary[key];
    const suffix = key === "resolution_rate" ? "%" : key === "avg_resolution_hours" ? " h" : "";
    cell.textContent = value == null ? "—" : value.toLocaleString() + suffix;
  }
}

function wrapChartLabel(label) {
  const lines = [""];
  for (const word of label.split(" ")) {
    const index = lines.length - 1;
    if (lines[index] && lines[index].length + word.length > 18) lines.push(word);
    else lines[index] = [lines[index], word].filter(Boolean).join(" ");
  }
  return lines;
}

function showBreakdown(key, rows) {
  charts[key]?.destroy();
  delete charts[key];
  const canvas = document.getElementById(`chart-${key}`);
  const wrapper = canvas.parentElement;
  const state = document.getElementById(`chart-state-${key}`);
  const data = document.getElementById(`chart-data-${key}`);
  wrapper.hidden = true;
  state.hidden = false;
  data.hidden = true;
  if (!rows?.length) {
    state.textContent = "No complaints in this breakdown.";
    return;
  }

  const labels = rows.map(({label}) => {
    if (key === "status") return STATUS_LABELS[label] || label || "Unspecified";
    if (key === "priority" && label) return label[0] + label.slice(1).toLowerCase();
    return label || "Unspecified";
  });
  data.querySelector("dl").innerHTML = rows.map((row, index) =>
    `<div><dt>${esc(labels[index])}</dt><dd>${esc(row.count.toLocaleString())}</dd></div>`,
  ).join("");
  data.hidden = false;
  if (!window.Chart) {
    state.textContent = "Chart unavailable. Counts are shown below.";
    data.open = true;
    return;
  }
  state.hidden = true;
  const wrapped = labels.map(wrapChartLabel);
  wrapper.hidden = false;
  wrapper.style.height = `${48 + rows.length * Math.max(34, Math.max(...wrapped.map(lines => lines.length)) * 14 + 12)}px`;
  charts[key] = new Chart(canvas, {
    type: "bar",
    data: {
      labels: wrapped,
      datasets: [{
        data: rows.map(row => row.count),
        backgroundColor: labels.map(label => colors[label] || "#bfbfbf"),
        maxBarThickness: 18,
        borderRadius: 2,
      }],
    },
    options: {
      indexAxis: "y", responsive: true, maintainAspectRatio: false, animation: false,
      layout: {padding: {left: 4}},
      font: {family: "Inter, sans-serif"},
      plugins: {legend: {display: false}, tooltip: {callbacks: {title: items => labels[items[0].dataIndex]}}},
      scales: {
        x: {beginAtZero: true, ticks: {precision: 0, color: "#a0a0a0"}, grid: {color: "#292929"}},
        y: {ticks: {autoSkip: false, color: "#ededed", font: {size: 11, family: "Inter, sans-serif"}}, grid: {display: false}},
      },
    },
  });
}

async function loadDashboard() {
  refresh.disabled = true;
  refresh.textContent = "Refreshing…";
  dashboardFeedback.className = "mb-3 text-secondary";
  dashboardFeedback.textContent = "Loading dashboard…";
  metrics.setAttribute("aria-busy", "true");
  breakdown.setAttribute("aria-busy", "true");
  const errors = [];
  await Promise.all([
    apiFetch("/dashboard/summary")
      .then(showMetrics)
      .catch(() => { errors.push("metrics"); })
      .finally(() => metrics.setAttribute("aria-busy", "false")),
    apiFetch("/dashboard/breakdown")
      .then(data => dimensions.forEach(key => showBreakdown(key, data[`by_${key}`])))
      .catch(() => {
        errors.push("breakdowns");
        for (const key of dimensions) {
          const state = document.getElementById(`chart-state-${key}`);
          if (!charts[key]) state.textContent = "Could not load counts.";
        }
      })
      .finally(() => breakdown.setAttribute("aria-busy", "false")),
  ]);
  dashboardFeedback.className = errors.length ? "mb-3 text-danger" : "visually-hidden";
  dashboardFeedback.textContent = errors.length ? `Could not refresh ${errors.join(" and ")}. Use Retry dashboard to try again.` : "Dashboard up to date.";
  refresh.textContent = errors.length ? "Retry dashboard" : "Refresh dashboard";
  refresh.disabled = false;
}

refresh.addEventListener("click", loadDashboard);
loadDashboard();
