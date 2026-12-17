const DAYS_PER_MONTH = 30;

export async function loadDatasets() {
  const files = {
    grid: "../data/grid_emissions.json",
    hardware: "../data/hardware_db.json",
    embodied: "../data/embodied_db.json",
    cooling: "../data/cooling_benchmarks.json"
  };
  const entries = await Promise.all(
    Object.entries(files).map(async ([key, path]) => {
      const response = await fetch(path);
      if (!response.ok) {
        throw new Error(`Could not load ${path} (${response.status}).`);
      }
      return [key, await response.json()];
    })
  );
  return Object.fromEntries(entries);
}

function requireNumber(value, label, { min = -Infinity, max = Infinity } = {}) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new RangeError(`${label} must be between ${min} and ${max}.`);
  }
  return number;
}

function findById(items, id, label) {
  const item = items.find((entry) => entry.id === id);
  if (!item) {
    throw new Error(`Select a valid ${label}.`);
  }
  return item;
}

/**
 * Computes server active power draw (W) at normalized utilization u in [0, 1].
 * Uses piecewise-linear interpolation over SPECpower-style workloadCurveW points
 * when available, falling back to the analytical Fan-Barroso power law (exponent 1.4).
 */
export function serverPowerW(server, utilization) {
  const u = requireNumber(utilization, "CPU utilization", { min: 0, max: 1 });
  if (server.workloadCurveW && typeof server.workloadCurveW === "object") {
    const pct = u * 100;
    const lowerStep = Math.floor(pct / 10) * 10;
    const upperStep = Math.min(100, lowerStep + 10);
    const pLow = lowerStep === 0
      ? server.idlePowerW
      : (server.workloadCurveW[String(lowerStep)] ?? server.idlePowerW);
    const pHigh = upperStep === 100
      ? server.maxPowerW
      : (server.workloadCurveW[String(upperStep)] ?? server.maxPowerW);
    if (lowerStep === upperStep) return pLow;
    const fraction = (pct - lowerStep) / 10;
    return pLow + (pHigh - pLow) * fraction;
  }
  return server.idlePowerW +
    (server.maxPowerW - server.idlePowerW) * (2 * u - u ** 1.4);
}

export function calculateModule1(data, input) {
  const server = findById(data.hardware.servers, input.serverId, "server");
  const quantity = requireNumber(input.quantity, "Server quantity", { min: 1, max: 100000 });
  const utilization = requireNumber(input.utilization, "CPU utilization", { min: 0, max: 1 });
  const hoursPerDay = requireNumber(input.hoursPerDay, "Operating hours per day", { min: 0, max: 24 });
  const daysPerMonth = requireNumber(input.daysPerMonth, "Operating days per month", { min: 1, max: 31 });

  const instantPowerKw = serverPowerW(server, utilization) * quantity / 1000;
  const dailyEnergyKwh = instantPowerKw * hoursPerDay;
  const monthlyEnergyKwh = dailyEnergyKwh * daysPerMonth;

  const curve = Array.from({ length: 11 }, (_, index) => {
    const load = index / 10;
    return { utilization: index * 10, powerW: serverPowerW(server, load) };
  });

  return {
    server,
    quantity,
    utilization,
    instantPowerKw,
    dailyEnergyKwh,
    monthlyEnergyKwh,
    curve
  };
}

function gridFactor(scenario, method) {
  return method === "market" ? scenario.marketBased : scenario.locationBased;
}

export function calculateModule2(data, input) {
  const energyKwh = requireNumber(input.energyKwh, "Monthly IT energy", { min: 0 });
  const pue = requireNumber(input.pue, "PUE", { min: 1, max: 10 });
  const scenario = findById(data.grid.scenarios, input.scenarioId, "grid scenario");
  const method = input.method === "market" ? "market" : "location";
  const factor = gridFactor(scenario, method);
  const emissionsKg = energyKwh * pue * factor / 1000;

  const comparison = data.grid.scenarios.map((entry) => ({
    label: entry.label,
    emissionsKg: energyKwh * pue * gridFactor(entry, method) / 1000,
    selected: entry.id === scenario.id
  }));

  return {
    energyKwh,
    pue,
    scenario,
    method,
    factor,
    emissionsKg,
    uncertaintyKg: emissionsKg * scenario.uncertaintyPercent / 100,
    comparison
  };
}

