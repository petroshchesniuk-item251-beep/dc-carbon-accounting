import {
  calculateModule1,
  calculateModule2,
  calculateModule3,
  calculateModule4,
  calculateModule5,
  downloadPdf,
  loadDatasets
} from "./calculator-engine.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
let datasets;
let MODULES = {};
let chart;

function esc(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function fmt(value, digits = 2) {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
}

function selectField(name, label, options, value, help = "") {
  return `<label class="field"><span class="field-label">${label}</span>
    <select name="${name}" class="control">${options.map((option) =>
      `<option value="${esc(option.value)}" ${String(option.value) === String(value) ? "selected" : ""}>${esc(option.label)}</option>`
    ).join("")}</select>${help ? `<span class="field-help">${help}</span>` : ""}</label>`;
}

function inputField(name, label, value, { min = 0, max = 100000, step = 1, unit = "", help = "" } = {}) {
  return `<label class="field"><span class="field-label">${label}</span>
    <span class="input-wrap"><input name="${name}" class="control" type="number" value="${value}" min="${min}" max="${max}" step="${step}" required>${unit ? `<span class="input-unit">${unit}</span>` : ""}</span>
    ${help ? `<span class="field-help">${help}</span>` : ""}</label>`;
}

function rangeField(name, label, value, { min = 0, max = 100, step = 1, suffix = "%" } = {}) {
  return `<label class="field range-field"><span class="range-heading"><span class="field-label">${label}</span><output data-for="${name}">${value}${suffix}</output></span>
    <input name="${name}" class="range-control" type="range" value="${value}" min="${min}" max="${max}" step="${step}">
    <span class="range-ends"><span>${min}${suffix}</span><span>${max}${suffix}</span></span></label>`;
}

function gridOptions() {
  return datasets.grid.scenarios.map((scenario) => ({ value: scenario.id, label: scenario.label }));
}

function serverOptions() {
  return datasets.hardware.servers.map((server) => ({ value: server.id, label: server.model }));
}

function methodOptions() {
  return [
    { value: "location", label: "Location-based" },
    { value: "market", label: "Market-based (modeled proxy)" }
  ];
}

function moduleForm(id) {
  const firstScenario = datasets.grid.scenarios.find((scenario) => scenario.id === "ua-2024") || datasets.grid.scenarios[0];
  const firstServer = datasets.hardware.servers[0];
  const efficientServer = datasets.hardware.servers.find((server) => server.id === "efficient-1u") || datasets.hardware.servers[0];
  const scenarioSelect = (selected = firstScenario.id) => selectField("scenarioId", "Grid scenario", gridOptions(), selected);
  const methodSelect = () => selectField("method", "Scope 2 method", methodOptions(), "location");
  const serverSelect = (name = "serverId", selected = firstServer.id, label = "Server profile") =>
    selectField(name, label, serverOptions().map((option) => ({ ...option, value: option.value })), selected);

  if (id === "1") {
    const presetOptions = datasets.hardware.workloadPresets.map((preset) => ({ value: preset.id, label: preset.label }));
    return `<section class="form-section"><h3>Workload & fleet</h3>
      ${serverSelect()}
      ${selectField("preset", "Workload preset", presetOptions, "azure", "Presets are representative averages, not raw trace replays.")}
      <div data-utilization-range>${rangeField("utilization", "Average CPU utilization", 35, { min: 0, max: 100 })}</div>
      <div class="field-grid">${inputField("quantity", "Server quantity", 20, { min: 1, max: 100000, step: 1, unit: "servers" })}
      ${inputField("hoursPerDay", "Operating hours / day", 24, { min: 0, max: 24, step: 0.5, unit: "h" })}</div>
      ${inputField("daysPerMonth", "Operating days / month", 30, { min: 1, max: 31, unit: "days" })}
    </section>`;
  }
  if (id === "2") {
    return `<section class="form-section"><h3>Energy & accounting</h3>
      ${inputField("energyKwh", "Monthly IT energy", 12000, { min: 0, step: 100, unit: "kWh" })}
      ${inputField("pue", "Facility PUE", 1.5, { min: 1, max: 10, step: 0.01 })}
      ${scenarioSelect()}${methodSelect()}
    </section>`;
  }
  if (id === "3") {
    const classes = datasets.cooling.ashraeClasses.map((item) => ({ value: item.id, label: `${item.label} · recommended ${item.recommendedMinC}–${item.recommendedMaxC} °C` }));
    return `<section class="form-section"><h3>Facility & setpoint</h3>
      <div class="field-grid">${inputField("facilityPowerKw", "Total facility power", 500, { min: 0.1, step: 0.1, unit: "kW" })}
      ${inputField("itPowerKw", "IT equipment power", 300, { min: 0.1, step: 0.1, unit: "kW" })}</div>
      ${selectField("classId", "Equipment class", classes, "A1")}
      <div class="field-grid">${inputField("currentTempC", "Current inlet temperature", 22, { min: -20, max: 70, step: 0.5, unit: "°C" })}
      ${inputField("targetTempC", "Target inlet temperature", 25, { min: -20, max: 70, step: 0.5, unit: "°C" })}</div>
      ${scenarioSelect()}${methodSelect()}
    </section>`;
  }
  if (id === "4") {
    return `<section class="form-section"><h3>Replacement scenario</h3>
      ${serverSelect("oldServerId", firstServer.id, "Existing server")}
      ${serverSelect("newServerId", efficientServer.id, "Replacement server")}
      ${scenarioSelect()}${methodSelect()}
      ${rangeField("utilization", "Average CPU utilization", 60, { min: 0, max: 100 })}
      <div class="field-grid">${inputField("hoursPerDay", "Operating hours / day", 24, { min: 0, max: 24, step: 0.5, unit: "h" })}
      ${inputField("lifespanYears", "Replacement service life", 5, { min: 1, max: 30, unit: "years" })}</div>
      <p class="field-help">Single-server comparison. Replacement embodied carbon includes the new unit's manufacturing and transport estimate.</p>
    </section>`;
  }
  return `<section class="form-section"><h3>Service & infrastructure</h3>
    ${inputField("energyKwh", "Monthly service energy", 24000, { min: 0, step: 100, unit: "kWh" })}
    ${inputField("requests", "Monthly service requests", 10000000, { min: 1, max: 1000000000000, step: 1, unit: "requests" })}
    ${serverSelect()}
    <div class="field-grid">${inputField("quantity", "Server quantity", 20, { min: 1, max: 100000, unit: "servers" })}
    ${inputField("lifespanYears", "Hardware lifespan", 5, { min: 1, max: 30, unit: "years" })}</div>
    ${scenarioSelect()}
    <p class="field-help">Evaluated strictly using Location-based grid intensity per ISO/IEC 21031:2024 (Section 5.3.2).</p>    <div class="form-section measure-section"><h3>Optimization measures</h3>
      ${[
        ["consolidation", "Server consolidation", "Reduce compute resources through workload packing."],
        ["gpu-cap", "GPU power capping", "Limit accelerator power where performance allows."],
        ["idle-shutdown", "Idle shutdown", "Switch off unused capacity during quiet periods."],
        ["off-peak", "Off-peak scheduling", "Shift flexible jobs to a lower-carbon time window."]
      ].map(([value, label, description]) => `<label class="toggle-row"><span><strong>${label}</strong><small>${description}</small></span><input type="checkbox" name="measures" value="${value}" checked><span class="toggle-ui"></span></label>`).join("")}
    </div>
  </section>`;
}

function setFormPage(id) {
  const info = MODULES[id];
  if (!info) return;
  document.title = `${info.title} · Carbon DC`;
  $("#module-eyebrow").textContent = info.eyebrow;
  $("#module-title").textContent = info.title;
  $("#module-description").textContent = info.description;
  $("#module-form").innerHTML = `${moduleForm(id)}<button class="button button-primary" type="submit"><span>Calculate results</span><span aria-hidden="true">→</span></button>`;
  $$("#module-form input[type=range]").forEach((range) => {
    range.addEventListener("input", () => {
      const output = $(`[data-for="${range.name}"]`);
      output.textContent = `${range.value}%`;
    });
  });
  const preset = $('[name="preset"]');
  if (preset) {
    preset.addEventListener("change", () => {
      const choice = datasets.hardware.workloadPresets.find((item) => item.id === preset.value);
      if (choice && preset.value !== "manual") {
        const range = $('[name="utilization"]');
        range.value = Math.round(choice.averageUtilization * 100);
        $(`[data-for="utilization"]`).textContent = `${range.value}%`;
      }
    });
  }
}

function readForm(form) {
  const values = Object.fromEntries(new FormData(form).entries());
  values.measures = new FormData(form).getAll("measures");
  if (values.utilization !== undefined) values.utilization = Number(values.utilization) / 100;
  return values;
}

function metric(label, value, unit, note = "") {
  return `<article class="metric-card"><span class="metric-label">${label}</span><strong>${value}</strong><span class="metric-unit">${unit}</span>${note ? `<small>${note}</small>` : ""}</article>`;
}

function specTable(rows) {
  return `<div class="table-wrap"><table class="spec-table"><tbody>${rows.map(([label, value]) => `<tr><th>${label}</th><td>${value}</td></tr>`).join("")}</tbody></table></div>`;
}

function recommendationList(items) {
  if (!items.length) return `<p class="empty-note">No additional recommendations for this scenario.</p>`;
  return `<ul class="recommendation-list">${items.map((item) => `<li><span class="recommendation-dot"></span><span>${item}</span></li>`).join("")}</ul>`;
}

function renderChart(canvas, type, labels, datasetsInput, options = {}) {
  if (chart) chart.destroy();
  const ctx = canvas.getContext("2d");
  chart = new Chart(ctx, {
    type,
    data: { labels, datasets: datasetsInput },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: datasetsInput.length > 1, labels: { usePointStyle: true, boxWidth: 7, color: "#62716d", font: { family: "DM Sans" } } },
        tooltip: { backgroundColor: "#14221f", padding: 11, cornerRadius: 9 }
      },
      scales: type === "doughnut" ? {} : {
        x: { grid: { display: false }, ticks: { color: "#7a8883", maxRotation: 0, autoSkip: true } },
        y: { beginAtZero: true, grid: { color: "#e9eeeb" }, ticks: { color: "#7a8883" } }
      },
      ...options
    }
  });
}

