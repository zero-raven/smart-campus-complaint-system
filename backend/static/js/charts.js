/* Dashboard charts (Chart.js).
 *
 * Responsive notes:
 *  - maintainAspectRatio:false plus a fixed-height .chart-wrap parent. A
 *    canvas with Chart.js's default aspect ratio grows taller than a phone
 *    viewport and pushes the page into a long scroll.
 *  - Long category labels are truncated and angled; Chart.js otherwise draws
 *    them overlapping on a narrow canvas.
 *  - Charts are rebuilt on resize so they re-fit after an orientation change.
 */

const cards = document.getElementById("kpi-cards");
const hybridCards = document.getElementById("hybrid-cards");

// Design system palette - premium dark with teal primary
const PALETTE = [
  "#2ec4b6",  // Primary teal
  "#3b82f6",  // Accent blue
  "#10b981",  // Success green
  "#f59e0b",  // Warning amber
  "#ef4444",  // Danger red
  "#06b6d4",  // Info cyan
  "#8b5cf6",  // Purple
  "#ec4899",  // Pink
];

const CHART_TEXT_COLOR = "#e6e8eb"; // Light text for dark theme
const CHART_GRID_COLOR = "rgba(255, 255, 255, 0.05)";

// Gradient backgrounds for bar charts
const BAR_GRADIENTS = {
  teal: null, // Will be created per chart
  blue: null,
  amber: null,
  red: null,
};

function truncate(label, max = 18) {
  const text = String(label ?? "");
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function chartFontSize() {
  // Chart.js defaults are tuned for desktop; shrink them on small screens.
  return window.innerWidth < 576 ? 10 : 12;
}

function createGradient(ctx, color) {
  const gradient = ctx.createLinearGradient(0, 0, 0, 280);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  return gradient;
}

function makeBarChart(canvasId, rows, color) {
  const canvas = document.getElementById(canvasId);
  if (!canvas || !rows.length) return null;

  const ctx = canvas.getContext("2d");
  const gradient = createGradient(ctx, color);

  return new Chart(canvas, {
    type: "bar",
    data: {
      labels: rows.map((d) => truncate(d.label)),
      datasets: [
        {
          label: "Complaints",
          data: rows.map((d) => d.count),
          backgroundColor: gradient,
          borderColor: color,
          borderWidth: 0,
          borderRadius: 6,
          borderSkipped: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: window.innerWidth < 576 ? "y" : "x",
      animation: {
        duration: 800,
        easing: "easeOutQuart",
      },
      interaction: {
        mode: "index",
        intersect: false,
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "rgba(10,12,16,0.95)",
          titleColor: CHART_TEXT_COLOR,
          bodyColor: CHART_TEXT_COLOR,
          borderColor: "rgba(46,196,182,0.3)",
          borderWidth: 1,
          padding: 12,
          cornerRadius: 8,
          callbacks: {
            title: (items) => rows[items[0].dataIndex].label,
            label: (item) => `${item.dataset.label}: ${item.raw}`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: window.innerWidth >= 576, color: CHART_GRID_COLOR },
          ticks: { font: { size: chartFontSize(), color: CHART_TEXT_COLOR }, maxRotation: 45, minRotation: 0 },
          border: { color: CHART_GRID_COLOR },
        },
        y: {
          beginAtZero: true,
          grid: { display: window.innerWidth < 576, color: CHART_GRID_COLOR },
          ticks: { font: { size: chartFontSize(), color: CHART_TEXT_COLOR }, precision: 0 },
          border: { color: CHART_GRID_COLOR },
        },
      },
    },
  });
}

function makeDoughnut(canvasId, rows) {
  const canvas = document.getElementById(canvasId);
  if (!canvas || !rows.length) return null;

  // Create doughnut with cutout for modern look
  return new Chart(canvas, {
    type: "doughnut",
    data: {
      labels: rows.map((d) => d.label),
      datasets: [
        {
          data: rows.map((d) => d.count),
          backgroundColor: PALETTE.slice(0, rows.length),
          borderWidth: 2,
          borderColor: "#0a0c10",
          borderAlign: "inner",
          spacing: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "65%",
      animation: {
        animateRotate: true,
        animateScale: true,
        duration: 1000,
        easing: "easeOutQuart",
      },
      plugins: {
        legend: {
          position: window.innerWidth < 576 ? "bottom" : "right",
          labels: {
            font: { size: chartFontSize(), color: CHART_TEXT_COLOR },
            boxWidth: 12,
            boxHeight: 12,
            usePointStyle: true,
            padding: 16,
          },
        },
        tooltip: {
          backgroundColor: "rgba(10,12,16,0.95)",
          titleColor: CHART_TEXT_COLOR,
          bodyColor: CHART_TEXT_COLOR,
          borderColor: "rgba(46,196,182,0.3)",
          borderWidth: 1,
          padding: 12,
          cornerRadius: 8,
        },
      },
    },
  });
}

// Store chart instances for cleanup on resize
let chartInstances = {};

if (cards) {
  (async () => {
    try {
      const summary = await apiFetch("/dashboard/summary");
      const breakdown = await apiFetch("/dashboard/breakdown");

      const kpis = [
        { label: "Total", value: summary.total_complaints, color: "#2ec4b6" },
        { label: "Open", value: summary.open_complaints, color: "#3b82f6" },
        { label: "Resolved", value: summary.resolved_complaints, color: "#10b981" },
        { label: "Resolution rate", value: `${summary.resolution_rate}%`, color: "#f59e0b" },
        {
          label: "Avg resolution",
          value: summary.avg_resolution_hours !== null
            ? `${Math.round(summary.avg_resolution_hours)}h`
            : "—",
          color: "#8b5cf6",
        },
        { label: "Statuses", value: Object.keys(summary.by_status || {}).length, color: "#ec4899" },
      ];

      cards.innerHTML = kpis
        .map(
          (k, idx) => {
            return `<div class="col-6 col-md-4 col-xl-2">
              <div class="card h-100 card-accent-top" style="border-top-color: ${k.color};">
                <div class="card-body text-center py-4">
                  <div class="kpi-value" style="color: #f1f2f4 !important; font-size: clamp(2rem, 4vw, 2.5rem); font-weight: 700; font-family: var(--font-display); line-height: 1.2; letter-spacing: -0.02em;">${k.value}</div>
                  <div class="kpi-label" style="color: #a8adb8 !important; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600; margin-top: 0.5rem;">${k.label}</div>
                </div>
              </div>
            </div>`;
          }
        )
        .join("");

      chartInstances.category = makeBarChart("chart-category", breakdown.by_category, "#2ec4b6");
      chartInstances.status = makeDoughnut("chart-status", breakdown.by_status);
      chartInstances.priority = makeBarChart("chart-priority", breakdown.by_priority, "#f59e0b");
      chartInstances.department = makeBarChart("chart-department", breakdown.by_department, "#3b82f6");
    } catch (err) {
      cards.innerHTML = `<div class="col-12"><div class="alert alert-danger">${err.message}</div></div>`;
    }
  })();
}

if (hybridCards) {
  (async () => {
    try {
      const stats = await apiFetch("/dashboard/hybrid-stats");
      const entries = [
        { label: "Complaints (PostgreSQL)", value: stats.postgres_complaints, color: "#2ec4b6" },
        { label: "Activity events (MongoDB)", value: stats.mongo_events, color: "#3b82f6" },
        { label: "Outbox pending", value: stats.outbox_pending, color: "#f59e0b" },
      ];
      hybridCards.innerHTML = entries
        .map(
          (e) => `<div class="col-12 col-md-4">
            <div class="card h-100 card-accent-top" style="border-top-color: ${e.color};">
              <div class="card-body text-center py-4">
                <div class="kpi-value" style="color: #f1f2f4 !important; font-size: clamp(2rem, 4vw, 2.5rem); font-weight: 700; font-family: var(--font-display); line-height: 1.2; letter-spacing: -0.02em;">${e.value}</div>
                <div class="kpi-label" style="color: #a8adb8 !important; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600; margin-top: 0.5rem;">${e.label}</div>
              </div>
            </div>
          </div>`
        )
        .join("");
    } catch (err) {
      hybridCards.innerHTML = `<div class="col-12"><div class="alert alert-secondary small">${err.message} <span class="text-muted">(requires STAFF or ADMIN)</span></div></div>`;
    }
  })();
}

// Rebuild charts on resize for responsive behavior
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    Object.values(chartInstances).forEach(chart => {
      if (chart && typeof chart.resize === "function") {
        chart.resize();
      }
    });
  }, 200);
});