export function calculateModule3(data, input) {
  const facilityPowerKw = requireNumber(input.facilityPowerKw, "Facility power", { min: 0.001 });
  const itPowerKw = requireNumber(input.itPowerKw, "IT equipment power", { min: 0.001 });
  if (itPowerKw > facilityPowerKw) {
    throw new RangeError("IT equipment power cannot exceed facility power.");
  }
  const currentTempC = requireNumber(input.currentTempC, "Current room temperature", { min: -20, max: 70 });
  const targetTempC = requireNumber(input.targetTempC, "Target room temperature", { min: -20, max: 70 });
  const classInfo = findById(data.cooling.ashraeClasses, input.classId, "ASHRAE class");
  const scenario = findById(data.grid.scenarios, input.scenarioId, "grid scenario");
  const method = input.method === "market" ? "market" : "location";

  const pue = facilityPowerKw / itPowerKw;
  const dciePercent = 100 / pue;
  const overheadPowerKw = facilityPowerKw - itPowerKw;
  const coolingShare = data.cooling.coolingShareOfOverhead ?? 0.75;
  const coolingPowerKw = overheadPowerKw * coolingShare;

  const temperatureIncrease = Math.max(0, targetTempC - currentTempC);
  const coolingReductionFraction = Math.min(1, temperatureIncrease * data.cooling.coolingReductionPerDegree);
  const savedPowerKw = coolingPowerKw * coolingReductionFraction;
  const monthlySavedKwh = savedPowerKw * 24 * DAYS_PER_MONTH;
  const factor = gridFactor(scenario, method);

  return {
    pue,
    dciePercent,
    facilityPowerKw,
    itPowerKw,
    targetFacilityPowerKw: facilityPowerKw - savedPowerKw,
    overheadPowerKw,
    coolingShare,
    coolingPowerKw,
    temperatureIncrease,
    coolingReductionFraction,
    savedPowerKw,
    monthlySavedKwh,
    monthlySavedKgCO2e: monthlySavedKwh * factor / 1000,
    classInfo,
    scenario,
    method,
    currentCompliant: currentTempC >= classInfo.recommendedMinC && currentTempC <= classInfo.recommendedMaxC,
    targetCompliant: targetTempC >= classInfo.recommendedMinC && targetTempC <= classInfo.recommendedMaxC,
    targetAllowable: targetTempC >= classInfo.allowableMinC && targetTempC <= classInfo.allowableMaxC
  };
}

export function calculateModule4(data, input) {
  const oldServer = findById(data.hardware.servers, input.oldServerId, "old server");
  const newServer = findById(data.hardware.servers, input.newServerId, "new server");
  const oldEmbodied = findById(data.embodied.hardware, input.oldServerId, "old server carbon profile");
  const newEmbodied = findById(data.embodied.hardware, input.newServerId, "new server carbon profile");
  const scenario = findById(data.grid.scenarios, input.scenarioId, "grid scenario");

  const utilization = requireNumber(input.utilization, "CPU utilization", { min: 0, max: 1 });
  const hoursPerDay = requireNumber(input.hoursPerDay, "Operating hours per day", { min: 0, max: 24 });
  const lifespanYears = requireNumber(input.lifespanYears, "Expected service life", { min: 1, max: 30 });
  const method = input.method === "market" ? "market" : "location";
  const normalizePerformance = input.normalizePerformance !== false;

  const oldPerf = oldServer.maxSsjOps || 1;
  const newPerf = newServer.maxSsjOps || 1;
  const effectiveNewUtilization = normalizePerformance
    ? Math.min(1, utilization * (oldPerf / newPerf))
    : utilization;

  const factorKgPerKwh = gridFactor(scenario, method) / 1000;
  const oldAnnualEnergyKwh = serverPowerW(oldServer, utilization) / 1000 * hoursPerDay * 365;
  const newAnnualEnergyKwh = serverPowerW(newServer, effectiveNewUtilization) / 1000 * hoursPerDay * 365;
  const annualEnergySavingsKwh = oldAnnualEnergyKwh - newAnnualEnergyKwh;
  const annualOperationalSavingsKg = annualEnergySavingsKwh * factorKgPerKwh;
  const embodiedKg = newEmbodied.totalKgCO2e;
  const paybackYears = annualOperationalSavingsKg > 0 ? embodiedKg / annualOperationalSavingsKg : Infinity;

  const timeline = Array.from({ length: lifespanYears + 1 }, (_, year) => ({
    year,
    netKgCO2e: year * annualOperationalSavingsKg - embodiedKg
  }));

  return {
    oldServer,
    newServer,
    oldEmbodied,
    newEmbodied,
    scenario,
    utilization,
    effectiveNewUtilization,
    normalizePerformance,
    hoursPerDay,
    lifespanYears,
    oldAnnualEnergyKwh,
    newAnnualEnergyKwh,
    annualEnergySavingsKwh,
    annualOperationalSavingsKg,
    embodiedKg,
    paybackYears,
    netBalanceKg: lifespanYears * annualOperationalSavingsKg - embodiedKg,
    recommended: annualOperationalSavingsKg > 0 && paybackYears <= lifespanYears,
    timeline
  };
}

const SCI_MEASURES = [
  { id: "consolidation", label: "Server consolidation", energyReduction: 0.18, gridReduction: 0 },
  { id: "gpu-cap", label: "GPU power capping", energyReduction: 0.08, gridReduction: 0 },
  { id: "idle-shutdown", label: "Idle shutdown", energyReduction: 0.1, gridReduction: 0 },
  { id: "off-peak", label: "Off-peak scheduling", energyReduction: 0, gridReduction: 0.12 }
];