function resetResults() {
  if (chart) {
    chart.destroy();
    chart = undefined;
  }
  $("#result-placeholder").hidden = false;
  $("#report-content").hidden = true;
  const statusEl = $("#result-status");
  statusEl.className = "status-badge status-neutral";
  statusEl.textContent = "AWAITING INPUT";
}

function showResults({ status, statusTone, metrics, chartConfig, specs, recommendations }) {
  $("#result-placeholder").hidden = true;
  $("#report-content").hidden = false;
  $("#report-module-title").textContent = $("#module-title").textContent;
  $("#report-generated-at").textContent = `Generated ${new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(new Date())}`;
  const statusEl = $("#result-status");
  statusEl.className = `status-badge status-${statusTone}`;
  statusEl.textContent = status;
  $("#result-metrics").innerHTML = metrics.join("");
  $("#result-specs").innerHTML = specTable(specs);
  $("#result-recommendations").innerHTML = recommendationList(recommendations);
  const canvas = $("#result-chart");
  canvas.parentElement.hidden = false;
  renderChart(canvas, chartConfig.type, chartConfig.labels, chartConfig.datasets, chartConfig.options);
}

function resultModule1(result) {
  const recommendations = [
    `At ${fmt(result.utilization * 100, 0)}% CPU utilization, modeled server power is ${fmt(result.instantPowerKw * 1000 / result.quantity, 0)} W per server.`,
    `Consider workload consolidation if measured idle capacity is persistently high.`,
    `Replace representative trace averages with measured workload telemetry for an audit-grade estimate.`
  ];
  showResults({
    status: "MODEL ESTIMATE",
    statusTone: "neutral",
    metrics: [
      metric("Instant fleet load", fmt(result.instantPowerKw), "kW"),
      metric("Daily energy", fmt(result.dailyEnergyKwh), "kWh / day"),
      metric("Monthly energy", fmt(result.monthlyEnergyKwh), "kWh / month")
    ],
    chartConfig: {
      type: "line",
      labels: result.curve.map((point) => `${point.utilization}%`),
      datasets: [{ label: "Power per server", data: result.curve.map((point) => point.powerW), borderColor: "#5367e8", backgroundColor: "rgba(83,103,232,.12)", fill: true, tension: 0.35, pointRadius: 3 }]
    },
    specs: [
      ["Server profile", result.server.model],
      ["Fleet size", `${result.quantity} servers`],
      ["Average utilization", `${fmt(result.utilization * 100, 1)}%`],
      ["Model", "Piecewise-linear workloadCurveW (fallback: Pidle + (Pmax − Pidle) × (2u − u^1.4))"],
      ["Hours / operating day", `${fmt(result.dailyEnergyKwh / result.instantPowerKw, 1)} h`],
      ["Power curve source", "Illustrative profile; verify against measured server telemetry"]
    ],
    recommendations
  });
}

