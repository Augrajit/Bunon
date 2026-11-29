import React from 'react';
import { ArrowRight, CheckCircle2, Quote, ShieldCheck } from 'lucide-react';
import type { ActiveOrderProject } from '../../types/bunon';
import { calculateSubcontractGap, formatBdt } from '../../logic/orderMath';
import { TldrToggleCard } from '../TldrToggleCard';

interface Stage1IntakeProps {
  order: ActiveOrderProject;
  intakeConfirmed: boolean;
  onConfirmIntake: () => void;
}

export const Stage1Intake: React.FC<Stage1IntakeProps> = ({
  order,
  intakeConfirmed,
  onConfirmIntake,
}) => {
  const subcontractGap = calculateSubcontractGap(
    order.totalQuantity,
    order.ownLineCapacity
  );
  const targetBudget = subcontractGap * order.targetCmPriceBdt;
  const inHousePct = ((order.ownLineCapacity / order.totalQuantity) * 100).toFixed(1);

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#F5EFE4]/80">
            Stage 1 · Merchandiser Intake &amp; Deterministic Parsing · #{order.orderCode}
          </p>
          <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-semibold text-[#F5EFE4]">
            Buyer Email Parsing &amp; Verbatim Verification
          </h2>
        </div>
        <div className="text-xs text-[#F5EFE4]/85 bg-[#3F4D32] border border-[#6D805B]/50 rounded-xl px-4 py-2.5 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#B76E50] shrink-0" aria-hidden="true" />
          <span>Every extracted figure is anchored to an exact quote from the buyer’s email.</span>
        </div>
      </div>

      {/* Deterministic Capacity Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 shadow-xs">
          <p className="text-xs font-medium text-[#242D1C]/70">Total Buyer PO</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#242D1C] tabular-nums">
            {order.totalQuantity.toLocaleString('en-US')} pcs
          </p>
          <p className="mt-1 text-xs text-[#242D1C]/70">{order.buyerPoRef}</p>
        </div>
        <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 shadow-xs">
          <p className="text-xs font-medium text-[#242D1C]/70">Own Gazipur Line Capacity</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#3F4D32] tabular-nums">
            {order.ownLineCapacity.toLocaleString('en-US')} pcs
          </p>
          <p className="mt-1 text-xs text-[#242D1C]/70">{inHousePct}% absorbed in-house</p>
        </div>
        <div className="rounded-2xl bg-[#B76E50] border border-[#E5D9C3]/30 p-5 shadow-xs">
          <p className="text-xs text-white/90 font-semibold">Subcontract Gap to Negotiate</p>
          <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
            {subcontractGap.toLocaleString('en-US')} pcs
          </p>
          <p className="mt-1 text-xs text-white/90 tabular-nums">
            Target CM ৳{order.targetCmPriceBdt}/pc · Budget {formatBdt(targetBudget)}
          </p>
        </div>
      </div>

      {/* Main Split: Left Buyer Email (+ TL;DR) | Right Verbatim Parsed Specs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6">
          <TldrToggleCard
            key={`email-${order.id}`}
            title="Incoming Buyer Purchase Order Email"
            subtitle={order.buyerEmailSubtitle}
            fullText={order.buyerEmailFull}
            tldrBullets={order.buyerEmailTldr}
            surface="cream"
            tldrButtonLabel="Toggle TL;DR summary for buyer email"
          />
        </div>

        <div className="lg:col-span-6 rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 sm:p-6 space-y-5 shadow-xs">
          <div className="pb-4 border-b border-[#CBBBA0] flex items-center justify-between gap-3">
            <div>
              <h3 className="font-editorial text-xl font-semibold text-[#242D1C]">
                Parsed Order Specs
              </h3>
              <p className="text-xs text-[#242D1C]/70 mt-0.5">
                AI reads prose; deterministic rules compute subcontract volume &amp; margin floor
              </p>
            </div>
            <span className="font-mono text-xs font-bold text-white bg-[#B76E50] px-2.5 py-1 rounded-lg">
              {order.parsedFields.length}/{order.parsedFields.length} Verified
            </span>
          </div>

          <div className="space-y-3">
            {order.parsedFields.map((field) => (
              <div
                key={field.id}
                className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-4 space-y-2"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-[#242D1C]/75">
                    {field.label}
                  </span>
                  <span className="font-mono text-base font-bold text-[#8A4B32] tabular-nums">
                    {field.value}
                  </span>
                </div>
                {field.sublabel && (
                  <p className="text-xs text-[#242D1C]/70">{field.sublabel}</p>
                )}
                <div className="pt-2 border-t border-[#CBBBA0]/75 flex items-start gap-2">
                  <Quote className="w-3.5 h-3.5 text-[#B76E50] mt-0.5 shrink-0" aria-hidden="true" />
                  <p className="text-xs italic text-[#242D1C]/80 leading-relaxed">
                    {field.verbatimQuote}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {/* Human Approval Action */}
          <div className="pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-[#CBBBA0]">
            <p className="text-xs text-[#242D1C]/75 leading-relaxed">
              Human approval required before Bunon opens direct 1-on-1 factory negotiations.
            </p>
            <button
              type="button"
              onClick={onConfirmIntake}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#B76E50] hover:bg-[#9A573C] text-white px-5 py-3 text-sm font-semibold transition-colors duration-150 shadow-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              {intakeConfirmed ? (
                <>
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>Confirmed · Go to Negotiation</span>
                </>
              ) : (
                <>
                  <span>Confirm Order Terms &amp; Start Negotiation</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
