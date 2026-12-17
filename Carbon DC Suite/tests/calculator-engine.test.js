import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  serverPowerW,
  calculateModule1,
  calculateModule2,
  calculateModule3,
  calculateModule4,
  calculateModule5,
  DAYS_PER_MONTH
} from "../js/calculator-engine.js";

let datasets;

before(async () => {
  const loadJson = async (relPath) =>
    JSON.parse(await readFile(new URL(relPath, import.meta.url), "utf8"));

  datasets = {
    grid: await loadJson("../data/grid_emissions.json"),
    hardware: await loadJson("../data/hardware_db.json"),
    embodied: await loadJson("../data/embodied_db.json"),
    cooling: await loadJson("../data/cooling_benchmarks.json")
  };
});

describe("serverPowerW — piecewise interpolation & analytical fallback", () => {
  it("returns exact table points at 0%, 10%, 50%, 100% for legacy-1u", () => {
    const legacy = datasets.hardware.servers.find((s) => s.id === "legacy-1u");
    assert.equal(serverPowerW(legacy, 0), 150);
    assert.equal(serverPowerW(legacy, 0.1), 193);
    assert.equal(serverPowerW(legacy, 0.5), 318);
    assert.equal(serverPowerW(legacy, 1.0), 420);
  });

  it("performs piecewise-linear interpolation between 10% table nodes", () => {
    const legacy = datasets.hardware.servers.find((s) => s.id === "legacy-1u");
    // u = 0.25 -> midpoint between 20% (230 W) and 30% (262 W) = 246 W
    assert.equal(serverPowerW(legacy, 0.25), 246);
    // u = 0.35 -> midpoint between 30% (262 W) and 40% (291 W) = 276.5 W
    assert.equal(serverPowerW(legacy, 0.35), 276.5);
  });

  it("falls back to Fan-Barroso analytical formula (2u - u^1.4) when workloadCurveW is absent", () => {
    const customServer = { idlePowerW: 100, maxPowerW: 300 };
    const u = 0.5;
    const expected = 100 + 200 * (2 * u - u ** 1.4);
    assert.ok(Math.abs(serverPowerW(customServer, u) - expected) < 1e-9);
  });

  it("throws RangeError on out-of-bounds or non-finite utilization", () => {
    const legacy = datasets.hardware.servers[0];
    assert.throws(() => serverPowerW(legacy, -0.01), RangeError);
    assert.throws(() => serverPowerW(legacy, 1.01), RangeError);
    assert.throws(() => serverPowerW(legacy, Number.NaN), RangeError);
    assert.throws(() => serverPowerW(legacy, Number.POSITIVE_INFINITY), RangeError);
  });
});

describe("Module 1 — Power load & workload profile", () => {
  it("calculates baseline fleet load, daily and monthly energy correctly", () => {
    const res = calculateModule1(datasets, {
      serverId: "legacy-1u",
      utilization: 0.35,
      quantity: 20,
      hoursPerDay: 24,
      daysPerMonth: 30
    });
    // 276.5 W * 20 / 1000 = 5.53 kW
    assert.equal(res.instantPowerKw, 5.53);
    assert.equal(res.dailyEnergyKwh, 5.53 * 24);
    assert.equal(res.monthlyEnergyKwh, 5.53 * 24 * 30);
    assert.equal(res.curve.length, 11);
  });

  it("handles boundary values (u = 0, u = 1, 1 server, 0 hours)", () => {
    const resZero = calculateModule1(datasets, {
      serverId: "efficient-1u",
      utilization: 0,
      quantity: 1,
      hoursPerDay: 0,
      daysPerMonth: 1
    });
    assert.equal(resZero.instantPowerKw, 0.105);
    assert.equal(resZero.dailyEnergyKwh, 0);
    assert.equal(resZero.monthlyEnergyKwh, 0);
  });

  it("rejects invalid server ID and out-of-range inputs", () => {
    assert.throws(
      () => calculateModule1(datasets, { serverId: "unknown", utilization: 0.5, quantity: 1, hoursPerDay: 24, daysPerMonth: 30 }),
      /Select a valid server/
    );
    assert.throws(
      () => calculateModule1(datasets, { serverId: "legacy-1u", utilization: 0.5, quantity: 0, hoursPerDay: 24, daysPerMonth: 30 }),
      RangeError
    );
    assert.throws(
      () => calculateModule1(datasets, { serverId: "legacy-1u", utilization: 0.5, quantity: 10, hoursPerDay: 25, daysPerMonth: 30 }),
      RangeError
    );
  });
});