function resultModule2(result) {
  showResults({
    status: result.scenario.uncertaintyPercent >= 20 ? "HIGH UNCERTAINTY" : "SCOPE 2 ESTIMATE",
    statusTone: result.scenario.uncertaintyPercent >= 20 ? "warning" : "good",
    metrics: [
      metric("Scope 2 emissions", fmt(result.emissionsKg), "kg CO2e / month"),
      metric("Grid intensity", fmt(result.factor, 0), "g CO2e / kWh"),
      metric("Uncertainty range", `±${fmt(result.uncertaintyKg)}`, "kg CO2e", `±${result.scenario.uncertaintyPercent}% scenario margin`)
    ],
    chartConfig: {
      type: "bar",
      labels: result.comparison.map((scenario) => scenario.label.replace("Ukraine · ", "UA · ")),
      datasets: [{ label: "Monthly emissions (kg CO2e)", data: result.comparison.map((scenario) => scenario.emissionsKg), backgroundColor: result.comparison.map((scenario) => scenario.selected ? "#26a47d" : "#cbd8d2"), borderRadius: 5 }]
    },
    specs: [
      ["Selected scenario", result.scenario.label],
      ["Accounting method", `${result.method === "market" ? "Market-based" : "Location-based"}${result.method === "market" ? " · modeled proxy" : ""}`],
      ["Monthly IT energy", `${fmt(result.energyKwh)} kWh`],
      ["PUE multiplier", fmt(result.pue, 2)],
      ["Calculation", "Energy × PUE × grid factor ÷ 1,000"],
      ["Scenario uncertainty", `±${result.scenario.uncertaintyPercent}% · ${result.scenario.note}`]
    ],
    recommendations: [
      "Use supplier-specific contractual instruments and residual mix data for market-based reporting.",
      "Use a time-matched, location-specific grid factor when hourly data is available.",
      "The comparison chart applies the selected method to each displayed scenario."
    ]
  });
}

