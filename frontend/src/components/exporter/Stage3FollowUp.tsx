import React, { useState } from 'react';
import {
  ShieldAlert,
  CheckCircle2,
  Send,
  ArrowRight,
  MessageSquareText,
} from 'lucide-react';
import type { ActiveOrderProject, DailyFloorUpdate } from '../../types/bunon';
import { TldrToggleCard } from '../TldrToggleCard';
import { SuggestedDecisionPanel } from '../SuggestedDecisionPanel';

interface Stage3FollowUpProps {
  order: ActiveOrderProject;
  updates: DailyFloorUpdate[];
  rescueDraft: string;
  onChangeRescueDraft: (val: string) => void;
  rescueSent: boolean;
  onApproveRescue: () => void;
  onProceedToQc: () => void;
  lockedFactoryName: string;
}

export const Stage3FollowUp: React.FC<Stage3FollowUpProps> = ({
  order,
  updates,
  rescueDraft,
  onChangeRescueDraft,
  rescueSent,
  onApproveRescue,
  onProceedToQc,
  lockedFactoryName,
}) => {
  const [draftFocused, setDraftFocused] = useState(false);

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#F5EFE4]/85">
            Stage 4 · Production Manager Follow-Up &amp; Early Warning · #{order.orderCode}
          </p>
          <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-semibold text-[#F5EFE4]">
            Daily Banglish Floor Tracking &amp; Rescue Window
          </h2>
        </div>
        <div className="text-xs text-[#242D1C] bg-[#E5D9C3] border border-[#CBBBA0] rounded-xl px-4 py-2.5 font-medium">
          Active Subcontractor: <span className="font-bold text-[#8A4B32]">{lockedFactoryName}</span>
        </div>
      </div>

      {/* Early Warning Banner — Red Alarm when Unmitigated, Calm Terracotta once Rescue Approved */}
      <div
        role="region"
        aria-label="Early warning schedule alert"
        className={`rounded-2xl border p-5 sm:p-6 shadow-sm transition-colors duration-200 ${
          rescueSent
            ? 'bg-[#B76E50] border-[#E5D9C3]/30'
            : 'bg-[#B91C1C] border-[#FCA5A5]/60'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="h-10 w-10 rounded-xl bg-black/25 flex items-center justify-center shrink-0 mt-0.5">
              {rescueSent ? (
                <CheckCircle2 className="w-5 h-5 text-white" aria-hidden="true" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-white" aria-hidden="true" />
              )}
            </div>
            <div>
              <p className="text-xs font-bold tracking-wide text-white/95">
                {rescueSent
                  ? 'EARLY WARNING MITIGATED · RESCUE DISPATCH APPROVED'
                  : order.rescueBannerTitle}
              </p>
              <h3 className="mt-0.5 font-editorial text-xl font-semibold text-white">
                {rescueSent
                  ? order.rescueBannerMitigatedTitle
                  : order.rescueBannerSubtitle}
              </h3>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 shrink-0">
            <div className="rounded-xl bg-black/25 px-3.5 py-2.5">
              <span className="block text-[11px] text-white/80">Projected Miss</span>
              <span className="font-mono text-base font-bold text-white tabular-nums">
                {rescueSent ? '0 Days' : '+2 Days'}
              </span>
            </div>
            <div className="rounded-xl bg-black/25 px-3.5 py-2.5">
              <span className="block text-[11px] text-white/80">Last Rescue Window</span>
              <span className="font-mono text-base font-bold text-white tabular-nums">
                {order.rescueWindowLabel}
              </span>
            </div>
            <div className="rounded-xl bg-black/25 px-3.5 py-2.5">
              <span className="block text-[11px] text-white/80">At-Risk Volume</span>
              <span className="font-mono text-base font-bold text-white tabular-nums">
                {order.atRiskVolumeLabel}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Split Layout: Left Daily Banglish Updates Feed | Right Risk Briefing & Rescue Plan */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Daily Floor Updates Feed (Warm #E5D9C3 Sand Card) */}
        <section
          aria-label="Daily supervisor floor updates"
          className="lg:col-span-6 rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 sm:p-6 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#CBBBA0]">
            <div className="flex items-center gap-2.5">
              <MessageSquareText className="w-5 h-5 text-[#B76E50]" aria-hidden="true" />
              <div>
                <h3 className="font-editorial text-xl font-semibold text-[#242D1C]">
                  Daily Floor Updates Feed
                </h3>
                <p className="text-xs text-[#242D1C]/70">
                  Newest first · Live Banglish messages synced from Factory Dashboard
                </p>
              </div>
            </div>
            <span className="font-mono text-xs font-bold text-[#8A4B32] tabular-nums">
              {updates.length} logs
            </span>
          </div>

          <div className="space-y-3">
            {[...updates].reverse().map((item) => {
              const isWarning = item.severity === 'warning';
              const isRescue = item.severity === 'rescue';
              return (
                <article
                  key={item.id}
                  className={`rounded-2xl p-4 border transition-colors ${
                    isWarning
                      ? 'bg-[#FEF2F2] border-[#DC2626]'
                      : isRescue
                        ? 'bg-[#B76E50]/18 border-[#B76E50]'
                        : 'bg-[#EFE6D5] border-[#CBBBA0]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono font-bold px-2 py-0.5 rounded-md inline-flex items-center gap-1 ${
                          isWarning
                            ? 'bg-[#B91C1C] text-white'
                            : isRescue
                              ? 'bg-[#B76E50] text-white'
                              : 'bg-[#3F4D32] text-[#F5EFE4]'
                        }`}
                      >
                        {isWarning && <ShieldAlert className="w-3 h-3" aria-hidden="true" />}
                        {item.dayLabel}
                      </span>
                      <span className="font-semibold text-[#242D1C]">
                        {item.supervisorName}
                      </span>
                    </div>
                    <span className="text-[#242D1C]/65 tabular-nums">{item.dateLabel}</span>
                  </div>

                  <p className="mt-2.5 font-bangla text-[15px] font-medium text-[#242D1C] leading-relaxed">
                    “{item.message}”
                  </p>

                  <div className="mt-2.5 pt-2.5 border-t border-[#CBBBA0]/80 flex flex-wrap items-center justify-between gap-2 text-xs text-[#242D1C]/75">
                    <span>AI Parse: {item.translationNote}</span>
                    <span className="font-mono font-bold text-[#8A4B32] tabular-nums shrink-0">
                      {item.piecesCompletedCumulative.toLocaleString('en-US')} / {order.subcontractNeed.toLocaleString('en-US')} pcs
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Right Column: Risk Briefing (+ TL;DR) & Rescue Plan Suggested Decision */}
        <section className="lg:col-span-6 space-y-5">
          <TldrToggleCard
            key={`risk-${order.id}`}
            title="Schedule Risk & Run-Rate Briefing"
            subtitle={`Deterministic delay forecast for ${order.shortName}`}
            fullText={order.riskBriefingFull}
            tldrBullets={order.riskBriefingTldr}
            surface="cream"
            tldrButtonLabel="Toggle TL;DR summary for risk briefing"
          />

          <SuggestedDecisionPanel
            key={`rescue-dec-${order.id}`}
            decision={order.rescueDecision}
            onPrimaryAction={() => setDraftFocused(true)}
            actionCompleted={rescueSent}
            actionCompletedLabel="Rescue Message Approved & Sent"
            buttonLabel="Suggested Decision (Rescue Plan)"
          />

          {/* Editable Drafted Banglish Rescue Message + Human Approve Button */}
          <div
            className={`rounded-2xl bg-[#E5D9C3] text-[#242D1C] border p-5 sm:p-6 space-y-4 transition-colors shadow-xs ${
              draftFocused ? 'border-[#B76E50] ring-2 ring-[#B76E50]/40' : 'border-[#CBBBA0]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-editorial text-lg font-semibold text-[#242D1C]">
                  Drafted Banglish Coordination Message
                </h4>
                <p className="text-xs text-[#242D1C]/70">
                  To: {lockedFactoryName} · Editable before human approval
                </p>
              </div>
              {rescueSent && (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#3F4D32] text-[#F5EFE4] px-2.5 py-1 text-xs font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Approved &amp; Sent
                </span>
              )}
            </div>

            <div>
              <label htmlFor="rescue-draft-input" className="sr-only">
                Editable Banglish rescue coordination message
              </label>
              <textarea
                id="rescue-draft-input"
                rows={4}
                value={rescueDraft}
                onChange={(e) => onChangeRescueDraft(e.target.value)}
                disabled={rescueSent}
                className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-4 py-3 text-sm font-bangla text-[#242D1C] leading-relaxed focus:border-[#B76E50] focus:outline-none disabled:opacity-80"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[#242D1C]/75">
                Bunon never auto-sends operational messages. Human approval logs this dispatch.
              </p>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {!rescueSent ? (
                  <button
                    type="button"
                    onClick={onApproveRescue}
                    disabled={!rescueDraft.trim()}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#B76E50] hover:bg-[#9A573C] disabled:opacity-50 text-white px-4 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span>Human Approve &amp; Send Rescue Message</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onProceedToQc}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#3F4D32] hover:bg-[#2F3A25] text-[#F5EFE4] px-4 py-2.5 text-sm font-bold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <span>Proceed to Stage 5: Gate QC</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