describe("Module 2 — Dynamic carbon estimator (Scope 2)", () => {
  it("computes location-based and market-based emissions and uncertainty interval", () => {
    const loc = calculateModule2(datasets, {
      energyKwh: 12000,
      pue: 1.5,
      scenarioId: "ua-2024",
      method: "location"
    });
    assert.equal(loc.emissionsKg, 5418);
    assert.equal(loc.uncertaintyKg, 1083.6);
    assert.equal(loc.comparison.length, 11);

    const mkt = calculateModule2(datasets, {
      energyKwh: 12000,
      pue: 1.5,
      scenarioId: "ua-2024",
      method: "market"
    });
    assert.equal(mkt.emissionsKg, 5148);
  });

  it("handles boundary PUE = 1.0 and energyKwh = 0", () => {
    const res = calculateModule2(datasets, {
      energyKwh: 0,
      pue: 1,
      scenarioId: "fr-2024",
      method: "location"
    });
    assert.equal(res.emissionsKg, 0);
    assert.equal(res.uncertaintyKg, 0);
  });

  it("rejects PUE < 1 or PUE > 10 and negative energy", () => {
    assert.throws(
      () => calculateModule2(datasets, { energyKwh: 1000, pue: 0.95, scenarioId: "ua-2024", method: "location" }),
      RangeError
    );
    assert.throws(
      () => calculateModule2(datasets, { energyKwh: -10, pue: 1.5, scenarioId: "ua-2024", method: "location" }),
      RangeError
    );
  });
});

describe("Module 3 — Efficiency & cooling optimizer", () => {
  it("isolates HVAC cooling load via coolingShareOfOverhead (0.75) and calculates savings", () => {
    const res = calculateModule3(datasets, {
      facilityPowerKw: 500,
      itPowerKw: 300,
      classId: "A1",
      currentTempC: 22,
      targetTempC: 25,
      scenarioId: "ua-2024",
      method: "location"
    });
    assert.ok(Math.abs(res.pue - 500 / 300) < 1e-9);
    assert.equal(res.overheadPowerKw, 200);
    assert.equal(res.coolingPowerKw, 150); // 75% of 200 kW
    assert.equal(res.savedPowerKw, 13.5); // 150 * 0.03 * 3
    assert.equal(res.monthlySavedKwh, 13.5 * 24 * DAYS_PER_MONTH);
    assert.equal(res.targetCompliant, true);
  });

  it("enforces ASHRAE TC 9.9 recommended (18-27 C) vs allowable ranges across A1-A4", () => {
    const a4Allowable = calculateModule3(datasets, {
      facilityPowerKw: 500,
      itPowerKw: 300,
      classId: "A4",
      currentTempC: 22,
      targetTempC: 40,
      scenarioId: "ua-2024",
      method: "location"
    });
    assert.equal(a4Allowable.targetCompliant, false); // outside 18-27 C recommended
    assert.equal(a4Allowable.targetAllowable, true);  // inside 5-45 C allowable

    const a1Outside = calculateModule3(datasets, {
      facilityPowerKw: 500,
      itPowerKw: 300,
      classId: "A1",
      currentTempC: 22,
      targetTempC: 35,
      scenarioId: "ua-2024",
      method: "location"
    });
    assert.equal(a1Outside.targetCompliant, false);
    assert.equal(a1Outside.targetAllowable, false);
  });

  it("handles boundary cases: targetTemp <= currentTemp and itPower === facilityPower", () => {
    const noIncrease = calculateModule3(datasets, {
      facilityPowerKw: 400,
      itPowerKw: 400,
      classId: "A1",
      currentTempC: 24,
      targetTempC: 20,
      scenarioId: "ua-2024",
      method: "location"
    });
    assert.equal(noIncrease.pue, 1);
    assert.equal(noIncrease.temperatureIncrease, 0);
    assert.equal(noIncrease.savedPowerKw, 0);
  });

  it("throws RangeError when IT power exceeds total facility power", () => {
    assert.throws(
      () => calculateModule3(datasets, {
        facilityPowerKw: 300,
        itPowerKw: 350,
        classId: "A1",
        currentTempC: 22,
        targetTempC: 25,
        scenarioId: "ua-2024",
        method: "location"
      }),
      /IT equipment power cannot exceed facility power/
    );
  });
});

