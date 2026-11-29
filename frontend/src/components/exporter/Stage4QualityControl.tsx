import React from 'react';
import { CheckCircle2, AlertTriangle, ClipboardCheck, ArrowRight } from 'lucide-react';
import type { ActiveOrderProject, QcSubmission } from '../../types/bunon';
import { evaluateQcTolerance } from '../../logic/orderMath';

interface Stage4QualityControlProps {
  order: ActiveOrderProject;
  qc: QcSubmission;
  onChangeQc: (next: QcSubmission) => void;
  onRecordQc: () => void;
  lockedFactoryName: string;
}

export const Stage4QualityControl: React.FC<Stage4QualityControlProps> = ({
  order,
  qc,
  onChangeQc,
  onRecordQc,
  lockedFactoryName,
}) => {
  const evaluation = evaluateQcTolerance({
    totalDelivered: qc.totalDelivered,
    acceptedPieces: qc.acceptedPieces,
    contractedQty: order.subcontractNeed,
    aqlMaxDefectPct: order.aqlMaxDefectPct,
    shortTolerancePct: order.shortTolerancePct,
  });

  const handleTotalChange = (val: number) => {
    const cleanTotal = Math.max(0, Math.round(val));
    const cleanAccepted = Math.min(cleanTotal, qc.acceptedPieces);
    onChangeQc({
      ...qc,
      totalDelivered: cleanTotal,
      acceptedPieces: cleanAccepted,
      rejectedPieces: Math.max(0, cleanTotal - cleanAccepted),
    });
  };

  const handleAcceptedChange = (val: number) => {
    const cleanAccepted = Math.min(qc.totalDelivered, Math.max(0, Math.round(val)));
    onChangeQc({
      ...qc,
      acceptedPieces: cleanAccepted,
      rejectedPieces: Math.max(0, qc.totalDelivered - cleanAccepted),
    });
  };

  const handleRejectedChange = (val: number) => {
    const cleanRejected = Math.min(qc.totalDelivered, Math.max(0, Math.round(val)));
    onChangeQc({
      ...qc,
      rejectedPieces: cleanRejected,
      acceptedPieces: Math.max(0, qc.totalDelivered - cleanRejected),
    });
  };

  const handleDefectTagChange = (
    field: keyof QcSubmission['defects'],
    val: number
  ) => {
    const cleanVal = Math.max(0, Math.round(val));
    const nextDefects = { ...qc.defects, [field]: cleanVal };
    const nextRejected = Math.min(
      qc.totalDelivered,
      nextDefects.stitching + nextDefects.measurement + nextDefects.fabricSpot
    );
    onChangeQc({
      ...qc,
      defects: nextDefects,
      rejectedPieces: nextRejected,
      acceptedPieces: Math.max(0, qc.totalDelivered - nextRejected),
    });
  };

  const defectSum =
    qc.defects.stitching + qc.defects.measurement + qc.defects.fabricSpot;
  const minPassingPieces = Math.round(order.subcontractNeed * (1 - order.aqlMaxDefectPct / 100));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#F5EFE4]/75">
            Stage 5 · Quality Inspector Gate Receiving · #{order.orderCode}
          </p>
          <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-semibold text-[#F5EFE4]">
            Gate Receiving &amp; AQL {order.aqlMaxDefectPct} Quality Control
          </h2>
          <p className="mt-1 text-sm text-[#F5EFE4]/80">
            Log physical gate inspection counts for {lockedFactoryName}. Bunon computes defect and short-ship compliance deterministically against {order.shortName} buyer terms.
          </p>
        </div>
        <div className="text-xs text-[#F5EFE4]/85 bg-[#3F4D32] border border-[#6D805B]/50 rounded-xl px-4 py-2.5 font-mono">
          Buyer Terms: AQL {order.aqlMaxDefectPct} (≤{order.aqlMaxDefectPct}% defects) · ±{order.shortTolerancePct}% short tolerance
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Quality Inspector Entry Form (Warm #E5D9C3 Sand Card) */}
        <section className="lg:col-span-7 rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 sm:p-6 space-y-6 shadow-xs">
          <div className="flex items-center gap-3 pb-4 border-b border-[#CBBBA0]">
            <ClipboardCheck className="w-5 h-5 text-[#B76E50]" aria-hidden="true" />
            <div>
              <h3 className="font-editorial text-xl font-semibold text-[#242D1C]">
                Quality Inspector Receiving Form
              </h3>
              <p className="text-xs text-[#242D1C]/70">
                Gazipur Central Gate · {order.shortName} Receiving Batch
              </p>
            </div>
          </div>

          {/* Primary Piece Counts */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="qc-delivered"
                className="block text-xs font-semibold text-[#242D1C]/80 mb-1.5"
              >
                Total Delivered Pieces
              </label>
              <input
                id="qc-delivered"
                type="number"
                min="0"
                max="150000"
                step="50"
                value={qc.totalDelivered}
                onChange={(e) => handleTotalChange(Number(e.target.value))}
                className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-3 text-base font-mono font-bold text-[#242D1C] tabular-nums focus:border-[#B76E50] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="qc-accepted"
                className="block text-xs font-semibold text-[#242D1C]/80 mb-1.5"
              >
                Accepted Pieces
              </label>
              <input
                id="qc-accepted"
                type="number"
                min="0"
                max={qc.totalDelivered}
                step="50"
                value={qc.acceptedPieces}
                onChange={(e) => handleAcceptedChange(Number(e.target.value))}
                className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-3 text-base font-mono font-bold text-[#3F4D32] tabular-nums focus:border-[#B76E50] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="qc-rejected"
                className="block text-xs font-semibold text-[#242D1C]/80 mb-1.5"
              >
                Rejected Pieces
              </label>
              <input
                id="qc-rejected"
                type="number"
                min="0"
                max={qc.totalDelivered}
                step="10"
                value={evaluation.rejectedPieces}
                onChange={(e) => handleRejectedChange(Number(e.target.value))}
                className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-3 text-base font-mono font-bold text-[#B91C1C] tabular-nums focus:border-[#B91C1C] focus:outline-none"
              />
            </div>
          </div>

          {/* Defect Breakdown Inputs */}
          <div className="pt-4 border-t border-[#CBBBA0] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-[#242D1C]">
                Defect Breakdown Tags
              </h4>
              <span className="text-xs font-mono font-semibold text-[#8A4B32] tabular-nums">
                Tagged total: {defectSum.toLocaleString('en-US')} pcs
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3.5">
                <label
                  htmlFor="defect-stitching"
                  className="block text-xs font-medium text-[#242D1C]/75 mb-1.5"
                >
                  Stitching (Open Seam / Skip)
                </label>
                <input
                  id="defect-stitching"
                  type="number"
                  min="0"
                  max={qc.totalDelivered}
                  value={qc.defects.stitching}
                  onChange={(e) =>
                    handleDefectTagChange('stitching', Number(e.target.value))
                  }
                  className="w-full rounded-lg bg-[#E5D9C3] border border-[#CBBBA0] px-3 py-2 text-sm font-mono font-bold text-[#242D1C] tabular-nums focus:outline-none"
                />
              </div>

              <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3.5">
                <label
                  htmlFor="defect-measurement"
                  className="block text-xs font-medium text-[#242D1C]/75 mb-1.5"
                >
                  Measurement Variance
                </label>
                <input
                  id="defect-measurement"
                  type="number"
                  min="0"
                  max={qc.totalDelivered}
                  value={qc.defects.measurement}
                  onChange={(e) =>
                    handleDefectTagChange('measurement', Number(e.target.value))
                  }
                  className="w-full rounded-lg bg-[#E5D9C3] border border-[#CBBBA0] px-3 py-2 text-sm font-mono font-bold text-[#242D1C] tabular-nums focus:outline-none"
                />
              </div>

              <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3.5">
                <label
                  htmlFor="defect-fabric"
                  className="block text-xs font-medium text-[#242D1C]/75 mb-1.5"
                >
                  Fabric / Oil Spot
                </label>
                <input
                  id="defect-fabric"
                  type="number"
                  min="0"
                  max={qc.totalDelivered}
                  value={qc.defects.fabricSpot}
                  onChange={(e) =>
                    handleDefectTagChange('fabricSpot', Number(e.target.value))
                  }
                  className="w-full rounded-lg bg-[#E5D9C3] border border-[#CBBBA0] px-3 py-2 text-sm font-mono font-bold text-[#242D1C] tabular-nums focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-[#CBBBA0]">
            <p className="text-xs text-[#242D1C]/75">
              Recording QC writes verified quality performance directly to Stage 6’s two-sided ledger.
            </p>
            <button
              type="button"
              onClick={onRecordQc}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#B76E50] hover:bg-[#9A573C] text-white px-5 py-3 text-sm font-semibold transition-colors shadow-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>
                {qc.recorded ? 'Update QC & View Track Record' : 'Record QC & Finalize Delivery'}
              </span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* Right: Live Deterministic Tolerance Verification Card (Red Alarm if HOLD!) */}
        <aside className="lg:col-span-5 space-y-4">
          <div
            role={evaluation.overallPass ? undefined : 'alert'}
            className={`rounded-2xl border p-5 sm:p-6 shadow-sm transition-colors ${
              evaluation.overallPass
                ? 'bg-[#B76E50] border-[#E5D9C3]/30 text-white'
                : 'bg-[#B91C1C] border-[#FCA5A5] text-white'
            }`}
          >
            <div className="flex items-start gap-3">
              {evaluation.overallPass ? (
                <CheckCircle2 className="w-6 h-6 text-white shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-6 h-6 text-white shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div>
                <p className="text-xs font-bold tracking-wide opacity-90">
                  {evaluation.overallPass
                    ? 'LIVE DETERMINISTIC TOLERANCE CHECK'
                    : 'RED QC HOLD ALARM · TOLERANCE BREACHED'}
                </p>
                <h3 className="mt-0.5 font-editorial text-xl font-semibold">
                  {evaluation.statusLabel}
                </h3>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3.5">
              <div className="rounded-xl bg-black/25 border border-white/15 p-4">
                <span className="block text-xs opacity-80">Acceptance Rate</span>
                <span className="mt-1 block font-mono text-2xl font-bold tabular-nums">
                  {evaluation.acceptanceRatePct.toFixed(1)}%
                </span>
                <span className="block text-[11px] opacity-80 tabular-nums">
                  {evaluation.acceptedPieces.toLocaleString('en-US')} good pcs
                </span>
              </div>
              <div className="rounded-xl bg-black/25 border border-white/15 p-4">
                <span className="block text-xs opacity-80">Defect Rate</span>
                <span className="mt-1 block font-mono text-2xl font-bold tabular-nums">
                  {evaluation.defectRatePct.toFixed(1)}%
                </span>
                <span className="block text-[11px] opacity-80 tabular-nums">
                  Limit ≤ {order.aqlMaxDefectPct}% (AQL {order.aqlMaxDefectPct})
                </span>
              </div>
            </div>

            {/* Visual Acceptance Progress Bar */}
            <div className="mt-5 space-y-2">
              <div className="flex items-center justify-between text-xs opacity-90 tabular-nums">
                <span>Accepted vs. Buyer ±{order.shortTolerancePct}% Short Tolerance</span>
                <span className="font-mono font-semibold">
                  Shortfall: {evaluation.shortagePct.toFixed(1)}%
                </span>
              </div>
              <div className="h-3 w-full rounded-full bg-black/30 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#E5D9C3] transition-all duration-200"
                  style={{ width: `${Math.min(100, evaluation.acceptanceRatePct)}%` }}
                />
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-white/20 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span>AQL {order.aqlMaxDefectPct} Quality Check (≤{order.aqlMaxDefectPct}%)</span>
                <span className="font-mono font-bold">
                  {evaluation.withinAql ? 'PASS' : 'RED ALARM · EXCEEDS LIMIT'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Short-Shipment Tolerance (±{order.shortTolerancePct.toFixed(1)}%)</span>
                <span className="font-mono font-bold">
                  {evaluation.withinShortTolerance ? 'PASS' : 'RED ALARM · OUTSIDE BAND'}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-4 text-xs leading-relaxed">
            <span className="font-bold text-[#8A4B32]">No “All-or-Nothing” Rejection:</span>{' '}
            Reflects real Bangladesh garment buyer tolerance—accepts up to ±{order.shortTolerancePct}% short shipment at AQL {order.aqlMaxDefectPct} without triggering full-lot rejection. Lowering accepted pieces below {minPassingPieces.toLocaleString('en-US')} immediately triggers the red QC alarm above.
          </div>
        </aside>
      </div>
    </div>
  );
};
