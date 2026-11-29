import React, { useMemo, useState } from 'react';
import {
  Calculator,
  TrendingUp,
  ShieldAlert,
  Gauge,
  Zap,
  Coins,
  Scale,
  ArrowLeft,
  CheckCircle2,
} from 'lucide-react';
import type { ActiveOrderProject } from '../types/bunon';
import { computeExporterDeepMath, computeFactoryDeepMath } from '../logic/deepMath';
import { formatBdt, formatUnitPrice } from '../logic/orderMath';

interface ExporterDeepMathProps {
  mode: 'exporter';
  order: ActiveOrderProject;
  onBackToTimeline?: () => void;
}

interface FactoryDeepMathProps {
  mode: 'factory';
  orderQty: number;
  initialCmRate: number;
  sewingLines: number;
  factoryName: string;
}

type DeepMathAnalysisProps = ExporterDeepMathProps | FactoryDeepMathProps;

export const DeepMathAnalysis: React.FC<DeepMathAnalysisProps> = (props) => {
  if (props.mode === 'factory') {
    return <FactoryMathPanel {...props} />;
  }
  return <ExporterMathPanel {...props} />;
};

const ExporterMathPanel: React.FC<ExporterDeepMathProps> = ({
  order,
  onBackToTimeline,
}) => {
  const locked = order.candidates.find((c) => c.id === order.lockedFactoryId) || order.candidates[0];
  const baseFob = order.targetCmPriceBdt >= 85 ? 690 : order.targetCmPriceBdt >= 55 ? 430 : 310;
  const fabricPricePerKg = order.fabricHandover.gsm >= 280 ? 740 : 680;
  const airFreightPenalty = Math.round(order.subcontractNeed * 24);

  const [simCmRate, setSimCmRate] = useState<number>(locked.offeredPriceBdt);
  const [simWastagePct, setSimWastagePct] = useState<number>(order.fabricHandover.wastagePct);
  const [simDefectPct, setSimDefectPct] = useState<number>(1.7);

  const exporterMath = useMemo(
    () =>
      computeExporterDeepMath({
        subcontractQty: order.subcontractNeed,
        buyerFobPerPcBdt: baseFob,
        cmRatePerPcBdt: simCmRate,
        targetCmPerPcBdt: order.targetCmPriceBdt,
        fabricCostPerKgBdt: fabricPricePerKg,
        consumptionKgPer1000Pcs: order.fabricHandover.consumptionKgPer1000Pcs,
        wastagePct: simWastagePct,
        trimsPerPcBdt: order.targetCmPriceBdt >= 85 ? 52 : 28,
        overheadAndLogisticsPerPcBdt: 24,
        defectRatePct: simDefectPct,
        onTimeHistoryPct: locked.onTimeRatePct,
        airFreightRiskPenaltyBdt: airFreightPenalty,
      }),
    [
      order,
      baseFob,
      simCmRate,
      fabricPricePerKg,
      simWastagePct,
      simDefectPct,
      locked.onTimeRatePct,
      airFreightPenalty,
    ]
  );

  const candidateMatrix = useMemo(() => {
    return order.candidates.map((cand) => {
      const m = computeExporterDeepMath({
        subcontractQty: order.subcontractNeed,
        buyerFobPerPcBdt: baseFob,
        cmRatePerPcBdt: cand.offeredPriceBdt,
        targetCmPerPcBdt: order.targetCmPriceBdt,
        fabricCostPerKgBdt: fabricPricePerKg,
        consumptionKgPer1000Pcs: order.fabricHandover.consumptionKgPer1000Pcs,
        wastagePct: simWastagePct,
        trimsPerPcBdt: order.targetCmPriceBdt >= 85 ? 52 : 28,
        overheadAndLogisticsPerPcBdt: 24,
        defectRatePct: Number((100 - cand.qcPassRatePct).toFixed(1)),
        onTimeHistoryPct: cand.onTimeRatePct,
        airFreightRiskPenaltyBdt: airFreightPenalty,
      });
      return { cand, math: m };
    });
  }, [order, baseFob, fabricPricePerKg, simWastagePct, airFreightPenalty]);

  const bestRiskAdjusted = [...candidateMatrix].sort(
    (a, b) => b.math.riskAdjustedNetMarginBdt - a.math.riskAdjustedNetMarginBdt
  )[0];

  const costBars = [
    { label: 'Main Fabric + Wastage', amount: exporterMath.totalFabricCostBdt, color: 'bg-[#3F4D32]' },
    { label: 'Subcontract CM Bill', amount: exporterMath.subcontractCmCostBdt, color: 'bg-[#B76E50]' },
    { label: 'Trims, Labels & Logistics', amount: exporterMath.trimsAndLogisticsCostBdt, color: 'bg-[#6D805B]' },
    { label: 'Defect Material Loss', amount: exporterMath.defectReworkLossBdt, color: 'bg-[#B91C1C]' },
  ];

  const isNegativeMargin = exporterMath.netMarginBdt < 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#F5EFE4]/80">
            Exporter Deep Math Analysis · #{order.orderCode} · {order.shortName}
          </p>
          <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-semibold text-[#F5EFE4] tracking-tight">
            Unit Economics, Wastage Sensitivity &amp; Risk-Adjusted Margin
          </h2>
          <p className="mt-1.5 text-sm text-[#F5EFE4]/85 max-w-2xl">
            Deterministic FOB-to-CM waterfall, cutting wastage cost math, and probability-weighted late-shipment exposure across every candidate factory.
          </p>
        </div>

        {onBackToTimeline && (
          <button
            type="button"
            onClick={onBackToTimeline}
            className="inline-flex items-center gap-2 rounded-xl bg-[#E5D9C3] hover:bg-[#EFE6D5] text-[#242D1C] px-4 py-2.5 text-xs font-bold shadow-xs transition-colors shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#8A4B32]" aria-hidden="true" />
            <span>Return to Order Timeline</span>
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#242D1C]/65">
            Gross FOB Revenue ({order.subcontractNeed.toLocaleString('en-US')} pcs)
          </p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums">
            {formatBdt(exporterMath.grossRevenueBdt)}
          </p>
          <p className="text-xs text-[#242D1C]/70 mt-0.5">
            Buyer FOB ৳{baseFob}/pc
          </p>
        </div>

        <div
          className={`rounded-2xl border p-4 shadow-xs ${
            isNegativeMargin
              ? 'bg-[#FEF2F2] border-[#DC2626] text-[#991B1B]'
              : 'bg-[#E5D9C3] border-[#CBBBA0] text-[#242D1C]'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wide opacity-70">
            Net Contribution Margin
          </p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums">
            {formatBdt(exporterMath.netMarginBdt)}
          </p>
          <p className="text-xs opacity-75 mt-0.5">
            {exporterMath.netMarginPct}% ({formatUnitPrice(exporterMath.netMarginPerPcBdt)}/pc)
          </p>
        </div>

        <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#242D1C]/65">
            Fabric Wastage Cost ({simWastagePct}%)
          </p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#8A4B32] tabular-nums">
            {formatBdt(exporterMath.wastageCostBdt)}
          </p>
          <p className="text-xs text-[#242D1C]/70 mt-0.5">
            {exporterMath.wastageFabricKg.toLocaleString('en-US')} kg scrap @ ৳{fabricPricePerKg}/kg
          </p>
        </div>

        <div className="rounded-2xl bg-[#3F4D32] text-[#F5EFE4] border border-[#E5D9C3]/25 p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#E5D9C3]/80">
            Break-Even CM Ceiling
          </p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#E5D9C3] tabular-nums">
            {formatUnitPrice(exporterMath.breakEvenCmCeilingBdt)}/pc
          </p>
          <p className="text-xs text-[#F5EFE4]/75 mt-0.5">
            Max CM before zero margin
          </p>
        </div>
      </div>

      {/* Interactive Sliders + Margin Waterfall */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section
          aria-label="Exporter What-If Sensitivity Controls"
          className="lg:col-span-5 rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 sm:p-6 space-y-5 shadow-xs"
        >
          <div className="flex items-center gap-2.5 pb-3 border-b border-[#CBBBA0]">
            <Calculator className="w-5 h-5 text-[#8A4B32]" aria-hidden="true" />
            <div>
              <h3 className="font-editorial text-xl font-semibold">
                Live “What-If” Cost Sensitivity
              </h3>
              <p className="text-xs text-[#242D1C]/75">
                Slide CM rate, cutting wastage, or defect rate to stress-test profit instantly.
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-xs font-bold mb-1.5">
                <label htmlFor="exp-sim-cm">Negotiated CM Rate (৳/pc)</label>
                <span className="font-mono text-[#8A4B32] tabular-nums">
                  {formatUnitPrice(simCmRate)}/pc (Target ৳{order.targetCmPriceBdt})
                </span>
              </div>
              <input
                id="exp-sim-cm"
                type="range"
                min={Math.max(25, order.targetCmPriceBdt - 12)}
                max={order.targetCmPriceBdt + 20}
                step={0.5}
                value={simCmRate}
                onChange={(e) => setSimCmRate(Number(e.target.value))}
                className="w-full accent-[#B76E50] cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-bold mb-1.5">
                <label htmlFor="exp-sim-wastage">Fabric Cutting Wastage (%)</label>
                <span className="font-mono text-[#8A4B32] tabular-nums">
                  {simWastagePct.toFixed(1)}% ({exporterMath.totalFabricKg.toLocaleString('en-US')} kg total)
                </span>
              </div>
              <input
                id="exp-sim-wastage"
                type="range"
                min={3}
                max={12}
                step={0.5}
                value={simWastagePct}
                onChange={(e) => setSimWastagePct(Number(e.target.value))}
                className="w-full accent-[#B76E50] cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-bold mb-1.5">
                <label htmlFor="exp-sim-defect">Gate QC Defect Rate (% vs AQL {order.aqlMaxDefectPct}%)</label>
                <span
                  className={`font-mono tabular-nums ${
                    simDefectPct > order.aqlMaxDefectPct ? 'text-[#B91C1C]' : 'text-[#242D1C]'
                  }`}
                >
                  {simDefectPct.toFixed(1)}% ({formatBdt(exporterMath.defectReworkLossBdt)} loss)
                </span>
              </div>
              <input
                id="exp-sim-defect"
                type="range"
                min={0.5}
                max={6}
                step={0.1}
                value={simDefectPct}
                onChange={(e) => setSimDefectPct(Number(e.target.value))}
                className="w-full accent-[#B76E50] cursor-pointer"
              />
            </div>
          </div>

          {simDefectPct > order.aqlMaxDefectPct && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626] p-3 text-xs text-[#991B1B] flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" aria-hidden="true" />
              <span>
                <strong>AQL {order.aqlMaxDefectPct}% BREACH:</strong> Defect rate of {simDefectPct.toFixed(1)}% triggers buyer re-inspection hold and burns {formatBdt(exporterMath.defectReworkLossBdt)} in wasted fabric &amp; trims.
              </span>
            </div>
          )}

          <div className="rounded-xl bg-[#3F4D32] text-[#F5EFE4] p-4 space-y-2 text-xs">
            <p className="font-semibold text-[#E5D9C3]">Key Formula Snapshot</p>
            <p className="font-mono text-[11px] text-[#F5EFE4]/85 leading-relaxed">
              E[Risk-Adjusted Margin] = FOB − (Fabric + Wastage + CM + Trims + DefectLoss) − P(Late) × AirFreightPenalty
            </p>
            <div className="flex justify-between pt-2 border-t border-[#E5D9C3]/15 font-mono">
              <span>Risk-Adjusted Net Margin:</span>
              <span className="font-bold text-[#E5D9C3]">
                {formatBdt(exporterMath.riskAdjustedNetMarginBdt)}
              </span>
            </div>
          </div>
        </section>

        {/* Cost Waterfall Breakdown */}
        <section
          aria-label="Exporter Cost Structure Waterfall"
          className="lg:col-span-7 rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 sm:p-6 space-y-5 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#CBBBA0]">
            <div className="flex items-center gap-2.5">
              <TrendingUp className="w-5 h-5 text-[#8A4B32]" aria-hidden="true" />
              <div>
                <h3 className="font-editorial text-xl font-semibold">
                  FOB-to-Net Margin Cost Waterfall
                </h3>
                <p className="text-xs text-[#242D1C]/75">
                  Exact Taka allocation across {order.subcontractNeed.toLocaleString('en-US')} subcontracted pieces
                </p>
              </div>
            </div>
            <span className="rounded-lg bg-[#3F4D32] text-[#E5D9C3] px-2.5 py-1 text-xs font-mono font-bold tabular-nums">
              {formatUnitPrice(exporterMath.riskAdjustedCostPerPcBdt)}/pc risk-adj. cost
            </span>
          </div>

          <div className="space-y-3.5">
            {costBars.map((bar) => {
              const pctOfRev = Math.min(
                100,
                Math.round((bar.amount / Math.max(1, exporterMath.grossRevenueBdt)) * 1000) / 10
              );
              return (
                <div key={bar.label} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span>{bar.label}</span>
                    <span className="font-mono tabular-nums">
                      {formatBdt(bar.amount)} ({pctOfRev}% of FOB)
                    </span>
                  </div>
                  <div className="h-3 w-full rounded-full bg-[#EFE6D5] border border-[#CBBBA0] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${bar.color} transition-all duration-300`}
                      style={{ width: `${Math.max(2, pctOfRev)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Candidate Risk-Adjusted Comparison Matrix */}
          <div className="pt-4 border-t border-[#CBBBA0] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wide text-[#242D1C] flex items-center gap-1.5">
                <Scale className="w-4 h-4 text-[#8A4B32]" aria-hidden="true" />
                Why “Cheapest Quote” Often Costs More (Expected-Value Math)
              </h4>
              <span className="text-[11px] font-mono text-[#242D1C]/70">
                Air-freight risk pool: {formatBdt(airFreightPenalty)}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#CBBBA0] text-[#242D1C]/70">
                    <th className="py-2 pr-3 font-semibold">Candidate</th>
                    <th className="py-2 px-2 font-semibold">Offered CM</th>
                    <th className="py-2 px-2 font-semibold">Late Risk E[Penalty]</th>
                    <th className="py-2 px-2 font-semibold">True Cost/pc</th>
                    <th className="py-2 pl-2 font-semibold text-right">Risk-Adj. Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#CBBBA0]/60">
                  {candidateMatrix.map(({ cand, math }) => {
                    const isBest = bestRiskAdjusted?.cand.id === cand.id;
                    const isRisky = Boolean(cand.riskAlarm) || cand.onTimeRatePct < 80;
                    return (
                      <tr
                        key={cand.id}
                        className={isRisky ? 'bg-[#FEF2F2]/75 text-[#7F1D1D]' : ''}
                      >
                        <td className="py-2.5 pr-3 font-semibold">
                          <div className="flex items-center gap-1.5">
                            <span>{cand.name}</span>
                            {isBest && (
                              <span className="rounded bg-[#3F4D32] text-[#E5D9C3] px-1.5 py-0.5 text-[10px] font-bold">
                                Best EV
                              </span>
                            )}
                            {isRisky && (
                              <span className="rounded bg-[#B91C1C] text-white px-1.5 py-0.5 text-[10px] font-bold">
                                Risk Trap
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 font-mono tabular-nums">
                          {formatUnitPrice(cand.offeredPriceBdt)}
                        </td>
                        <td className="py-2.5 px-2 font-mono tabular-nums">
                          {formatBdt(math.expectedLatePenaltyBdt)} ({100 - cand.onTimeRatePct}%)
                        </td>
                        <td className="py-2.5 px-2 font-mono font-bold tabular-nums">
                          {formatUnitPrice(math.riskAdjustedCostPerPcBdt)}
                        </td>
                        <td className="py-2.5 pl-2 font-mono font-bold text-right tabular-nums">
                          {formatBdt(math.riskAdjustedNetMarginBdt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

const FactoryMathPanel: React.FC<FactoryDeepMathProps> = ({
  orderQty,
  initialCmRate,
  sewingLines,
  factoryName,
}) => {
  const [simCmRate, setSimCmRate] = useState<number>(initialCmRate);
  const [simDieselHours, setSimDieselHours] = useState<number>(3);
  const [simLines, setSimLines] = useState<number>(sewingLines);

  const factoryMath = useMemo(
    () =>
      computeFactoryDeepMath({
        orderQty,
        cmRatePerPcBdt: simCmRate,
        sewingLines: simLines,
        pcsPerLinePerHour: 120,
        shiftHoursPerDay: 10,
        directLaborPerPcBdt: 22,
        factoryOverheadPerPcBdt: 7.5,
        consumablesPerPcBdt: 3,
        dieselOutageHoursPerDay: simDieselHours,
        dieselCostPerHourBdt: 3200,
        fastPayoutDays: 8,
        slowPayoutDays: 24,
        annualWorkingCapitalRatePct: 14,
      }),
    [orderQty, simCmRate, simLines, simDieselHours]
  );

  const belowBreakEven = factoryMath.netProfitPerPcBdt <= 0;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold text-[#F5EFE4]/80">
          Factory Workspace 05 · Subcontractor Unit Economics &amp; Cash-Flow Lab
        </p>
        <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-semibold text-[#F5EFE4]">
          Deep Floor Math, Break-Even CM &amp; Payout Speed Analysis
        </h2>
        <p className="mt-1.5 text-sm text-[#F5EFE4]/85 max-w-2xl">
          Calculate {factoryName}’s exact per-piece margin after sewing labor, overhead, and DESCO generator diesel burn—plus how much cash-flow interest fast-paying exporters save you.
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          className={`rounded-2xl border p-4 shadow-xs ${
            belowBreakEven
              ? 'bg-[#FEF2F2] border-[#DC2626] text-[#991B1B]'
              : 'bg-[#E5D9C3] border-[#CBBBA0] text-[#242D1C]'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wide opacity-70">
            Net Factory Profit / Run
          </p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums">
            {formatBdt(factoryMath.totalNetProfitBdt)}
          </p>
          <p className="text-xs opacity-75 mt-0.5">
            {formatUnitPrice(factoryMath.netProfitPerPcBdt)}/pc ({factoryMath.netProfitMarginPct}%)
          </p>
        </div>

        <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#242D1C]/65">
            Break-Even CM Floor
          </p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#8A4B32] tabular-nums">
            {formatUnitPrice(factoryMath.breakEvenCmFloorBdt)}/pc
          </p>
          <p className="text-xs text-[#242D1C]/70 mt-0.5">
            Includes {formatUnitPrice(factoryMath.dieselCostPerPcBdt)}/pc diesel backup
          </p>
        </div>

        <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#242D1C]/65">
            Floor Throughput Pace
          </p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums">
            {factoryMath.dailyOutputPcs.toLocaleString('en-US')} pcs/d
          </p>
          <p className="text-xs text-[#242D1C]/70 mt-0.5">
            {factoryMath.productionDaysRequired} sewing days for {orderQty.toLocaleString('en-US')} pcs
          </p>
        </div>

        <div className="rounded-2xl bg-[#3F4D32] text-[#F5EFE4] border border-[#E5D9C3]/25 p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#E5D9C3]/80">
            Fast-Payer Interest Saved
          </p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-bold text-[#A7F3D0] tabular-nums">
            {formatBdt(factoryMath.workingCapitalSavedBdt)}
          </p>
          <p className="text-xs text-[#F5EFE4]/75 mt-0.5">
            8-day vs 24-day delayed payer
          </p>
        </div>
      </div>

      {/* Interactive Controls & Deep Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section
          aria-label="Factory Floor Economics Simulator"
          className="lg:col-span-5 rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 sm:p-6 space-y-5 shadow-xs"
        >
          <div className="flex items-center gap-2.5 pb-3 border-b border-[#CBBBA0]">
            <Gauge className="w-5 h-5 text-[#8A4B32]" aria-hidden="true" />
            <div>
              <h3 className="font-editorial text-xl font-semibold">
                Factory Rate &amp; Diesel Simulator
              </h3>
              <p className="text-xs text-[#242D1C]/75">
                Test counter-offer rates against daily load-shedding hours &amp; line allocation.
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-xs font-bold mb-1.5">
                <label htmlFor="fac-sim-cm">Agreed CM Rate (৳/pc)</label>
                <span className="font-mono text-[#8A4B32] tabular-nums">
                  {formatUnitPrice(simCmRate)}/pc
                </span>
              </div>
              <input
                id="fac-sim-cm"
                type="range"
                min={32}
                max={52}
                step={0.5}
                value={simCmRate}
                onChange={(e) => setSimCmRate(Number(e.target.value))}
                className="w-full accent-[#B76E50] cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-bold mb-1.5">
                <label htmlFor="fac-sim-diesel">Daily Load-Shedding Diesel Hours</label>
                <span className="font-mono text-[#8A4B32] tabular-nums">
                  {simDieselHours} hrs/day ({formatUnitPrice(factoryMath.dieselCostPerPcBdt)}/pc)
                </span>
              </div>
              <input
                id="fac-sim-diesel"
                type="range"
                min={0}
                max={8}
                step={0.5}
                value={simDieselHours}
                onChange={(e) => setSimDieselHours(Number(e.target.value))}
                className="w-full accent-[#B76E50] cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-bold mb-1.5">
                <label htmlFor="fac-sim-lines">Dedicated Sewing Lines Assigned</label>
                <span className="font-mono text-[#8A4B32] tabular-nums">
                  {simLines} lines ({factoryMath.productionDaysRequired} days)
                </span>
              </div>
              <input
                id="fac-sim-lines"
                type="range"
                min={2}
                max={6}
                step={1}
                value={simLines}
                onChange={(e) => setSimLines(Number(e.target.value))}
                className="w-full accent-[#B76E50] cursor-pointer"
              />
            </div>
          </div>

          {belowBreakEven ? (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border-2 border-[#DC2626] p-3.5 text-xs text-[#991B1B] flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" aria-hidden="true" />
              <span>
                <strong>LOSS ALERT:</strong> {formatUnitPrice(simCmRate)}/pc is below your {formatUnitPrice(factoryMath.breakEvenCmFloorBdt)}/pc break-even floor. Counter higher before locking lines!
              </span>
            </div>
          ) : (
            <div className="rounded-xl bg-[#3F4D32] text-[#F5EFE4] p-3.5 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#A7F3D0]" aria-hidden="true" />
              <span>
                Healthy margin cushion of <strong>+{formatUnitPrice(factoryMath.netProfitPerPcBdt)}/pc</strong> above break-even floor ({factoryMath.overtimeHoursToRecoverOneDay}h overtime recovers a full lost power-cut day).
              </span>
            </div>
          )}
        </section>

        <section
          aria-label="Factory Unit Cost & Working Capital Breakdown"
          className="lg:col-span-7 rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 sm:p-6 space-y-5 shadow-xs"
        >
          <div className="flex items-center gap-2.5 pb-3 border-b border-[#CBBBA0]">
            <Coins className="w-5 h-5 text-[#8A4B32]" aria-hidden="true" />
            <div>
              <h3 className="font-editorial text-xl font-semibold">
                Per-Piece CM Cost Stack &amp; Working Capital Impact
              </h3>
              <p className="text-xs text-[#242D1C]/75">
                Transparent breakdown of every Taka earned on {orderQty.toLocaleString('en-US')} pieces
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { label: 'Direct Sewing & Cutting Labor', val: '৳22.00 / pc', total: formatBdt(orderQty * 22) },
              { label: 'Line Rent, Utilities & QC Staff', val: '৳7.50 / pc', total: formatBdt(orderQty * 7.5) },
              { label: 'Thread, Needles & Consumables', val: '৳3.00 / pc', total: formatBdt(orderQty * 3) },
              {
                label: `Diesel Generator Burn (${simDieselHours}h/day)`,
                val: `${formatUnitPrice(factoryMath.dieselCostPerPcBdt)} / pc`,
                total: formatBdt(Math.round(orderQty * factoryMath.dieselCostPerPcBdt)),
              },
            ].map((row) => (
              <div
                key={row.label}
                className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3.5 flex items-center justify-between gap-2"
              >
                <div>
                  <p className="text-xs font-bold text-[#242D1C]">{row.label}</p>
                  <p className="text-[11px] font-mono text-[#242D1C]/70 mt-0.5">{row.val}</p>
                </div>
                <span className="font-mono text-xs font-bold text-[#8A4B32] tabular-nums shrink-0">
                  {row.total}
                </span>
              </div>
            ))}
          </div>

          {/* Payout Speed Working Capital Comparison */}
          <div className="rounded-xl bg-[#3F4D32] text-[#F5EFE4] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#E5D9C3] flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-[#B76E50]" aria-hidden="true" />
                Why Verified Exporter Payout Speed Matters Mathematically (14% Credit Line)
              </p>
              <span className="text-[11px] font-mono text-[#E5D9C3]/80">
                Gross CM: {formatBdt(factoryMath.grossCmRevenueBdt)}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-[#2F3A25] border border-[#E5D9C3]/20 p-3">
                <p className="font-semibold text-[#A7F3D0]">Gazipur Knit Exports (Verified 8-Day Pay)</p>
                <p className="mt-1 font-mono text-sm font-bold tabular-nums">
                  {formatBdt(factoryMath.fastPayoutFinancingCostBdt)} financing carry
                </p>
                <p className="text-[11px] text-[#F5EFE4]/75 mt-0.5">
                  Worker payroll &amp; diesel cleared before next cycle
                </p>
              </div>
              <div className="rounded-xl bg-[#7F1D1D]/55 border border-[#FCA5A5]/45 p-3">
                <p className="font-semibold text-[#FECACA]">Mirpur Direct (Red Alarm: 24-Day Delay)</p>
                <p className="mt-1 font-mono text-sm font-bold tabular-nums">
                  {formatBdt(factoryMath.slowPayoutFinancingCostBdt)} financing carry
                </p>
                <p className="text-[11px] text-[#FECACA]/85 mt-0.5">
                  Costs {formatBdt(factoryMath.workingCapitalSavedBdt)} extra in working capital
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
