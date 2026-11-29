import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSubcontractGap,
  calculateOfferEconomics,
  evaluateQcTolerance,
  computeUpdatedSubcontractorScore,
  validateCounterOffer,
  evaluateFabricAllocation,
  validateFabricHandover,
  formatBdt,
  formatUnitPrice,
} from './orderMath';

test('calculateSubcontractGap computes 50,000 gap for 150,000 order with 100,000 own capacity', () => {
  assert.equal(calculateSubcontractGap(150000, 100000), 50000);
  assert.equal(calculateSubcontractGap(80000, 100000), 0);
});

test('calculateOfferEconomics computes budget delta and deadline buffer deterministically', () => {
  const meghna = calculateOfferEconomics(43, 50000, 40, '2026-12-20', '2026-12-24');
  assert.equal(meghna.totalCostBdt, 2150000);
  assert.equal(meghna.variancePerPcBdt, 3);
  assert.equal(meghna.totalBudgetDeltaBdt, 150000);
  assert.equal(meghna.deadlineBufferDays, 4);
  assert.equal(meghna.isOverTarget, true);

  const ashulia = calculateOfferEconomics(39.5, 50000, 40, '2026-12-22', '2026-12-24');
  assert.equal(ashulia.variancePerPcBdt, -0.5);
  assert.equal(ashulia.totalBudgetDeltaBdt, -25000);
  assert.equal(ashulia.deadlineBufferDays, 2);
  assert.equal(ashulia.isOverTarget, false);

  const narayanganj = calculateOfferEconomics(37, 50000, 40, '2026-12-24', '2026-12-24');
  assert.equal(narayanganj.deadlineBufferDays, 0);
});

test('evaluateQcTolerance passes default 49,150 / 50,000 receiving against AQL 2.5 and ±3% tolerance', () => {
  const result = evaluateQcTolerance({
    totalDelivered: 50000,
    acceptedPieces: 49150,
    contractedQty: 50000,
    aqlMaxDefectPct: 2.5,
    shortTolerancePct: 3,
  });

  assert.equal(result.rejectedPieces, 850);
  assert.equal(result.acceptanceRatePct, 98.3);
  assert.equal(result.defectRatePct, 1.7);
  assert.equal(result.shortagePct, 1.7);
  assert.equal(result.withinAql, true);
  assert.equal(result.withinShortTolerance, true);
  assert.equal(result.overallPass, true);
  assert.equal(result.statusLabel, 'PASS — Within Buyer Tolerance');
});

test('evaluateQcTolerance flags HOLD when defect rate exceeds AQL 2.5 or shortage exceeds 3%', () => {
  const highDefect = evaluateQcTolerance({
    totalDelivered: 50000,
    acceptedPieces: 48400,
    contractedQty: 50000,
    aqlMaxDefectPct: 2.5,
    shortTolerancePct: 3,
  });

  assert.equal(highDefect.defectRatePct, 3.2);
  assert.equal(highDefect.withinAql, false);
  assert.equal(highDefect.withinShortTolerance, false);
  assert.equal(highDefect.overallPass, false);
});

test('computeUpdatedSubcontractorScore protects factory on-time rate when external power fault is exempt', () => {
  const protectedScore = computeUpdatedSubcontractorScore({
    priorOrders: 24,
    priorOnTimePct: 96,
    priorQcPassPct: 98.4,
    newOrderQcPassPct: 98.3,
    deliveredOnTime: false,
    externalFaultExempt: true,
  });

  assert.equal(protectedScore.verifiedOrdersCompleted, 25);
  assert.equal(protectedScore.onTimeDeliveryPct, 96);
  assert.equal(protectedScore.qcPassRatePct, 98.4);
});

test('validateCounterOffer rejects empty messages and out-of-range prices', () => {
  const bad = validateCounterOffer({
    unitPriceBdt: 10,
    quantity: 50000,
    deliveryDate: '2026-12-21',
    message: '   ',
  });
  assert.equal(bad.valid, false);
  assert.equal(bad.errors.length, 2);

  const ok = validateCounterOffer({
    unitPriceBdt: 41,
    quantity: 50000,
    deliveryDate: '2026-12-21',
    message: 'Vai, ৳41/pc hole aajke lock korbo.',
  });
  assert.equal(ok.valid, true);
});

test('formatBdt and formatUnitPrice format Taka amounts cleanly', () => {
  assert.equal(formatBdt(100000), '৳1,00,000');
  assert.equal(formatBdt(-25000), '-৳25,000');
  assert.equal(formatBdt(39.5), '৳39.50');
  assert.equal(formatUnitPrice(43), '৳43');
  assert.equal(formatUnitPrice(41.5), '৳41.50');
  assert.equal(formatUnitPrice(39.5), '৳39.50');
});

test('evaluateFabricAllocation calculates required kg with wastage and flags shortfall risk', () => {
  const sufficient = evaluateFabricAllocation({
    contractedQty: 50000,
    consumptionKgPer1000Pcs: 200,
    wastagePct: 6,
    dispatchedKg: 10800,
  });
  assert.equal(sufficient.baseRequiredKg, 10000);
  assert.equal(sufficient.wastageKg, 600);
  assert.equal(sufficient.totalRequiredKg, 10600);
  assert.equal(sufficient.deltaKg, 200);
  assert.equal(sufficient.isSufficient, true);
  assert.equal(sufficient.shortfallRiskAlarm, null);

  const shortfall = evaluateFabricAllocation({
    contractedQty: 50000,
    consumptionKgPer1000Pcs: 200,
    wastagePct: 6,
    dispatchedKg: 9500,
  });
  assert.equal(shortfall.isSufficient, false);
  assert.equal(shortfall.deltaKg, -1100);
  assert.ok(shortfall.shortfallRiskAlarm?.includes('1,100 kg'));
});

test('validateFabricHandover rejects missing fabric amount, rolls, or size ratio', () => {
  const bad = validateFabricHandover({
    fabricSpec: '',
    dispatchedKg: 0,
    totalRolls: 0,
    sizeRatio: '  ',
    dispatchDate: 'invalid',
  });
  assert.equal(bad.valid, false);
  assert.equal(bad.errors.length, 5);

  const ok = validateFabricHandover({
    fabricSpec: '100% Combed Cotton Single Jersey · 180 GSM',
    dispatchedKg: 10800,
    totalRolls: 450,
    sizeRatio: 'S:15% / M:30% / L:30% / XL:18% / XXL:7%',
    dispatchDate: '2026-12-01',
  });
  assert.equal(ok.valid, true);
});
