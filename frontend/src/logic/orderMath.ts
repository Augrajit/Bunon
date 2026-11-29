export interface OfferEconomics {
  totalCostBdt: number;
  variancePerPcBdt: number;
  totalBudgetDeltaBdt: number;
  deadlineBufferDays: number;
  isOverTarget: boolean;
}

export interface QcEvaluation {
  totalDelivered: number;
  acceptedPieces: number;
  rejectedPieces: number;
  acceptanceRatePct: number;
  defectRatePct: number;
  shortagePct: number;
  withinAql: boolean;
  withinShortTolerance: boolean;
  overallPass: boolean;
  statusLabel: string;
}

export interface CounterOfferValidation {
  valid: boolean;
  errors: string[];
}

export function calculateSubcontractGap(
  totalOrderQty: number,
  ownLineCapacity: number
): number {
  return Math.max(0, totalOrderQty - ownLineCapacity);
}

export function calculateDaysBetween(
  earlierIsoDate: string,
  laterIsoDate: string
): number {
  const start = new Date(`${earlierIsoDate}T00:00:00Z`).getTime();
  const end = new Date(`${laterIsoDate}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) {
    return 0;
  }
  return Math.round((end - start) / (1000 * 60 * 60 * 24));
}

export function calculateOfferEconomics(
  unitPriceBdt: number,
  quantity: number,
  targetCmPriceBdt: number,
  deliveryDateIso: string,
  buyerDeadlineIso: string
): OfferEconomics {
  const totalCostBdt = Math.round(unitPriceBdt * quantity * 100) / 100;
  const variancePerPcBdt = Math.round((unitPriceBdt - targetCmPriceBdt) * 100) / 100;
  const totalBudgetDeltaBdt = Math.round(variancePerPcBdt * quantity * 100) / 100;
  const deadlineBufferDays = calculateDaysBetween(deliveryDateIso, buyerDeadlineIso);

  return {
    totalCostBdt,
    variancePerPcBdt,
    totalBudgetDeltaBdt,
    deadlineBufferDays,
    isOverTarget: variancePerPcBdt > 0,
  };
}

export function evaluateQcTolerance(params: {
  totalDelivered: number;
  acceptedPieces: number;
  contractedQty: number;
  aqlMaxDefectPct: number;
  shortTolerancePct: number;
}): QcEvaluation {
  const totalDelivered = Math.max(0, Math.round(params.totalDelivered));
  const acceptedPieces = Math.min(
    totalDelivered,
    Math.max(0, Math.round(params.acceptedPieces))
  );
  const rejectedPieces = Math.max(0, totalDelivered - acceptedPieces);

  const acceptanceRatePct =
    totalDelivered > 0
      ? Math.round((acceptedPieces / totalDelivered) * 1000) / 10
      : 0;
  const defectRatePct =
    totalDelivered > 0
      ? Math.round((rejectedPieces / totalDelivered) * 1000) / 10
      : 0;

  const shortageQty = Math.max(0, params.contractedQty - acceptedPieces);
  const shortagePct =
    params.contractedQty > 0
      ? Math.round((shortageQty / params.contractedQty) * 1000) / 10
      : 0;

  const withinAql = totalDelivered > 0 && defectRatePct <= params.aqlMaxDefectPct;
  const withinShortTolerance =
    totalDelivered > 0 && shortagePct <= params.shortTolerancePct;
  const overallPass = withinAql && withinShortTolerance;

  let statusLabel = 'PASS — Within Buyer Tolerance';
  if (totalDelivered === 0) {
    statusLabel = 'AWAITING RECEIVING COUNT';
  } else if (!withinAql && !withinShortTolerance) {
    statusLabel = 'HOLD — Exceeds AQL 2.5 & Short Tolerance';
  } else if (!withinAql) {
    statusLabel = 'HOLD — Defect Rate Exceeds AQL 2.5';
  } else if (!withinShortTolerance) {
    statusLabel = 'HOLD — Accepted Volume Outside ±3% Tolerance';
  }

  return {
    totalDelivered,
    acceptedPieces,
    rejectedPieces,
    acceptanceRatePct,
    defectRatePct,
    shortagePct,
    withinAql,
    withinShortTolerance,
    overallPass,
    statusLabel,
  };
}

export function computeUpdatedSubcontractorScore(params: {
  priorOrders: number;
  priorOnTimePct: number;
  priorQcPassPct: number;
  newOrderQcPassPct: number;
  deliveredOnTime: boolean;
  externalFaultExempt: boolean;
}): {
  verifiedOrdersCompleted: number;
  onTimeDeliveryPct: number;
  qcPassRatePct: number;
} {
  const nextOrders = params.priorOrders + 1;
  const countedAsOnTime = params.deliveredOnTime || params.externalFaultExempt;

  const priorOnTimeCount = (params.priorOnTimePct / 100) * params.priorOrders;
  const nextOnTimePct = Math.round(
    ((priorOnTimeCount + (countedAsOnTime ? 1 : 0)) / nextOrders) * 100
  );

  const nextQcPassPct =
    Math.round(
      (((params.priorQcPassPct * params.priorOrders) + params.newOrderQcPassPct) /
        nextOrders) *
        10
    ) / 10;

  return {
    verifiedOrdersCompleted: nextOrders,
    onTimeDeliveryPct: Math.min(100, Math.max(0, nextOnTimePct)),
    qcPassRatePct: Math.min(100, Math.max(0, nextQcPassPct)),
  };
}

export function validateCounterOffer(params: {
  unitPriceBdt: number;
  quantity: number;
  deliveryDate: string;
  message: string;
}): CounterOfferValidation {
  const errors: string[] = [];
  if (!Number.isFinite(params.unitPriceBdt) || params.unitPriceBdt < 20 || params.unitPriceBdt > 120) {
    errors.push('Unit CM price must be between ৳20 and ৳120 per piece.');
  }
  if (!Number.isFinite(params.quantity) || params.quantity < 1000 || params.quantity > 150000) {
    errors.push('Quantity must be between 1,000 and 150,000 pieces.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.deliveryDate)) {
    errors.push('Please select a valid target delivery date.');
  }
  if (!params.message.trim()) {
    errors.push('Add a short Bangla, Banglish, or English note before sending.');
  }
  return {
    valid: errors.length === 0,
    errors,
  };
}

export interface FabricAllocationEvaluation {
  baseRequiredKg: number;
  wastageKg: number;
  totalRequiredKg: number;
  dispatchedKg: number;
  deltaKg: number;
  coveragePct: number;
  estimatedYieldPcs: number;
  isSufficient: boolean;
  shortfallRiskAlarm: string | null;
}

export function evaluateFabricAllocation(params: {
  contractedQty: number;
  consumptionKgPer1000Pcs: number;
  wastagePct: number;
  dispatchedKg: number;
}): FabricAllocationEvaluation {
  const contractedQty = Math.max(0, Math.round(params.contractedQty));
  const consumption = Math.max(1, params.consumptionKgPer1000Pcs);
  const wastagePct = Math.max(0, params.wastagePct);
  const dispatchedKg = Math.max(0, Math.round(params.dispatchedKg));

  const baseRequiredKg = Math.round((contractedQty / 1000) * consumption);
  const wastageKg = Math.round(baseRequiredKg * (wastagePct / 100));
  const totalRequiredKg = baseRequiredKg + wastageKg;
  const deltaKg = dispatchedKg - totalRequiredKg;
  const coveragePct =
    totalRequiredKg > 0
      ? Math.round((dispatchedKg / totalRequiredKg) * 1000) / 10
      : 100;

  const effectiveConsumptionPerPc = (consumption * (1 + wastagePct / 100)) / 1000;
  const estimatedYieldPcs =
    effectiveConsumptionPerPc > 0
      ? Math.floor(dispatchedKg / effectiveConsumptionPerPc)
      : 0;

  const isSufficient = dispatchedKg >= totalRequiredKg;
  const shortfallRiskAlarm = isSufficient
    ? null
    : `FABRIC SHORTFALL RISK · Short by ${Math.abs(deltaKg).toLocaleString('en-US')} kg (~${Math.max(0, contractedQty - estimatedYieldPcs).toLocaleString('en-US')} pcs short of cutting target)`;

  return {
    baseRequiredKg,
    wastageKg,
    totalRequiredKg,
    dispatchedKg,
    deltaKg,
    coveragePct,
    estimatedYieldPcs,
    isSufficient,
    shortfallRiskAlarm,
  };
}

export function validateFabricHandover(params: {
  fabricSpec: string;
  dispatchedKg: number;
  totalRolls: number;
  sizeRatio: string;
  dispatchDate: string;
}): CounterOfferValidation {
  const errors: string[] = [];
  if (!params.fabricSpec.trim()) {
    errors.push('Specify the main fabric composition and GSM.');
  }
  if (!Number.isFinite(params.dispatchedKg) || params.dispatchedKg <= 0) {
    errors.push('Enter a valid total fabric amount in kg.');
  }
  if (!Number.isFinite(params.totalRolls) || params.totalRolls <= 0) {
    errors.push('Enter the number of fabric rolls being dispatched.');
  }
  if (!params.sizeRatio.trim()) {
    errors.push('Include the size ratio breakdown (e.g. S:15% / M:30% / L:30% / XL:25%).');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.dispatchDate)) {
    errors.push('Select a valid fabric dispatch date.');
  }
  return {
    valid: errors.length === 0,
    errors,
  };
}

export function formatBdt(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const absVal = Math.abs(amount);
  const formatted = Number.isInteger(absVal)
    ? absVal.toLocaleString('en-IN')
    : absVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${sign}৳${formatted}`;
}

export function formatUnitPrice(priceBdt: number): string {
  return Number.isInteger(priceBdt)
    ? `৳${priceBdt}`
    : `৳${priceBdt.toFixed(2)}`;
}

export function formatShortDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    return isoDate;
  }
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
