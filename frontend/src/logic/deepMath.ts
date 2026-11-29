export interface ExporterDeepMathInput {
  subcontractQty: number;
  buyerFobPerPcBdt: number;
  cmRatePerPcBdt: number;
  targetCmPerPcBdt: number;
  fabricCostPerKgBdt: number;
  consumptionKgPer1000Pcs: number;
  wastagePct: number;
  trimsPerPcBdt: number;
  overheadAndLogisticsPerPcBdt: number;
  defectRatePct: number;
  onTimeHistoryPct: number;
  airFreightRiskPenaltyBdt: number;
}

export interface ExporterDeepMathResult {
  grossRevenueBdt: number;
  baseFabricKg: number;
  wastageFabricKg: number;
  totalFabricKg: number;
  totalFabricCostBdt: number;
  wastageCostBdt: number;
  subcontractCmCostBdt: number;
  cmVarianceVsTargetBdt: number;
  trimsAndLogisticsCostBdt: number;
  defectReworkLossBdt: number;
  expectedLatePenaltyBdt: number;
  totalDirectCostBdt: number;
  netMarginBdt: number;
  netMarginPct: number;
  netMarginPerPcBdt: number;
  riskAdjustedNetMarginBdt: number;
  riskAdjustedCostPerPcBdt: number;
  breakEvenCmCeilingBdt: number;
}

export function computeExporterDeepMath(
  input: ExporterDeepMathInput
): ExporterDeepMathResult {
  const qty = Math.max(1, Math.round(input.subcontractQty));
  const grossRevenueBdt = Math.round(qty * input.buyerFobPerPcBdt);

  const baseFabricKg = Math.round((qty / 1000) * input.consumptionKgPer1000Pcs);
  const wastageFabricKg = Math.round(baseFabricKg * (Math.max(0, input.wastagePct) / 100));
  const totalFabricKg = baseFabricKg + wastageFabricKg;

  const totalFabricCostBdt = Math.round(totalFabricKg * input.fabricCostPerKgBdt);
  const wastageCostBdt = Math.round(wastageFabricKg * input.fabricCostPerKgBdt);

  const subcontractCmCostBdt = Math.round(qty * input.cmRatePerPcBdt);
  const cmVarianceVsTargetBdt = Math.round(
    qty * (input.cmRatePerPcBdt - input.targetCmPerPcBdt)
  );
  const trimsAndLogisticsCostBdt = Math.round(
    qty * (input.trimsPerPcBdt + input.overheadAndLogisticsPerPcBdt)
  );

  // Rejected pieces lose fabric + trims value (CM isn't paid on rejected pcs beyond tolerance)
  const rejectedPcs = Math.round(qty * (Math.max(0, input.defectRatePct) / 100));
  const materialLossPerRejectedPc =
    (totalFabricCostBdt / qty) + input.trimsPerPcBdt;
  const defectReworkLossBdt = Math.round(rejectedPcs * materialLossPerRejectedPc);

  const lateProbability = Math.max(0, Math.min(1, (100 - input.onTimeHistoryPct) / 100));
  const expectedLatePenaltyBdt = Math.round(
    lateProbability * Math.max(0, input.airFreightRiskPenaltyBdt)
  );

  const totalDirectCostBdt =
    totalFabricCostBdt +
    subcontractCmCostBdt +
    trimsAndLogisticsCostBdt +
    defectReworkLossBdt;

  const netMarginBdt = grossRevenueBdt - totalDirectCostBdt;
  const netMarginPct =
    grossRevenueBdt > 0
      ? Math.round((netMarginBdt / grossRevenueBdt) * 1000) / 10
      : 0;
  const netMarginPerPcBdt = Math.round((netMarginBdt / qty) * 100) / 100;

  const riskAdjustedNetMarginBdt = netMarginBdt - expectedLatePenaltyBdt;
  const riskAdjustedCostPerPcBdt =
    Math.round(((totalDirectCostBdt + expectedLatePenaltyBdt) / qty) * 100) / 100;

  // Maximum CM rate per pc before net margin drops to zero
  const nonCmCostPerPc =
    (totalFabricCostBdt + trimsAndLogisticsCostBdt + defectReworkLossBdt) / qty;
  const breakEvenCmCeilingBdt =
    Math.round(Math.max(0, input.buyerFobPerPcBdt - nonCmCostPerPc) * 100) / 100;

  return {
    grossRevenueBdt,
    baseFabricKg,
    wastageFabricKg,
    totalFabricKg,
    totalFabricCostBdt,
    wastageCostBdt,
    subcontractCmCostBdt,
    cmVarianceVsTargetBdt,
    trimsAndLogisticsCostBdt,
    defectReworkLossBdt,
    expectedLatePenaltyBdt,
    totalDirectCostBdt,
    netMarginBdt,
    netMarginPct,
    netMarginPerPcBdt,
    riskAdjustedNetMarginBdt,
    riskAdjustedCostPerPcBdt,
    breakEvenCmCeilingBdt,
  };
}