describe("Module 4 — Hardware replacement balance & throughput normalization", () => {
  it("normalizes replacement utilization by maxSsjOps throughput ratio", () => {
    const res = calculateModule4(datasets, {
      oldServerId: "legacy-1u",      // maxSsjOps = 1,800,000
      newServerId: "efficient-1u",   // maxSsjOps = 4,500,000
      scenarioId: "ua-2024",
      method: "location",
      utilization: 0.6,
      hoursPerDay: 24,
      lifespanYears: 5
    });
    // 0.6 * (1.8e6 / 4.5e6) = 0.24
    assert.ok(Math.abs(res.effectiveNewUtilization - 0.24) < 1e-9);
    assert.equal(res.recommended, true);
    assert.ok(res.paybackYears < 5);
    assert.equal(res.timeline.length, 6); // Years 0..5
  });

  it("marks replacement NOT RECOMMENDED in low-carbon grid (France) where payback > lifespan", () => {
    const res = calculateModule4(datasets, {
      oldServerId: "legacy-1u",
      newServerId: "efficient-1u",
      scenarioId: "fr-2024", // 55 g CO2e/kWh
      method: "location",
      utilization: 0.6,
      hoursPerDay: 24,
      lifespanYears: 5
    });
    assert.equal(res.recommended, false);
    assert.ok(res.paybackYears > 5);
    assert.ok(res.netBalanceKg < 0);
  });

  it("returns Infinity payback when replacing with identical or higher-power server", () => {
    const res = calculateModule4(datasets, {
      oldServerId: "efficient-1u",
      newServerId: "gpu-node",
      scenarioId: "ua-2024",
      method: "location",
      utilization: 0.5,
      hoursPerDay: 24,
      lifespanYears: 5
    });
    assert.equal(res.paybackYears, Infinity);
    assert.equal(res.recommended, false);
  });
});

describe("Module 5 — Software Carbon Intensity per ISO/IEC 21031:2024", () => {
  it("enforces location-based grid intensity even if market method is passed", () => {
    const resLoc = calculateModule5(datasets, {
      energyKwh: 24000,
      requests: 10000000,
      serverId: "legacy-1u",
      quantity: 20,
      lifespanYears: 5,
      scenarioId: "ua-2024",
      method: "location",
      measures: ["consolidation", "gpu-cap", "idle-shutdown", "off-peak"]
    });
    const resMktAttempt = calculateModule5(datasets, {
      energyKwh: 24000,
      requests: 10000000,
      serverId: "legacy-1u",
      quantity: 20,
      lifespanYears: 5,
      scenarioId: "ua-2024",
      method: "market",
      measures: ["consolidation", "gpu-cap", "idle-shutdown", "off-peak"]
    });
    assert.equal(resLoc.method, "location");
    assert.equal(resMktAttempt.method, "location");
    assert.equal(resLoc.factor, 301);
    assert.equal(resMktAttempt.optimizedSciGPerRequest, resLoc.optimizedSciGPerRequest);
  });

  it("returns identical baseline and optimized SCI when no measures are selected", () => {
    const res = calculateModule5(datasets, {
      energyKwh: 24000,
      requests: 10000000,
      serverId: "legacy-1u",
      quantity: 20,
      lifespanYears: 5,
      scenarioId: "ua-2024",
      measures: []
    });
    assert.equal(res.savedEnergyKwh, 0);
    assert.equal(res.savedEmissionsKg, 0);
    assert.equal(res.baselineSciGPerRequest, res.optimizedSciGPerRequest);
    assert.equal(res.recommendations.length, 4);
  });

  it("rejects zero requests (division by zero guard)", () => {
    assert.throws(
      () => calculateModule5(datasets, {
        energyKwh: 24000,
        requests: 0,
        serverId: "legacy-1u",
        quantity: 20,
        lifespanYears: 5,
        scenarioId: "ua-2024",
        measures: []
      }),
      RangeError
    );
  });
});