function resultModule3(result) {
  const tempStatus = result.targetCompliant ? "RECOMMENDED RANGE" : result.targetAllowable ? "ALLOWABLE RANGE" : "OUTSIDE CLASS RANGE";
  showResults({
    status: tempStatus,
    statusTone: result.targetCompliant ? "good" : result.targetAllowable ? "warning" : "danger",
    metrics: [
      metric("PUE", fmt(result.pue, 2), "facility / IT"),
      metric("DCiE", `${fmt(result.dciePercent, 1)}%`, "IT / facility"),
      metric("Monthly energy saving", fmt(result.monthlySavedKwh), "kWh / month"),
      metric("Monthly carbon saving", fmt(result.monthlySavedKgCO2e), "kg CO2e / month")
    ],
    chartConfig: {
      type: "bar",
      labels: ["Current facility", "After setpoint change"],
      datasets: [{ label: "Facility power (kW)", data: [result.facilityPowerKw, result.targetFacilityPowerKw], backgroundColor: ["#c9d2cd", "#e4a941"], borderRadius: 6 }]
    },
    specs: [
      ["Selected class", result.classInfo.label],
      ["ASHRAE recommended range", `${result.classInfo.recommendedMinC}–${result.classInfo.recommendedMaxC} °C`],
      ["ASHRAE allowable range", `${result.classInfo.allowableMinC}–${result.classInfo.allowableMaxC} °C`],
      ["Cooling load proxy", `${fmt(result.coolingPowerKw)} kW (75% of facility − IT overhead)`],
      ["Setpoint increase", `${fmt(result.temperatureIncrease, 1)} °C`],
      ["Modeled cooling reduction", `${fmt(result.coolingReductionFraction * 100, 1)}% at 3% / °C`],
      ["Current inlet status", result.currentCompliant ? "Within recommended range" : "Outside recommended range"],
      ["Carbon factor", `${fmt(result.method === "market" ? result.scenario.marketBased : result.scenario.locationBased, 0)} g CO2e/kWh · ${result.scenario.label}`]
    ],
    recommendations: [
      result.targetCompliant ? "Target is within the selected equipment class recommended range." : "Check the selected target against the equipment manufacturer's limits before implementation.",
      "Savings apply to the non-IT facility load proxy, not the full facility load.",
      "Validate humidity, dew point, airflow, and equipment warranties before changing setpoints."
    ]
  });
}