export interface FactoryDeepMathInput {
  orderQty: number;
  cmRatePerPcBdt: number;
  sewingLines: number;
  pcsPerLinePerHour: number;
  shiftHoursPerDay: number;
  directLaborPerPcBdt: number;
  factoryOverheadPerPcBdt: number;
  consumablesPerPcBdt: number;
  dieselOutageHoursPerDay: number;
  dieselCostPerHourBdt: number;
  fastPayoutDays: number;
  slowPayoutDays: number;
  annualWorkingCapitalRatePct: number;
}

export interface FactoryDeepMathResult {
  dailyOutputPcs: number;
  productionDaysRequired: number;
  dieselCostPerPcBdt: number;
  totalUnitCostBdt: number;
  breakEvenCmFloorBdt: number;
  netProfitPerPcBdt: number;
  netProfitMarginPct: number;
  grossCmRevenueBdt: number;
  totalRunCostBdt: number;
  totalNetProfitBdt: number;
  overtimeHoursToRecoverOneDay: number;
  fastPayoutFinancingCostBdt: number;
  slowPayoutFinancingCostBdt: number;
  workingCapitalSavedBdt: number;
}

export function computeFactoryDeepMath(
  input: FactoryDeepMathInput
): FactoryDeepMathResult {
  const qty = Math.max(1, Math.round(input.orderQty));
  const lines = Math.max(1, Math.round(input.sewingLines));
  const pcsPerLinePerHour = Math.max(10, input.pcsPerLinePerHour);
  const shiftHours = Math.max(4, input.shiftHoursPerDay);

  const dailyOutputPcs = Math.round(lines * pcsPerLinePerHour * shiftHours);
  const productionDaysRequired =
    Math.round((qty / Math.max(1, dailyOutputPcs)) * 10) / 10;

  const dailyDieselCostBdt =
    Math.max(0, input.dieselOutageHoursPerDay) * Math.max(0, input.dieselCostPerHourBdt);
  const dieselCostPerPcBdt =
    Math.round((dailyDieselCostBdt / Math.max(1, dailyOutputPcs)) * 100) / 100;

  const totalUnitCostBdt =
    Math.round(
      (input.directLaborPerPcBdt +
        input.factoryOverheadPerPcBdt +
        input.consumablesPerPcBdt +
        dieselCostPerPcBdt) *
        100
    ) / 100;

  const breakEvenCmFloorBdt = totalUnitCostBdt;
  const netProfitPerPcBdt =
    Math.round((input.cmRatePerPcBdt - totalUnitCostBdt) * 100) / 100;
  const netProfitMarginPct =
    input.cmRatePerPcBdt > 0
      ? Math.round((netProfitPerPcBdt / input.cmRatePerPcBdt) * 1000) / 10
      : 0;

  const grossCmRevenueBdt = Math.round(qty * input.cmRatePerPcBdt);
  const totalRunCostBdt = Math.round(qty * totalUnitCostBdt);
  const totalNetProfitBdt = grossCmRevenueBdt - totalRunCostBdt;

  // Recovering 1 lost production day across remaining lines
  const hourlyFleetOutput = lines * pcsPerLinePerHour;
  const overtimeHoursToRecoverOneDay =
    Math.round((dailyOutputPcs / Math.max(1, hourlyFleetOutput)) * 10) / 10;

  // Working capital carrying cost of delayed CM settlement
  const dailyRate = Math.max(0, input.annualWorkingCapitalRatePct) / 100 / 365;
  const fastPayoutFinancingCostBdt = Math.round(
    grossCmRevenueBdt * dailyRate * Math.max(0, input.fastPayoutDays)
  );
  const slowPayoutFinancingCostBdt = Math.round(
    grossCmRevenueBdt * dailyRate * Math.max(0, input.slowPayoutDays)
  );
  const workingCapitalSavedBdt = Math.max(
    0,
    slowPayoutFinancingCostBdt - fastPayoutFinancingCostBdt
  );

  return {
    dailyOutputPcs,
    productionDaysRequired,
    dieselCostPerPcBdt,
    totalUnitCostBdt,
    breakEvenCmFloorBdt,
    netProfitPerPcBdt,
    netProfitMarginPct,
    grossCmRevenueBdt,
    totalRunCostBdt,
    totalNetProfitBdt,
    overtimeHoursToRecoverOneDay,
    fastPayoutFinancingCostBdt,
    slowPayoutFinancingCostBdt,
    workingCapitalSavedBdt,
  };
}

export function computeSynergyScore(params: {
  repeatOrders: number;
  onTimeOrPaymentPct: number;
  qcOrDisputeScorePct: number;
  avgResponseMinutes: number;
}): number {
  const repeatWeight = Math.min(25, params.repeatOrders * 3.5);
  const reliabilityWeight = (Math.min(100, Math.max(0, params.onTimeOrPaymentPct)) / 100) * 35;
  const qualityWeight = (Math.min(100, Math.max(0, params.qcOrDisputeScorePct)) / 100) * 25;
  const speedRatio = Math.max(0, Math.min(1, 1 - (params.avgResponseMinutes - 10) / 120));
  const speedWeight = speedRatio * 15;

  return Math.min(99, Math.max(40, Math.round(repeatWeight + reliabilityWeight + qualityWeight + speedWeight)));
}
