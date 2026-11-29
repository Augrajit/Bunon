import React, { useState, useEffect } from 'react';
import {
  MapPin,
  CheckCircle2,
  XCircle,
  Send,
  Handshake,
  AlertCircle,
  Clock,
  ShieldAlert,
} from 'lucide-react';
import type { ActiveOrderProject, FactoryCandidate } from '../../types/bunon';
import {
  calculateOfferEconomics,
  formatBdt,
  formatShortDate,
  formatUnitPrice,
  validateCounterOffer,
} from '../../logic/orderMath';
import { TldrToggleCard } from '../TldrToggleCard';
import { SuggestedDecisionPanel } from '../SuggestedDecisionPanel';
import { FactoryLoomArt } from '../VectorArt';

interface Stage2NegotiationProps {
  order: ActiveOrderProject;
  candidates: FactoryCandidate[];
  selectedCandidateId: string;
  onSelectCandidate: (id: string) => void;
  lockedFactoryId: string | null;
  onSendCounterOffer: (
    candidateId: string,
    payload: { unitPriceBdt: number; quantity: number; deliveryDate: string; message: string }
  ) => void;
  onAcceptAndLock: (candidateId: string) => void;
  onDeclineCandidate: (candidateId: string) => void;
  replyPendingForId: string | null;
}