function resultModule4(result) {
  const paybackText = Number.isFinite(result.paybackYears) ? `${fmt(result.paybackYears, 1)} years` : "No operational payback";
  showResults({
    status: result.recommended ? "RECOMMENDED" : "NOT RECOMMENDED",
    statusTone: result.recommended ? "good" : "danger",
    metrics: [
      metric("Carbon payback", Number.isFinite(result.paybackYears) ? fmt(result.paybackYears, 1) : "—", "years", `Service life: ${result.lifespanYears} years`),
      metric("Annual operational saving", fmt(result.annualOperationalSavingsKg), "kg CO2e / year"),
      metric("Embodied carbon", fmt(result.embodiedKg), "kg CO2e"),
      metric("Net balance at end of life", fmt(result.netBalanceKg), "kg CO2e avoided")
    ],
    chartConfig: {
      type: "line",
      labels: result.timeline.map((point) => `Year ${point.year}`),
      datasets: [{ label: "Net carbon avoided (kg CO2e)", data: result.timeline.map((point) => point.netKgCO2e), borderColor: "#d94e64", backgroundColor: "rgba(217,78,100,.1)", fill: true, tension: 0.25, pointRadius: 2 }]
    },
    specs: [
      ["Existing server", result.oldServer.model],
      ["Replacement server", result.newServer.model],
      ["Effective replacement utilization", `${fmt(result.effectiveNewUtilization * 100, 1)}% (throughput-normalized)`],
      ["Grid scenario", result.scenario.label],
      ["Annual energy change", `${fmt(result.annualEnergySavingsKwh)} kWh / year`],
      ["Annual operational saving", `${fmt(result.annualOperationalSavingsKg)} kg CO2e / year`],
      ["Replacement manufacturing + transport", `${fmt(result.embodiedKg)} kg CO2e`],
      ["Carbon payback", paybackText],
      ["Net carbon balance", `${fmt(result.netBalanceKg)} kg CO2e avoided over ${result.lifespanYears} years`]
    ],
    recommendations: [
      result.recommended ? "Modeled operational savings repay the replacement footprint within the selected service life." : "Extend existing hardware life or improve utilization before replacing on carbon grounds.",
      "Compare like-for-like delivered work and include migration, networking, and end-of-life impacts in a detailed assessment.",
      "A negative energy saving means the proposed replacement consumes more energy under this workload."
    ]
  });
}

function resultModule5(result) {
  showResults({
    status: result.savedEmissionsKg > 0 ? "OPTIMIZATION SCENARIO" : "BASELINE SCENARIO",
    statusTone: result.savedEmissionsKg > 0 ? "good" : "neutral",
    metrics: [
      metric("SCI · optimized", fmt(result.optimizedSciGPerRequest, 5), "g CO2e / request"),
      metric("SCI · baseline", fmt(result.baselineSciGPerRequest, 5), "g CO2e / request"),
      metric("Monthly energy saved", fmt(result.savedEnergyKwh), "kWh / month"),
      metric("Monthly emissions saved", fmt(result.savedEmissionsKg), "kg CO2e / month")
    ],
    chartConfig: {
      type: "bar",
      labels: ["Baseline SCI", "Optimized SCI"],
      datasets: [{ label: "g CO2e / request", data: [result.baselineSciGPerRequest, result.optimizedSciGPerRequest], backgroundColor: ["#cbd8d2", "#6654c9"], borderRadius: 6 }]
    },
    specs: [
      ["Monthly functional units", `${fmt(result.requests, 0)} requests`],
      ["Baseline energy", `${fmt(result.energyKwh)} kWh / month`],
      ["Optimized energy", `${fmt(result.optimizedEnergyKwh)} kWh / month`],
      ["Grid intensity", `${fmt(result.factor, 0)} g CO2e/kWh`],
      ["Accounting boundary", "Location-based only (ISO/IEC 21031:2024, Sec. 5.3.2)"],
      ["Amortized embodied carbon", `${fmt(result.embodiedMonthlyKg)} kg CO2e / month`],
      ["SCI formula", "SCI = (E × I + M) ÷ R"],
      ["Optimization", "Energy and grid-factor savings are applied multiplicatively"]
    ],
    recommendations: result.recommendations.map((item, index) =>
      `${index + 1}. ${item.label}${item.selected ? " · enabled" : " · potential"}: ${fmt(item.savedEnergyKwh)} kWh and ${fmt(item.savedEmissionsKg)} kg CO2e / month (independent estimate).`
    )
  });
}