export function calculateModule5(data, input) {
  const requests = requireNumber(input.requests, "Monthly service requests", { min: 1 });
  const energyKwh = requireNumber(input.energyKwh, "Monthly service energy", { min: 0 });
  const quantity = requireNumber(input.quantity, "Server quantity", { min: 1, max: 100000 });
  const lifespanYears = requireNumber(input.lifespanYears, "Hardware lifespan", { min: 1, max: 30 });
  const scenario = findById(data.grid.scenarios, input.scenarioId, "grid scenario");
  const serverEmbodied = findById(data.embodied.hardware, input.serverId, "server carbon profile");

  // Per ISO/IEC 21031:2024 Section 5.3.2, SCI uses location-based grid carbon intensity
  // rather than contractual market-based certificates.
  const method = "location";
  const baseFactorKg = gridFactor(scenario, method) / 1000;
  const selected = new Set(input.measures || []);

  let optimizedEnergyKwh = energyKwh;
  let optimizedFactorKg = baseFactorKg;
  for (const measure of SCI_MEASURES) {
    if (!selected.has(measure.id)) continue;
    optimizedEnergyKwh *= 1 - measure.energyReduction;
    optimizedFactorKg *= 1 - measure.gridReduction;
  }

  const embodiedMonthlyKg = serverEmbodied.totalKgCO2e * quantity / (lifespanYears * 12);
  const baselineOperationalKg = energyKwh * baseFactorKg;
  const optimizedOperationalKg = optimizedEnergyKwh * optimizedFactorKg;
  const baselineSciGPerRequest = (baselineOperationalKg + embodiedMonthlyKg) * 1000 / requests;
  const optimizedSciGPerRequest = (optimizedOperationalKg + embodiedMonthlyKg) * 1000 / requests;

  const recommendations = SCI_MEASURES.map((measure) => {
    const candidateEnergy = energyKwh * (1 - measure.energyReduction);
    const candidateFactor = baseFactorKg * (1 - measure.gridReduction);
    return {
      ...measure,
      savedEnergyKwh: energyKwh - candidateEnergy,
      savedEmissionsKg: baselineOperationalKg - candidateEnergy * candidateFactor,
      selected: selected.has(measure.id)
    };
  }).sort((a, b) => b.savedEmissionsKg - a.savedEmissionsKg);

  return {
    requests,
    energyKwh,
    optimizedEnergyKwh,
    quantity,
    lifespanYears,
    scenario,
    method,
    factor: gridFactor(scenario, method),
    embodiedMonthlyKg,
    baselineOperationalKg,
    optimizedOperationalKg,
    baselineSciGPerRequest,
    optimizedSciGPerRequest,
    savedEnergyKwh: energyKwh - optimizedEnergyKwh,
    savedEmissionsKg: baselineOperationalKg - optimizedOperationalKg,
    recommendations
  };
}

export async function downloadPdf(element, filename = "carbon-dc-report.pdf", status = "") {
  if (typeof window.html2pdf !== "function") {
    throw new Error("PDF export library is not available. Check the network connection and try again.");
  }
  if (!element || !element.isConnected || element.hidden) {
    throw new Error("Calculate results before exporting a PDF report.");
  }
  const report = element.cloneNode(true);
  report.classList.add("pdf-export");
  report.querySelector(".report-actions")?.remove();
  const title = report.querySelector(".report-title-row");
  if (title && status) {
    const badge = document.createElement("span");
    badge.className = "pdf-report-status";
    badge.textContent = status;
    title.append(badge);
  }
  const originalCanvas = element.querySelector("canvas");
  const reportCanvas = report.querySelector("canvas");
  if (originalCanvas && reportCanvas) {
    const chartImage = document.createElement("img");
    chartImage.src = originalCanvas.toDataURL("image/png");
    chartImage.alt = "Calculation results chart";
    chartImage.className = "pdf-chart-image";
    reportCanvas.replaceWith(chartImage);
  }
  const disclaimer = document.createElement("p");
  disclaimer.className = "pdf-disclaimer";
  disclaimer.textContent = "Indicative estimate based on the assumptions shown. Verify inputs and source data before formal reporting.";
  report.append(disclaimer);
  document.body.append(report);
  try {
    await document.fonts?.ready;
    return await window.html2pdf()
      .set({
        margin: [10, 10, 10, 10],
        filename,
        image: { type: "jpeg", quality: 0.96 },
        html2canvas: {
          scale: 2,
          useCORS: true,
          scrollX: 0,
          scrollY: 0,
          backgroundColor: "#ffffff"
        },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        pagebreak: {
          mode: ["css", "legacy"],
          avoid: [".report-title-row", ".metric-card", ".result-subsection", ".spec-table tr", ".recommendation-list li"]
        }
      })
      .from(report)
      .save();
  } finally {
    report.remove();
  }
}

export { DAYS_PER_MONTH };