// Expose for manual refresh from dashboard
window.refreshCharts = async () => {
  try {
    const breakdown = await apiFetch("/dashboard/breakdown");
    if (chartInstances.category) {
      chartInstances.category.data.labels = breakdown.by_category.map(d => truncate(d.label));
      chartInstances.category.data.datasets[0].data = breakdown.by_category.map(d => d.count);
      chartInstances.category.update();
    }
    if (chartInstances.status) {
      chartInstances.status.data.labels = breakdown.by_status.map(d => d.label);
      chartInstances.status.data.datasets[0].data = breakdown.by_status.map(d => d.count);
      chartInstances.status.update();
    }
    if (chartInstances.priority) {
      chartInstances.priority.data.labels = breakdown.by_priority.map(d => truncate(d.label));
      chartInstances.priority.data.datasets[0].data = breakdown.by_priority.map(d => d.count);
      chartInstances.priority.update();
    }
    if (chartInstances.department) {
      chartInstances.department.data.labels = breakdown.by_department.map(d => truncate(d.label));
      chartInstances.department.data.datasets[0].data = breakdown.by_department.map(d => d.count);
      chartInstances.department.update();
    }
  } catch (err) {
    console.error("Failed to refresh charts:", err);
  }
};

window.refreshHybrid = async () => {
  try {
    const stats = await apiFetch("/dashboard/hybrid-stats");
    const entries = [
      { label: "Complaints (PostgreSQL)", value: stats.postgres_complaints, color: "#2ec4b6" },
      { label: "Activity events (MongoDB)", value: stats.mongo_events, color: "#3b82f6" },
      { label: "Outbox pending", value: stats.outbox_pending, color: "#f59e0b" },
    ];
    hybridCards.innerHTML = entries
      .map(
        (e) => `<div class="col-12 col-md-4">
          <div class="card h-100 card-accent-top" style="border-top-color: ${e.color};">
            <div class="card-body text-center py-4">
              <div class="kpi-value" style="color: #f1f2f4 !important; font-size: clamp(2rem, 4vw, 2.5rem); font-weight: 700; font-family: var(--font-display); line-height: 1.2; letter-spacing: -0.02em;">${e.value}</div>
              <div class="kpi-label" style="color: #a8adb8 !important; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600; margin-top: 0.5rem;">${e.label}</div>
            </div>
          </div>
        </div>`
      )
      .join("");
  } catch (err) {
    hybridCards.innerHTML = `<div class="col-12"><div class="alert alert-secondary small">${err.message} <span class="text-muted">(requires STAFF or ADMIN)</span></div></div>`;
  }
};