function initializeHub() {
  const modules = Object.entries(MODULES);
  $("#module-cards").innerHTML = modules.map(([id, info]) => `
    <a class="hub-card card-${info.accent}" href="module${id}.html">
      <span class="card-topline"><span class="card-icon">0${id}</span><span class="card-arrow" aria-hidden="true">↗</span></span>
      <span class="card-eyebrow">${info.eyebrow}</span>
      <h2>${info.title}</h2>
      <p>${info.description}</p>
      <span class="card-bottom"><span>${info.standard}</span><span>Open calculator <b>→</b></span></span>
    </a>`).join("");
  const reconstructionCount = datasets.grid.scenarios.filter((item) => item.scenarioType === "reconstruction").length;
  $("#data-summary").textContent = `${datasets.grid.scenarios.length} grid scenarios · ${datasets.hardware.servers.length} server profiles · ${reconstructionCount} Ukraine reconstruction cases`;
}

async function initialize() {
  try {
    const [loadedDatasets, modulesResponse] = await Promise.all([
      loadDatasets(),
      fetch("./modules/module-definitions.json")
    ]);
    if (!modulesResponse.ok) {
      throw new Error(`Could not load module definitions (${modulesResponse.status}).`);
    }
    const moduleDefinitions = await modulesResponse.json();
    if (!Array.isArray(moduleDefinitions.modules) || moduleDefinitions.modules.length !== 5) {
      throw new Error("The module definitions file must contain all five calculator modules.");
    }
    datasets = loadedDatasets;
    MODULES = Object.fromEntries(moduleDefinitions.modules.map((module) => [module.id, module]));
    const hub = $("#module-cards");
    if (hub) {
      initializeHub();
      return;
    }
    const id = document.body.dataset.module;
    setFormPage(id);
    $("#module-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      resetResults();
      $("#form-error").hidden = true;
      if (!form.reportValidity()) return;
      try {
        const input = readForm(form);
        const result = ({
          1: calculateModule1,
          2: calculateModule2,
          3: calculateModule3,
          4: calculateModule4,
          5: calculateModule5
        })[id](datasets, input);
        ({
          1: resultModule1,
          2: resultModule2,
          3: resultModule3,
          4: resultModule4,
          5: resultModule5
        })[id](result);
      } catch (error) {
        $("#form-error").textContent = error.message;
        $("#form-error").hidden = false;
      }
    });
    $("#module-form").addEventListener("input", () => {
      $("#form-error").hidden = true;
    });
    $("#download-report").addEventListener("click", async () => {
      const button = $("#download-report");
      button.disabled = true;
      try {
        await downloadPdf(
          $("#report-content"),
          `carbon-dc-module-${id}-report.pdf`,
          $("#result-status").textContent
        );
      } catch (error) {
        $("#form-error").textContent = error.message;
        $("#form-error").hidden = false;
      } finally {
        button.disabled = false;
      }
    });
  } catch (error) {
    const errorBox = $("#load-error");
    if (errorBox) {
      errorBox.hidden = false;
      errorBox.textContent = `Unable to load the calculator data. ${error.message} Open this project through a local web server (fetch does not work from file://) and try again.`;
    }
  }
}

document.addEventListener("DOMContentLoaded", initialize);
