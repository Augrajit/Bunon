import React from 'react';
import { CheckCircle2, CreditCard, ShieldCheck, ArrowUpRight, Star, Store } from 'lucide-react';
import type {
  ActiveOrderProject,
  ExporterTrackRecord,
  QcSubmission,
  SubcontractorTrackRecord,
} from '../../types/bunon';
import { evaluateQcTolerance, formatBdt, formatUnitPrice } from '../../logic/orderMath';
import { TldrToggleCard } from '../TldrToggleCard';
import { RatingCard } from '../RatingCard';
import { ExporterWeaveArt, FactoryLoomArt, TwoSidedTrustArt } from '../VectorArt';

interface Stage5TrackRecordProps {
  order: ActiveOrderProject;
  subcontractorRecord: SubcontractorTrackRecord;
  exporterRecord: ExporterTrackRecord;
  qc: QcSubmission;
  agreedPriceBdt: number;
  onMarkPaymentSent: () => void;
  onRateSubcontractor: (payload: {
    overallStars: number;
    criteriaA: number;
    criteriaB: number;
    criteriaC: number;
    comment: string;
  }) => void;
  onSwitchToFactoryView: () => void;
  onOpenMarketplace: () => void;
}

export const Stage5TrackRecord: React.FC<Stage5TrackRecordProps> = ({
  order,
  subcontractorRecord,
  exporterRecord,
  qc,
  agreedPriceBdt,
  onMarkPaymentSent,
  onRateSubcontractor,
  onSwitchToFactoryView,
  onOpenMarketplace,
}) => {
  const qcEval = evaluateQcTolerance({
    totalDelivered: qc.totalDelivered,
    acceptedPieces: qc.acceptedPieces,
    contractedQty: order.subcontractNeed,
    aqlMaxDefectPct: order.aqlMaxDefectPct,
    shortTolerancePct: order.shortTolerancePct,
  });

  const payableAmount = Math.round(qcEval.acceptedPieces * agreedPriceBdt);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <TwoSidedTrustArt className="w-12 h-12 shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-semibold text-[#F5EFE4]/85">
              Stage 6 · Accountability &amp; Two-Way Verified Ratings · #{order.orderCode}
            </p>
            <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-semibold text-[#F5EFE4]">
              Two-Sided Verified Track Record
            </h2>
            <p className="mt-1 text-sm text-[#F5EFE4]/85">
              Rate your subcontracting partner at order close—and see how factories rate your payment reliability on Bunon Marketplace.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenMarketplace}
            className="inline-flex items-center gap-2 rounded-xl bg-[#B76E50] hover:bg-[#9A573C] text-white px-4 py-2.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer"
          >
            <Store className="w-4 h-4" aria-hidden="true" />
            <span>Open Marketplace</span>
          </button>
          <button
            type="button"
            onClick={onSwitchToFactoryView}
            className="inline-flex items-center gap-2 rounded-xl bg-[#E5D9C3] hover:bg-[#D7C8AC] text-[#242D1C] px-4 py-2.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer"
          >
            <span>Rate Exporter on Factory Dashboard</span>
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Side-by-Side Reputation Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Card 1: Subcontractor Verified Track Record + Exporter Rates Subcontractor */}
        <section
          aria-label="Subcontractor Verified Track Record"
          className="rounded-2xl bg-[#3F4D32] border border-[#E5D9C3]/20 p-5 sm:p-6 flex flex-col justify-between space-y-5"
        >
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#E5D9C3]/15">
              <div className="flex items-start gap-3">
                <FactoryLoomArt className="w-11 h-11 shrink-0" />
                <div>
                  <p className="text-xs text-[#F5EFE4]/75">
                    Subcontractor Track Record · {subcontractorRecord.demoLabel}
                  </p>
                  <h3 className="mt-0.5 font-editorial text-xl font-semibold text-[#F5EFE4]">
                    {subcontractorRecord.factoryName}
                  </h3>
                  <p className="text-xs text-[#F5EFE4]/75 mt-0.5 font-mono">
                    {subcontractorRecord.tradeLicenceId}
                  </p>
                </div>
              </div>
              <div className="rounded-xl bg-[#B76E50] text-white px-3 py-1.5 text-right shrink-0">
                <span className="inline-flex items-center gap-1 font-mono text-sm font-bold tabular-nums">
                  <Star className="w-3.5 h-3.5 fill-white" aria-hidden="true" />
                  {subcontractorRecord.avgRating.toFixed(2)}
                </span>
                <span className="block text-[10px] text-white/85 tabular-nums">
                  {subcontractorRecord.ratingCount} ratings
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl bg-[#E5D9C3] text-[#242D1C] p-3.5">
                <span className="block text-[11px] text-[#242D1C]/65">Verified Orders</span>
                <span className="mt-1 block font-mono text-2xl font-bold text-[#242D1C] tabular-nums">
                  {subcontractorRecord.verifiedOrdersCompleted}
                </span>
                <span className="block text-[11px] text-[#242D1C]/70">
                  Since {subcontractorRecord.activeSince}
                </span>
              </div>
              <div className="rounded-xl bg-[#E5D9C3] text-[#242D1C] p-3.5">
                <span className="block text-[11px] text-[#242D1C]/65">On-Time Delivery</span>
                <span className="mt-1 block font-mono text-2xl font-bold text-[#8A4B32] tabular-nums">
                  {subcontractorRecord.onTimeDeliveryPct}%
                </span>
                <span className="block text-[11px] text-[#242D1C]/70">
                  Grid fault protected
                </span>
              </div>
              <div className="rounded-xl bg-[#E5D9C3] text-[#242D1C] p-3.5">
                <span className="block text-[11px] text-[#242D1C]/65">QC Pass Rate</span>
                <span className="mt-1 block font-mono text-2xl font-bold text-[#3F4D32] tabular-nums">
                  {subcontractorRecord.qcPassRatePct.toFixed(1)}%
                </span>
                <span className="block text-[11px] text-[#242D1C]/70">
                  Latest: {qcEval.acceptanceRatePct.toFixed(1)}%
                </span>
              </div>
            </div>

            {/* AI Fault Attribution Note with TL;DR Toggle */}
            <TldrToggleCard
              key={`fault-${order.id}`}
              title={`AI Fault Attribution Note — Order #${order.orderCode}`}
              subtitle="Protects factories from unfair penalties during verified external disruptions"
              fullText={order.faultAttributionFull}
              tldrBullets={order.faultAttributionTldr}
              surface="cream"
              tldrButtonLabel="Toggle TL;DR summary for AI Fault Attribution Note"
            />

            {/* Exporter Rates Subcontractor (Verified Post-Order Rating) */}
            <RatingCard
              title={`Rate ${subcontractorRecord.factoryName} (Exporter → Factory)`}
              subtitle={`Verified post-order review for Order #${order.orderCode}`}
              targetName={subcontractorRecord.factoryName}
              criteriaLabels={[
                'Stitching & QC Quality',
                'Early Warning Communication',
                'Schedule Reliability',
              ]}
              placeholder="e.g. Early Day 6 power cut alert saved our Dec 24 vessel; crisp finishing..."
              existingRating={subcontractorRecord.latestExporterRating}
              onSubmitRating={onRateSubcontractor}
            />
          </div>

          <div className="pt-3 border-t border-[#E5D9C3]/15 flex items-center gap-2 text-xs text-[#F5EFE4]/85">
            <ShieldCheck className="w-4 h-4 text-[#B76E50] shrink-0" aria-hidden="true" />
            <span>
              Only verified platform orders unlock ratings—no anonymous reviews, no rumors.
            </span>
          </div>
        </section>

        {/* Card 2: Exporter Verified Track Record (Accountability Both Ways) */}
        <section
          aria-label="Exporter Verified Track Record"
          className="rounded-2xl bg-[#3F4D32] border border-[#E5D9C3]/20 p-5 sm:p-6 flex flex-col justify-between space-y-5"
        >
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#E5D9C3]/15">
              <div className="flex items-start gap-3">
                <ExporterWeaveArt className="w-11 h-11 shrink-0" />
                <div>
                  <p className="text-xs text-[#F5EFE4]/75">
                    Exporter Track Record · Accountability Both Ways
                  </p>
                  <h3 className="mt-0.5 font-editorial text-xl font-semibold text-[#F5EFE4]">
                    {exporterRecord.companyName}
                  </h3>
                  <p className="text-xs text-[#F5EFE4]/75 mt-0.5">
                    {exporterRecord.location} · {exporterRecord.verifiedOrdersPaid} Verified Payouts
                  </p>
                </div>
              </div>
              <div className="rounded-xl bg-[#B76E50] text-white px-3 py-1.5 text-right shrink-0">
                <span className="inline-flex items-center gap-1 font-mono text-sm font-bold tabular-nums">
                  <Star className="w-3.5 h-3.5 fill-white" aria-hidden="true" />
                  {exporterRecord.avgRating.toFixed(2)}
                </span>
                <span className="block text-[10px] text-white/85 tabular-nums">
                  {exporterRecord.ratingCount} factory ratings
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl bg-[#E5D9C3] text-[#242D1C] p-3.5">
                <span className="block text-[11px] text-[#242D1C]/65">On-Time Payment</span>
                <span className="mt-1 block font-mono text-2xl font-bold text-[#8A4B32] tabular-nums">
                  {exporterRecord.verifiedOnTimePaymentPct}%
                </span>
                <span className="block text-[11px] text-[#242D1C]/70">
                  Visible to factories
                </span>
              </div>
              <div className="rounded-xl bg-[#E5D9C3] text-[#242D1C] p-3.5">
                <span className="block text-[11px] text-[#242D1C]/65">Avg Payment Time</span>
                <span className="mt-1 block font-mono text-2xl font-bold text-[#242D1C] tabular-nums">
                  {exporterRecord.avgPaymentDays} days
                </span>
                <span className="block text-[11px] text-[#242D1C]/70">
                  Within 10-day terms
                </span>
              </div>
              <div className="rounded-xl bg-[#E5D9C3] text-[#242D1C] p-3.5">
                <span className="block text-[11px] text-[#242D1C]/65">Dispute Rate</span>
                <span className="mt-1 block font-mono text-2xl font-bold text-[#3F4D32] tabular-nums">
                  {exporterRecord.disputeRatePct}%
                </span>
                <span className="block text-[11px] text-[#242D1C]/70">
                  Clean settlement
                </span>
              </div>
            </div>

            {/* Interactive Settlement & Payment Confirmation Box */}
            <div className="rounded-2xl bg-[#B76E50] border border-[#E5D9C3]/30 p-5 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-white/90">
                    Order #{order.orderCode} CM Settlement
                  </p>
                  <p className="mt-0.5 font-mono text-2xl font-bold text-white tabular-nums">
                    {formatBdt(payableAmount)}
                  </p>
                </div>
                <p className="text-xs font-mono text-white/90 tabular-nums">
                  {qcEval.acceptedPieces.toLocaleString('en-US')} accepted pcs × {formatUnitPrice(agreedPriceBdt)}/pc
                </p>
              </div>

              <p className="text-xs text-white/92 leading-relaxed">
                Logging payment on Bunon updates {exporterRecord.companyName}’s verified payment badge—so reliable subcontractors prioritize your next rush order and quote sharper rates.
              </p>

              {exporterRecord.paymentSent ? (
                <div className="rounded-xl bg-[#242D1C]/45 border border-[#E5D9C3]/25 px-4 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
                    <CheckCircle2 className="w-5 h-5 text-[#E5D9C3] shrink-0" aria-hidden="true" />
                    <span>Payment Logged on Verified Timeline</span>
                  </div>
                  <span className="text-xs font-mono text-white/85 tabular-nums">
                    {exporterRecord.paymentLoggedAt}
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onMarkPaymentSent}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#E5D9C3] hover:bg-[#EFE6D5] text-[#242D1C] px-5 py-3 text-sm font-bold transition-colors shadow-sm cursor-pointer"
                >
                  <CreditCard className="w-4 h-4 text-[#8A4B32]" aria-hidden="true" />
                  <span>Mark Payment Sent ({formatBdt(payableAmount)})</span>
                </button>
              )}
            </div>

            {/* Live Synced Rating Received From Factory */}
            <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-editorial text-base font-semibold text-[#242D1C]">
                  Subcontractor → Exporter Rating (Synced Live)
                </h4>
                {exporterRecord.latestFactoryRating ? (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-[#B76E50] text-white px-2.5 py-1 font-mono text-xs font-bold tabular-nums">
                    <Star className="w-3.5 h-3.5 fill-white" aria-hidden="true" />
                    {exporterRecord.latestFactoryRating.overallStars.toFixed(1)} / 5
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-[#8A4B32]">
                    Awaiting Factory Review
                  </span>
                )}
              </div>

              {exporterRecord.latestFactoryRating ? (
                <div className="space-y-2">
                  <p className="font-bangla text-xs sm:text-sm text-[#242D1C]/90 bg-[#EFE6D5] border border-[#CBBBA0] rounded-xl px-3.5 py-2.5">
                    “{exporterRecord.latestFactoryRating.comment}”
                  </p>
                  <p className="text-[11px] text-[#242D1C]/70">
                    Rated by <strong>{exporterRecord.latestFactoryRating.submittedBy}</strong> ·{' '}
                    Payment: <strong>{exporterRecord.latestFactoryRating.criteriaA}/5</strong> ·{' '}
                    Fabric Handover: <strong>{exporterRecord.latestFactoryRating.criteriaB}/5</strong> ·{' '}
                    Fairness: <strong>{exporterRecord.latestFactoryRating.criteriaC}/5</strong>
                  </p>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-[#242D1C]/75 leading-relaxed">
                    Switch to the <strong>Factory Dashboard</strong> (Track Record &amp; Rate tab) to submit a verified subcontractor rating for {exporterRecord.companyName} and watch it appear here live.
                  </p>
                  <button
                    type="button"
                    onClick={onSwitchToFactoryView}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#3F4D32] hover:bg-[#2F3A25] text-[#F5EFE4] px-3.5 py-2 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Rate as Factory</span>
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-[#E5D9C3]/15 flex items-center gap-2 text-xs text-[#F5EFE4]/85">
            <ShieldCheck className="w-4 h-4 text-[#B76E50] shrink-0" aria-hidden="true" />
            <span>
              Two-way accountability: small factories see who pays reliably before committing sewing lines.
            </span>
          </div>
        </section>
      </div>
    </div>
  );
};
