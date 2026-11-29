import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeExporterDeepMath,
  computeFactoryDeepMath,
  computeSynergyScore,
} from './deepMath';

test('computeExporterDeepMath calculates full FOB margin waterfall, wastage cost, and risk-adjusted margin', () => {
  const result = computeExporterDeepMath({
    subcontractQty: 50000,
    buyerFobPerPcBdt: 310,
    cmRatePerPcBdt: 41.5,
    targetCmPerPcBdt: 40,
    fabricCostPerKgBdt: 680,
    consumptionKgPer1000Pcs: 200,
    wastagePct: 6,
    trimsPerPcBdt: 28,
    overheadAndLogisticsPerPcBdt: 24,
    defectRatePct: 1.7,
    onTimeHistoryPct: 96,
    airFreightRiskPenaltyBdt: 1200000,
  });

  assert.equal(result.grossRevenueBdt, 15500000);
  assert.equal(result.baseFabricKg, 10000);
  assert.equal(result.wastageFabricKg, 600);
  assert.equal(result.totalFabricKg, 10600);
  assert.equal(result.wastageCostBdt, 408000);
  assert.equal(result.subcontractCmCostBdt, 2075000);
  assert.equal(result.cmVarianceVsTargetBdt, 75000);
  assert.equal(result.expectedLatePenaltyBdt, 48000); // 4% * 1,200,000
  assert.ok(result.netMarginBdt > 0);
  assert.ok(result.breakEvenCmCeilingBdt > 41.5);
});

test('computeFactoryDeepMath calculates per-piece profit, diesel overhead, break-even floor, and payout cash-flow savings', () => {
  const result = computeFactoryDeepMath({
    orderQty: 50000,
    cmRatePerPcBdt: 41.5,
    sewingLines: 4,
    pcsPerLinePerHour: 120,
    shiftHoursPerDay: 10,
    directLaborPerPcBdt: 22,
    factoryOverheadPerPcBdt: 7.5,
    consumablesPerPcBdt: 3,
    dieselOutageHoursPerDay: 3,
    dieselCostPerHourBdt: 3200,
    fastPayoutDays: 8,
    slowPayoutDays: 24,
    annualWorkingCapitalRatePct: 14,
  });

  assert.equal(result.dailyOutputPcs, 4800);
  assert.equal(result.productionDaysRequired, 10.4);
  assert.equal(result.dieselCostPerPcBdt, 2); // (3 * 3200) / 4800
  assert.equal(result.totalUnitCostBdt, 34.5); // 22 + 7.5 + 3 + 2
  assert.equal(result.breakEvenCmFloorBdt, 34.5);
  assert.equal(result.netProfitPerPcBdt, 7);
  assert.equal(result.totalNetProfitBdt, 350000);
  assert.ok(result.workingCapitalSavedBdt > 0);
});

test('computeSynergyScore ranks high-repeat reliable partners above low-repeat slow partners', () => {
  const high = computeSynergyScore({
    repeatOrders: 8,
    onTimeOrPaymentPct: 96,
    qcOrDisputeScorePct: 98.4,
    avgResponseMinutes: 14,
  });
  const low = computeSynergyScore({
    repeatOrders: 1,
    onTimeOrPaymentPct: 74,
    qcOrDisputeScorePct: 90,
    avgResponseMinutes: 95,
  });

  assert.ok(high >= 90);
  assert.ok(high > low);
});