export const Stage2Negotiation: React.FC<Stage2NegotiationProps> = ({
  order,
  candidates,
  selectedCandidateId,
  onSelectCandidate,
  lockedFactoryId,
  onSendCounterOffer,
  onAcceptAndLock,
  onDeclineCandidate,
  replyPendingForId,
}) => {
  const activeCandidate =
    candidates.find((c) => c.id === selectedCandidateId) || candidates[0];

  const [priceInput, setPriceInput] = useState<string>(
    String(activeCandidate.offeredPriceBdt)
  );
  const [qtyInput, setQtyInput] = useState<string>(String(activeCandidate.capacityPcs));
  const [dateInput, setDateInput] = useState<string>(activeCandidate.offeredDeliveryDate);
  const [messageInput, setMessageInput] = useState<string>('');
  const [formErrors, setFormErrors] = useState<string[]>([]);

  useEffect(() => {
    setPriceInput(String(activeCandidate.offeredPriceBdt));
    setQtyInput(String(activeCandidate.capacityPcs));
    setDateInput(activeCandidate.offeredDeliveryDate);
    setMessageInput('');
    setFormErrors([]);
  }, [activeCandidate.id, activeCandidate.offeredPriceBdt, activeCandidate.offeredDeliveryDate, activeCandidate.capacityPcs]);

  const economics = calculateOfferEconomics(
    activeCandidate.offeredPriceBdt,
    activeCandidate.capacityPcs,
    order.targetCmPriceBdt,
    activeCandidate.offeredDeliveryDate,
    order.buyerDeadlineIso
  );

  const handlePrefillOrDecisionAction = () => {
    const decision = activeCandidate.suggestedDecision;
    if (decision.verdict === 'DECLINE') {
      onDeclineCandidate(activeCandidate.id);
      return;
    }
    if (decision.verdict === 'ACCEPT OFFER') {
      onAcceptAndLock(activeCandidate.id);
      return;
    }
    if (decision.suggestedPriceBdt) {
      setPriceInput(String(decision.suggestedPriceBdt));
    }
    if (decision.suggestedDeliveryDate) {
      setDateInput(decision.suggestedDeliveryDate);
    }
    if (decision.suggestedNote) {
      setMessageInput(decision.suggestedNote);
    }
    setFormErrors([]);
  };

  const handleCounterSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const numericPrice = Number(priceInput);
    const numericQty = Number(qtyInput);
    const check = validateCounterOffer({
      unitPriceBdt: numericPrice,
      quantity: numericQty,
      deliveryDate: dateInput,
      message: messageInput,
    });
    if (!check.valid) {
      setFormErrors(check.errors);
      return;
    }
    setFormErrors([]);
    onSendCounterOffer(activeCandidate.id, {
      unitPriceBdt: numericPrice,
      quantity: numericQty,
      deliveryDate: dateInput,
      message: messageInput.trim(),
    });
    setMessageInput('');
  };

  const isLocked = lockedFactoryId === activeCandidate.id;
  const isDeclined = activeCandidate.status === 'declined';

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#F5EFE4]/75">
            Stage 2 · Direct 1-on-1 Exporter ↔ Subcontractor Negotiation
          </p>
          <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-semibold text-[#F5EFE4]">
            Direct Negotiation Hub ({order.subcontractNeed.toLocaleString('en-US')} pcs Single-Lot)
          </h2>
          <p className="mt-1 text-sm text-[#F5EFE4]/80">
            Compare verified candidate factories side-by-side, inspect Banglish terms, and negotiate unit price, capacity, and delivery directly—no artificial order splitting.
          </p>
        </div>
        <div className="text-xs text-[#F5EFE4]/80 bg-[#3F4D32] border border-[#6D805B]/50 rounded-xl px-4 py-2.5 shrink-0">
          All scores shown below are clearly labeled <span className="font-semibold text-[#F5EFE4]">Simulated Demo Scores</span>
        </div>
      </div>

      {/* Main Two-Column Negotiation Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Candidate Factories List */}
        <aside aria-label="Candidate subcontracting factories" className="lg:col-span-4 space-y-3.5">
          {candidates.map((factory) => {
            const selected = factory.id === activeCandidate.id;
            const econ = calculateOfferEconomics(
              factory.offeredPriceBdt,
              factory.capacityPcs,
              order.targetCmPriceBdt,
              factory.offeredDeliveryDate,
              order.buyerDeadlineIso
            );
            const locked = lockedFactoryId === factory.id;
            const declined = factory.status === 'declined';

            const isRisky = Boolean(factory.riskAlarm) || econ.deadlineBufferDays <= 0 || factory.onTimeRatePct < 80;

            return (
              <button
                key={factory.id}
                type="button"
                onClick={() => onSelectCandidate(factory.id)}
                aria-pressed={selected}
                className={`w-full text-left rounded-2xl p-4 sm:p-5 border transition-all duration-150 cursor-pointer ${
                  selected
                    ? 'bg-[#E5D9C3] text-[#242D1C] border-[#B76E50] ring-2 ring-[#B76E50]/65 shadow-md'
                    : isRisky
                      ? 'bg-[#E5D9C3]/95 text-[#242D1C] border-[#DC2626] hover:bg-[#E5D9C3]'
                      : 'bg-[#E5D9C3]/90 text-[#242D1C] border-[#CBBBA0] hover:bg-[#E5D9C3]'
                } ${declined ? 'opacity-65' : ''}`}
              >
                {isRisky && (
                  <div className="mb-2.5 rounded-lg bg-[#B91C1C] text-white px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>HIGH RISK ALARM · 0-Day Buffer · {factory.onTimeRatePct}% On-Time</span>
                  </div>
                )}

                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold text-[#8A4B32]">
                      {factory.demoTag}
                    </p>
                    <h3 className="mt-0.5 font-editorial text-lg font-semibold text-[#242D1C] leading-snug">
                      {factory.name}
                    </h3>
                  </div>
                  {locked ? (
                    <span className="rounded-lg bg-[#3F4D32] text-[#F5EFE4] px-2.5 py-1 text-[11px] font-bold whitespace-nowrap">
                      Deal Locked
                    </span>
                  ) : declined ? (
                    <span className="rounded-lg bg-[#242D1C] text-[#F5EFE4]/85 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap">
                      Declined
                    </span>
                  ) : factory.status === 'countered' ? (
                    <span className="rounded-lg bg-[#B76E50] text-[#F5EFE4] px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap">
                      Countered
                    </span>
                  ) : null}
                </div>

                <div className="mt-2 flex items-center gap-1.5 text-xs text-[#242D1C]/75">
                  <MapPin className="w-3.5 h-3.5 text-[#B76E50] shrink-0" aria-hidden="true" />
                  <span>
                    {factory.location} · {factory.distanceKm} km from Gazipur
                  </span>
                </div>

                <div className="mt-3 pt-3 border-t border-[#D7C8AC] grid grid-cols-2 gap-3">
                  <div>
                    <span className="block text-[11px] text-[#242D1C]/65">Current Offer</span>
                    <span className="font-mono text-base font-bold text-[#8A4B32] tabular-nums">
                      {formatUnitPrice(factory.offeredPriceBdt)}/pc
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-[#242D1C]/65">Ready Date</span>
                    <span
                      className={`font-mono text-sm font-bold tabular-nums ${
                        econ.deadlineBufferDays <= 0 ? 'text-[#B91C1C]' : 'text-[#242D1C]'
                      }`}
                    >
                      {formatShortDate(factory.offeredDeliveryDate)}
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#242D1C]/80 tabular-nums">
                  <span className={factory.onTimeRatePct < 80 ? 'font-bold text-[#B91C1C]' : ''}>
                    {factory.onTimeRatePct}% On-Time
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{factory.qcPassRatePct}% QC Pass</span>
                  <span aria-hidden="true">·</span>
                  <span className={`font-semibold ${econ.deadlineBufferDays <= 0 ? 'text-[#B91C1C]' : 'text-[#3F4D32]'}`}>
                    {econ.deadlineBufferDays}-day buffer
                  </span>
                </div>
              </button>
            );
          })}
        </aside>

        {/* Right Column: Active Factory Negotiation Workspace */}
        <section
          aria-label={`Negotiation workspace with ${activeCandidate.name}`}
          className="lg:col-span-8 space-y-5"
        >
          {/* Candidate Header & Deterministic Economics */}
          <div
            className={`rounded-2xl bg-[#E5D9C3] text-[#242D1C] border p-5 sm:p-6 shadow-xs ${
              activeCandidate.riskAlarm ? 'border-[#DC2626] ring-1 ring-[#DC2626]/30' : 'border-[#CBBBA0]'
            }`}
          >
            {activeCandidate.riskAlarm && (
              <div
                role="alert"
                className="mb-4 rounded-xl bg-[#B91C1C] text-white px-4 py-3 text-xs font-semibold flex items-start gap-2.5"
              >
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{activeCandidate.riskAlarm}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-[#D7C8AC]">
              <div className="flex items-start gap-3.5">
                <FactoryLoomArt className="w-12 h-12 shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-[#8A4B32]">
                    {activeCandidate.demoTag} · {activeCandidate.complianceStatus}
                  </p>
                  <h3 className="mt-0.5 font-editorial text-2xl font-semibold text-[#242D1C]">
                    {activeCandidate.name}
                  </h3>
                  <p className="mt-1 text-xs text-[#242D1C]/75">
                    {activeCandidate.location} ({activeCandidate.distanceKm} km) · {activeCandidate.sewingLinesFree} free sewing lines · {activeCandidate.recentNote}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onAcceptAndLock(activeCandidate.id)}
                  disabled={isLocked || isDeclined}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    isLocked
                      ? 'bg-[#3F4D32] text-[#F5EFE4] cursor-default'
                      : isDeclined
                        ? 'bg-[#E8DEC9] text-[#242D1C]/45 cursor-not-allowed'
                        : 'bg-[#B76E50] hover:bg-[#9A573C] text-[#F5EFE4] shadow-sm'
                  }`}
                >
                  <Handshake className="w-4 h-4" aria-hidden="true" />
                  <span>{isLocked ? 'Deal Locked' : 'Accept Offer & Lock Deal'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeclineCandidate(activeCandidate.id)}
                  disabled={isDeclined || isLocked}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    isDeclined || isLocked
                      ? 'border-[#D7C8AC] text-[#242D1C]/40 cursor-not-allowed'
                      : activeCandidate.riskAlarm
                        ? 'border-[#B91C1C] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2]'
                        : 'border-[#242D1C]/25 text-[#242D1C] hover:bg-[#E8DEC9]'
                  }`}
                >
                  <XCircle className="w-4 h-4" aria-hidden="true" />
                  <span>{isDeclined ? 'Declined' : 'Decline'}</span>
                </button>
              </div>
            </div>

            {/* Deterministic Numbers Grid */}
            <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-[#EFE6D5] p-3.5 border border-[#CBBBA0]">
                <span className="block text-[11px] text-[#242D1C]/65">Offered Rate</span>
                <span className="mt-0.5 block font-mono text-lg font-bold text-[#8A4B32] tabular-nums">
                  {formatUnitPrice(activeCandidate.offeredPriceBdt)}/pc
                </span>
                <span className="block text-[11px] text-[#242D1C]/70 tabular-nums">
                  {economics.variancePerPcBdt > 0
                    ? `+${formatUnitPrice(economics.variancePerPcBdt)} over target`
                    : economics.variancePerPcBdt < 0
                      ? `-${formatUnitPrice(Math.abs(economics.variancePerPcBdt))} under target`
                      : 'On target CM'}
                </span>
              </div>
              <div className="rounded-xl bg-[#EFE6D5] p-3.5 border border-[#CBBBA0]">
                <span className="block text-[11px] text-[#242D1C]/65">Total CM Value</span>
                <span className="mt-0.5 block font-mono text-lg font-bold text-[#242D1C] tabular-nums">
                  {formatBdt(economics.totalCostBdt)}
                </span>
                <span className="block text-[11px] text-[#242D1C]/70 tabular-nums">
                  Delta: {economics.totalBudgetDeltaBdt > 0 ? '+' : ''}
                  {formatBdt(economics.totalBudgetDeltaBdt)}
                </span>
              </div>
              <div
                className={`rounded-xl p-3.5 border ${
                  economics.deadlineBufferDays <= 0
                    ? 'bg-[#FEF2F2] border-[#DC2626]/50'
                    : 'bg-[#EFE6D5] border-[#CBBBA0]'
                }`}
              >
                <span className="block text-[11px] text-[#242D1C]/65">Handover Cushion</span>
                <span
                  className={`mt-0.5 block font-mono text-lg font-bold tabular-nums ${
                    economics.deadlineBufferDays <= 0 ? 'text-[#B91C1C]' : 'text-[#242D1C]'
                  }`}
                >
                  {economics.deadlineBufferDays} days
                </span>
                <span className="block text-[11px] text-[#242D1C]/70">
                  Ready {formatShortDate(activeCandidate.offeredDeliveryDate)}
                </span>
              </div>
              <div
                className={`rounded-xl p-3.5 border ${
                  activeCandidate.onTimeRatePct < 80
                    ? 'bg-[#FEF2F2] border-[#DC2626]/50'
                    : 'bg-[#EFE6D5] border-[#CBBBA0]'
                }`}
              >
                <span className="block text-[11px] text-[#242D1C]/65">Simulated Record</span>
                <span
                  className={`mt-0.5 block font-mono text-lg font-bold tabular-nums ${
                    activeCandidate.onTimeRatePct < 80 ? 'text-[#B91C1C]' : 'text-[#242D1C]'
                  }`}
                >
                  {activeCandidate.onTimeRatePct}% / {activeCandidate.qcPassRatePct}%
                </span>
                <span className="block text-[11px] text-[#242D1C]/70 tabular-nums">
                  On-Time · QC ({activeCandidate.completedOrders} orders)
                </span>
              </div>
            </div>
          </div>

          {/* Suggested Decision Expandable Card */}
          <SuggestedDecisionPanel
            key={`decision-${activeCandidate.id}`}
            decision={activeCandidate.suggestedDecision}
            onPrimaryAction={handlePrefillOrDecisionAction}
            actionCompleted={
              (activeCandidate.suggestedDecision.verdict === 'DECLINE' && isDeclined) ||
              (activeCandidate.suggestedDecision.verdict === 'ACCEPT OFFER' && isLocked)
            }
            actionCompletedLabel={
              activeCandidate.suggestedDecision.verdict === 'DECLINE'
                ? 'Candidate Declined'
                : 'Deal Locked'
            }
          />

          {/* Lengthy Banglish Initial Factory Message with TL;DR Toggle */}
          <TldrToggleCard
            key={`msg-${activeCandidate.id}`}
            title={`Factory Quote Message — ${activeCandidate.name}`}
            subtitle={`${activeCandidate.initialMessage.senderName} · ${activeCandidate.initialMessage.timestamp}`}
            fullText={activeCandidate.initialMessage.body}
            tldrBullets={activeCandidate.initialMessage.tldr || []}
            banglaFont
            tldrButtonLabel={`Toggle TL;DR summary for ${activeCandidate.name} message`}
          />

          {/* Live Negotiation Thread (Follow-up Counters & Synced Factory Replies) */}
          {(activeCandidate.messages.length > 0 || replyPendingForId === activeCandidate.id) && (
            <div className="rounded-2xl bg-[#3F4D32] border border-[#6D805B]/50 p-5 space-y-4">
              <h4 className="font-editorial text-lg font-semibold text-[#F5EFE4]">
                Live Negotiation Thread
              </h4>
              <div className="space-y-3.5">
                {activeCandidate.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-2xl p-4 border ${
                      msg.sender === 'exporter'
                        ? 'bg-[#2F3A25] border-[#6D805B]/50 ml-0 sm:ml-8'
                        : 'bg-[#475639] border-[#B76E50]/60 mr-0 sm:mr-8'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#F5EFE4]/75 mb-2">
                      <span className="font-semibold text-[#F5EFE4]">{msg.senderName}</span>
                      <span className="tabular-nums">{msg.timestamp}</span>
                    </div>
                    {(msg.priceBdt || msg.deliveryDate) && (
                      <div className="mb-2.5 flex flex-wrap items-center gap-2 text-xs font-mono text-[#F5EFE4] bg-[#242D1C]/45 rounded-lg px-3 py-1.5 tabular-nums">
                        {msg.priceBdt && <span>Rate: {formatUnitPrice(msg.priceBdt)}/pc</span>}
                        {msg.quantity && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{msg.quantity.toLocaleString('en-US')} pcs</span>
                          </>
                        )}
                        {msg.deliveryDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Target: {formatShortDate(msg.deliveryDate)}</span>
                          </>
                        )}
                      </div>
                    )}
                    <p className="font-bangla text-sm text-[#F5EFE4]/95 leading-relaxed whitespace-pre-line">
                      {msg.body}
                    </p>
                  </div>
                ))}

                {replyPendingForId === activeCandidate.id && (
                  <div className="rounded-2xl bg-[#475639] border border-[#F5EFE4]/20 p-4 flex items-center gap-2.5 text-xs text-[#F5EFE4]/85 mr-0 sm:mr-8">
                    <Clock className="w-4 h-4 text-[#B76E50] animate-spin" aria-hidden="true" />
                    <span>{activeCandidate.name} is replying in Banglish...</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Interactive Live Counter-Offer Form */}
          <form
            onSubmit={handleCounterSubmit}
            className="rounded-2xl bg-[#3F4D32] border border-[#6D805B]/55 p-5 sm:p-6 space-y-4"
            noValidate
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-editorial text-lg font-semibold text-[#F5EFE4]">
                  Send Direct Counter-Offer
                </h4>
                <p className="text-xs text-[#F5EFE4]/75">
                  Adjust unit CM price, volume, or handover date and message the factory owner directly in Banglish or English.
                </p>
              </div>
              {isLocked && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F5EFE4]">
                  <CheckCircle2 className="w-4 h-4 text-[#F5EFE4]" aria-hidden="true" />
                  Contract Locked
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label
                  htmlFor="counter-price"
                  className="block text-xs font-medium text-[#F5EFE4]/85 mb-1.5"
                >
                  Unit CM Price (৳/pc)
                </label>
                <input
                  id="counter-price"
                  type="number"
                  step="0.5"
                  min="20"
                  max="120"
                  value={priceInput}
                  onChange={(e) => setPriceInput(e.target.value)}
                  disabled={isDeclined}
                  className="w-full rounded-xl bg-[#E5D9C3] px-3.5 py-2.5 text-sm font-mono font-semibold text-[#242D1C] tabular-nums focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="counter-qty"
                  className="block text-xs font-medium text-[#F5EFE4]/85 mb-1.5"
                >
                  Quantity (pcs)
                </label>
                <input
                  id="counter-qty"
                  type="number"
                  step="1000"
                  min="1000"
                  max="150000"
                  value={qtyInput}
                  onChange={(e) => setQtyInput(e.target.value)}
                  disabled={isDeclined}
                  className="w-full rounded-xl bg-[#E5D9C3] px-3.5 py-2.5 text-sm font-mono font-semibold text-[#242D1C] tabular-nums focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="counter-date"
                  className="block text-xs font-medium text-[#F5EFE4]/85 mb-1.5"
                >
                  Target Delivery Date
                </label>
                <input
                  id="counter-date"
                  type="date"
                  value={dateInput}
                  onChange={(e) => setDateInput(e.target.value)}
                  disabled={isDeclined}
                  className="w-full rounded-xl bg-[#E5D9C3] px-3.5 py-2.5 text-sm font-mono font-semibold text-[#242D1C] tabular-nums focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="counter-message"
                className="block text-xs font-medium text-[#F5EFE4]/85 mb-1.5"
              >
                Bangla / Banglish / English Message
              </label>
              <textarea
                id="counter-message"
                rows={3}
                value={messageInput}
                onChange={(e) => setMessageInput(e.target.value)}
                disabled={isDeclined}
                placeholder="Write a direct note to the factory owner (or click 'Suggested Decision' above to pre-fill a counter)..."
                className="w-full rounded-xl bg-[#E5D9C3] px-4 py-3 text-sm font-bangla text-[#242D1C] placeholder:text-[#242D1C]/50 focus:outline-none"
              />
            </div>

            {formErrors.length > 0 && (
              <div
                role="alert"
                className="rounded-xl bg-[#8A4B32]/70 border border-[#F5EFE4]/25 px-4 py-3 text-xs text-[#F5EFE4] space-y-1"
              >
                {formErrors.map((err, i) => (
                  <p key={i} className="flex items-center gap-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{err}</span>
                  </p>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs text-[#F5EFE4]/75">
                Messages sync live with the Factory View mobile workspace.
              </span>
              <button
                type="submit"
                disabled={isDeclined || replyPendingForId === activeCandidate.id}
                className="inline-flex items-center gap-2 rounded-xl bg-[#B76E50] hover:bg-[#9A573C] disabled:opacity-50 text-[#F5EFE4] px-5 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>Send Counter-Offer</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};
