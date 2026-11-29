import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Send,
  Lock,
  Eye,
  AlertCircle,
  ArrowLeftRight,
  Star,
  ShieldAlert,
  Store,
  MapPin,
  Clock,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Layers,
} from 'lucide-react';
import type {
  ExporterTrackRecord,
  FactoryOrderProject,
  FactoryOutgoingRequest,
  MarketplacePartner,
  SubcontractorTrackRecord,
} from '../../types/bunon';
import {
  FACTORY_HISTORY_ROWS,
  SUPERVISOR_QUICK_CHIPS,
} from '../../data/demoData';
import { formatShortDate, formatUnitPrice, validateCounterOffer } from '../../logic/orderMath';
import { TldrToggleCard } from '../TldrToggleCard';
import { SuggestedDecisionPanel } from '../SuggestedDecisionPanel';
import { RatingCard } from '../RatingCard';
import { FactoryLoomArt } from '../VectorArt';
import { DeepMathAnalysis } from '../DeepMathAnalysis';

type FactoryTab = 'request' | 'pitch' | 'daily' | 'record' | 'math';

interface FactoryMobileViewProps {
  factoryOrders: FactoryOrderProject[];
  activeFactoryOrderId: string;
  onSelectFactoryOrder: (orderId: string) => void;
  exporterRecord: ExporterTrackRecord;
  subcontractorRecord: SubcontractorTrackRecord;
  verifiedExporters: MarketplacePartner[];
  outgoingRequests: FactoryOutgoingRequest[];
  jumpToMathSignal?: number;
  onFactoryAccept: (orderId: string) => void;
  onFactoryReject: (orderId: string) => void;
  onFactoryCounterOffer: (
    orderId: string,
    payload: {
      unitPriceBdt: number;
      deliveryDate: string;
      message: string;
    }
  ) => void;
  onSendCapacityRequest: (payload: {
    exporterId: string;
    exporterName: string;
    exporterLocation: string;
    availableLines: number;
    capacityPcs: number;
    proposedCmBdt: number;
    readyDate: string;
    garmentSpecialty: string;
    message: string;
  }) => void;
  onSendDailyUpdate: (
    orderId: string,
    payload: {
      message: string;
      translationNote: string;
      severity: 'normal' | 'warning';
      deltaPieces: number;
    }
  ) => void;
  onToggleSharePrivacy: () => void;
  onRateExporter: (payload: {
    overallStars: number;
    criteriaA: number;
    criteriaB: number;
    criteriaC: number;
    comment: string;
  }) => void;
  onSwitchToExporter: (targetStage?: 2 | 4 | 6) => void;
  onOpenMarketplace: () => void;
}

const FACTORY_TABS: { id: FactoryTab; short: string; label: string }[] = [
  { id: 'request', short: '01', label: 'Incoming Requests' },
  { id: 'pitch', short: '02', label: 'Request Exporters' },
  { id: 'daily', short: '03', label: 'Daily Floor Update' },
  { id: 'record', short: '04', label: 'Track Record & Rate' },
  { id: 'math', short: '05', label: 'Math & Margins' },
];

const FACTORY_SLIDE_VARIANTS = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 56 }),
  center: { opacity: 1, x: 0 },
  exit: (dir: number) => ({ opacity: 0, x: dir * -56 }),
};

export const FactoryMobileView: React.FC<FactoryMobileViewProps> = ({
  factoryOrders,
  activeFactoryOrderId,
  onSelectFactoryOrder,
  exporterRecord,
  subcontractorRecord,
  verifiedExporters,
  outgoingRequests,
  jumpToMathSignal = 0,
  onFactoryAccept,
  onFactoryReject,
  onFactoryCounterOffer,
  onSendCapacityRequest,
  onSendDailyUpdate,
  onToggleSharePrivacy,
  onRateExporter,
  onSwitchToExporter,
  onOpenMarketplace,
}) => {
  const [activeTab, setActiveTab] = useState<FactoryTab>('request');
  const [tabDirection, setTabDirection] = useState<1 | -1>(1);

  const activeOrder =
    factoryOrders.find((o) => o.id === activeFactoryOrderId) || factoryOrders[0];
  const otherFactoryOrders = factoryOrders.filter((o) => o.id !== activeOrder.id);
  const activeOrderIdx = Math.max(
    0,
    factoryOrders.findIndex((o) => o.id === activeOrder.id)
  );

  useEffect(() => {
    if (jumpToMathSignal > 0) {
      setTabDirection(1);
      setActiveTab('math');
    }
  }, [jumpToMathSignal]);

  const handleSelectTab = (nextTab: FactoryTab) => {
    const currentIdx = FACTORY_TABS.findIndex((t) => t.id === activeTab);
    const nextIdx = FACTORY_TABS.findIndex((t) => t.id === nextTab);
    setTabDirection(nextIdx >= currentIdx ? 1 : -1);
    setActiveTab(nextTab);
  };

  const handleSwitchFactoryOrder = (nextOrderId: string) => {
    const nextIdx = factoryOrders.findIndex((o) => o.id === nextOrderId);
    setTabDirection(nextIdx >= activeOrderIdx ? 1 : -1);
    onSelectFactoryOrder(nextOrderId);
  };

  const handlePrevFactoryOrder = () => {
    const prevIdx = (activeOrderIdx - 1 + factoryOrders.length) % factoryOrders.length;
    handleSwitchFactoryOrder(factoryOrders[prevIdx].id);
  };

  const handleNextFactoryOrder = () => {
    const nextIdx = (activeOrderIdx + 1) % factoryOrders.length;
    handleSwitchFactoryOrder(factoryOrders[nextIdx].id);
  };

  const [counterOpen, setCounterOpen] = useState(false);
  const [counterPrice, setCounterPrice] = useState(String(activeOrder.offeredPriceBdt));
  const [counterDate, setCounterDate] = useState(activeOrder.offeredDeliveryDate);
  const [counterMessage, setCounterMessage] = useState('');
  const [counterErrors, setCounterErrors] = useState<string[]>([]);

  useEffect(() => {
    setCounterOpen(false);
    setCounterPrice(
      String(activeOrder.suggestedDecision.suggestedPriceBdt ?? activeOrder.offeredPriceBdt)
    );
    setCounterDate(
      activeOrder.suggestedDecision.suggestedDeliveryDate ?? activeOrder.offeredDeliveryDate
    );
    setCounterMessage('');
    setCounterErrors([]);
  }, [activeOrder.id]);

  // Proactive Factory -> Exporter Capacity Request Form State
  const [selectedExporterId, setSelectedExporterId] = useState<string>(
    verifiedExporters[0]?.id || 'uttara-cotton'
  );
  const [pitchLines, setPitchLines] = useState('3');
  const [pitchQty, setPitchQty] = useState('35000');
  const [pitchCm, setPitchCm] = useState('41');
  const [pitchDate, setPitchDate] = useState('2027-01-14');
  const [pitchGarment, setPitchGarment] = useState('180 GSM Crew-Neck Cotton Tees');
  const [pitchMessage, setPitchMessage] = useState(
    'Assalamu Alaikum, amader Tongi verified knit unit e 3 ta sewing line available ache. AQL 2.5 clean QC saho on-time handover dite parbo.'
  );
  const [pitchError, setPitchError] = useState<string | null>(null);

  // Daily Floor Update State
  const [customUpdateText, setCustomUpdateText] = useState('');
  const [selectedChipIndex, setSelectedChipIndex] = useState<number | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const isLocked = activeOrder.isLocked;
  const isRejected = activeOrder.status === 'declined';

  const selectedExporter =
    verifiedExporters.find((e) => e.id === selectedExporterId) || verifiedExporters[0];

  const handlePrefillFactoryCounter = () => {
    setCounterOpen(true);
    if (activeOrder.suggestedDecision.suggestedPriceBdt) {
      setCounterPrice(String(activeOrder.suggestedDecision.suggestedPriceBdt));
    }
    if (activeOrder.suggestedDecision.suggestedDeliveryDate) {
      setCounterDate(activeOrder.suggestedDecision.suggestedDeliveryDate);
    }
    if (activeOrder.suggestedDecision.suggestedNote) {
      setCounterMessage(activeOrder.suggestedDecision.suggestedNote);
    }
    setCounterErrors([]);
  };

  const handleSubmitFactoryCounter = (event: React.FormEvent) => {
    event.preventDefault();
    const numericPrice = Number(counterPrice);
    const check = validateCounterOffer({
      unitPriceBdt: numericPrice,
      quantity: activeOrder.quantityPcs,
      deliveryDate: counterDate,
      message: counterMessage,
    });
    if (!check.valid) {
      setCounterErrors(check.errors);
      return;
    }
    setCounterErrors([]);
    onFactoryCounterOffer(activeOrder.id, {
      unitPriceBdt: numericPrice,
      deliveryDate: counterDate,
      message: counterMessage.trim(),
    });
    setCounterMessage('');
    setCounterOpen(false);
  };

  const handleSubmitCapacityPitch = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedExporter) return;
    const numericQty = Number(pitchQty);
    const numericCm = Number(pitchCm);
    const numericLines = Number(pitchLines);
    if (!Number.isFinite(numericQty) || numericQty < 1000) {
      setPitchError('Enter at least 1,000 pieces of available sewing capacity.');
      return;
    }
    if (!Number.isFinite(numericCm) || numericCm < 20 || numericCm > 250) {
      setPitchError('Enter a realistic proposed CM rate between ৳20 and ৳250/pc.');
      return;
    }
    if (!pitchMessage.trim()) {
      setPitchError('Add a short Banglish or English note describing your ready line capacity.');
      return;
    }
    setPitchError(null);
    onSendCapacityRequest({
      exporterId: selectedExporter.id,
      exporterName: selectedExporter.name,
      exporterLocation: selectedExporter.location,
      availableLines: Math.max(1, Math.round(numericLines || 2)),
      capacityPcs: Math.round(numericQty),
      proposedCmBdt: numericCm,
      readyDate: pitchDate,
      garmentSpecialty: pitchGarment.trim() || '180 GSM Cotton Knit',
      message: pitchMessage.trim(),
    });
  };

  const handlePickChip = (index: number) => {
    const chip = SUPERVISOR_QUICK_CHIPS[index];
    setSelectedChipIndex(index);
    setCustomUpdateText(chip.label);
    setUpdateError(null);
  };

  const handleSubmitDailyUpdate = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = customUpdateText.trim();
    if (!trimmed) {
      setUpdateError('Tap a quick Banglish chip or write a short floor update first.');
      return;
    }
    const matchedChip =
      selectedChipIndex !== null &&
      SUPERVISOR_QUICK_CHIPS[selectedChipIndex]?.label === trimmed
        ? SUPERVISOR_QUICK_CHIPS[selectedChipIndex]
        : null;

    const looksLikeDelay =
      /current nai|late|delay|problem|fuel|bondho/i.test(trimmed);

    onSendDailyUpdate(activeOrder.id, {
      message: trimmed,
      translationNote:
        matchedChip?.translation ||
        (looksLikeDelay
          ? 'Floor supervisor reported a disruption; run-rate alert flagged for exporter.'
          : 'Floor supervisor logged daily Banglish progress update.'),
      severity: matchedChip?.severity || (looksLikeDelay ? 'warning' : 'normal'),
      deltaPieces: matchedChip?.deltaPieces || (looksLikeDelay ? 1800 : 5200),
    });

    setCustomUpdateText('');
    setSelectedChipIndex(null);
    setUpdateError(null);
  };

  return (
    <div className="space-y-7">
      {/* Consistent Top Factory Workspace Bar (Matches Exporter Dashboard StageTimeline) */}
      <section
        aria-label="Factory dashboard header and navigation"
        className="rounded-2xl bg-[#3F4D32]/95 border border-[#6D805B]/45 px-5 py-4 sm:px-6 sm:py-5 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <FactoryLoomArt className="w-11 h-11 shrink-0" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h1 className="font-editorial text-xl sm:text-2xl font-semibold text-[#F5EFE4] leading-tight">
                  {subcontractorRecord.factoryName}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-lg bg-[#E5D9C3] text-[#242D1C] px-2.5 py-0.5 text-[11px] font-bold">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#8A4B32]" aria-hidden="true" />
                  Free Verified Factory
                </span>
              </div>
              <p className="mt-1 text-xs text-[#F5EFE4]/80 font-mono tabular-nums">
                {subcontractorRecord.verifiedPhone} · {subcontractorRecord.onTimeDeliveryPct}% On-Time · {subcontractorRecord.qcPassRatePct.toFixed(1)}% QC · ★{subcontractorRecord.avgRating.toFixed(2)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenMarketplace}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#B76E50] hover:bg-[#9A573C] text-white px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
            >
              <Store className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Browse Marketplace &amp; Lots</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onSwitchToExporter(activeTab === 'daily' ? 4 : activeTab === 'record' ? 6 : 2)
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2F3A25] hover:bg-[#242D1C] border border-[#E5D9C3]/20 text-[#F5EFE4] px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-[#B76E50]" aria-hidden="true" />
              <span>View Synced Exporter Side</span>
            </button>
          </div>
        </div>

        {/* Left-to-Right In-Progress Factory Orders Switcher (Matches Exporter Order Switcher) */}
        <div className="mt-4 pt-3.5 border-t border-[#E5D9C3]/15 flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Switch active in-progress factory orders"
            className="flex items-center gap-1.5 rounded-xl bg-[#2F3A25] p-1 border border-[#E5D9C3]/15 max-w-full overflow-x-auto"
          >
            <button
              type="button"
              onClick={handlePrevFactoryOrder}
              aria-label="Previous in-progress factory order"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-[#F5EFE4]/80 hover:text-white hover:bg-[#3F4D32] transition-colors shrink-0 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-1">
              {factoryOrders.map((order) => {
                const isCurrent = order.id === activeOrder.id;
                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => handleSwitchFactoryOrder(order.id)}
                    aria-pressed={isCurrent}
                    className={`relative rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition-colors duration-150 whitespace-nowrap cursor-pointer inline-flex items-center gap-2 ${
                      isCurrent
                        ? 'text-[#242D1C]'
                        : 'text-[#F5EFE4]/80 hover:text-[#F5EFE4] hover:bg-[#3F4D32]/80'
                    }`}
                  >
                    {isCurrent && (
                      <motion.span
                        layoutId="activeFactoryOrderPill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-lg bg-[#E5D9C3] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{order.shortName}</span>
                    <span
                      className={`relative z-10 text-[10px] font-mono px-1.5 py-0.5 rounded-md ${
                        isCurrent
                          ? 'bg-[#3F4D32] text-[#F5EFE4]'
                          : 'bg-[#242D1C]/80 text-[#E5D9C3]/80'
                      }`}
                    >
                      {order.isLocked ? 'Active' : order.status === 'declined' ? 'Closed' : 'Quote'}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleNextFactoryOrder}
              aria-label="Next in-progress factory order"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-[#F5EFE4]/80 hover:text-white hover:bg-[#3F4D32] transition-colors shrink-0 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="inline-flex items-center gap-2 rounded-xl bg-[#2F3A25]/90 border border-[#E5D9C3]/20 px-3 py-1.5 text-xs text-[#F5EFE4]/90 font-mono">
            <Layers className="w-3.5 h-3.5 text-[#E5D9C3]" aria-hidden="true" />
            <span>
              {activeOrder.orderCode} · {activeOrder.progressLabel}
            </span>
          </div>
        </div>

        {/* Uniformly Spaced Single-Line 5-Step Factory Navigation Bar */}
        <nav aria-label="Factory dashboard sections" className="mt-3.5 pt-3.5 border-t border-[#E5D9C3]/15">
          <ol className="flex flex-wrap lg:flex-nowrap items-center gap-y-2 gap-x-2 lg:gap-x-3">
            {FACTORY_TABS.map((tab, index) => {
              const active = activeTab === tab.id;
              return (
                <React.Fragment key={tab.id}>
                  <li className="shrink-0">
                    <button
                      type="button"
                      onClick={() => handleSelectTab(tab.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`relative rounded-xl px-3 py-2 text-left transition-colors duration-150 inline-flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                        active
                          ? 'text-white'
                          : 'text-[#F5EFE4]/80 hover:bg-[#2F3A25]/80 hover:text-[#F5EFE4]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="activeFactoryTabPill"
                          transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                          className="absolute inset-0 rounded-xl bg-[#B76E50] shadow-xs"
                        />
                      )}
                      <span
                        className={`relative z-10 flex h-6 w-6 items-center justify-center rounded-md text-[11px] font-mono font-bold shrink-0 transition-colors ${
                          active
                            ? 'bg-[#E5D9C3] text-[#8A4B32]'
                            : 'bg-[#2F3A25] text-[#F5EFE4]/80'
                        }`}
                      >
                        {tab.short}
                      </span>
                      <span className="relative z-10 text-xs sm:text-sm font-medium">
                        {tab.label}
                      </span>
                    </button>
                  </li>
                  {index < FACTORY_TABS.length - 1 && (
                    <li
                      aria-hidden="true"
                      className="hidden lg:block flex-1 min-w-3 h-px bg-[#E5D9C3]/25"
                    />
                  )}
                </React.Fragment>
              );
            })}
          </ol>
        </nav>
      </section>

      {/* Directional Sliding Factory Workspace Tabs */}
      <div className="overflow-x-clip">
        <AnimatePresence mode="wait" custom={tabDirection}>
          <motion.div
            key={`${activeTab}-${activeOrder.id}`}
            custom={tabDirection}
            variants={FACTORY_SLIDE_VARIANTS}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* TAB 1: INCOMING EXPORTER REQUESTS (Consistent 2-Column Editorial Layout) */}
            {activeTab === 'request' && (
              <div className="space-y-6">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#F5EFE4]/80">
                      Factory Workspace 01 · Incoming Subcontract Invitations · {activeOrder.orderCode}
                    </p>
                    <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-semibold text-[#F5EFE4]">
                      Incoming Exporter Quote &amp; Payment Verification
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSelectTab('pitch')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#E5D9C3] hover:bg-[#EFE6D5] text-[#242D1C] px-4 py-2 text-xs font-bold whitespace-nowrap cursor-pointer self-start md:self-auto"
                  >
                    <span>Want more orders? Pitch Verified Exporters</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#8A4B32]" aria-hidden="true" />
                  </button>
                </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Exporter Payment Trust Card + Order Details */}
            <div className="lg:col-span-6 space-y-5">
              <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 sm:p-6 space-y-4 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#8A4B32]">
                    {activeOrder.progressLabel} · Verified Exporter
                  </span>
                  <span className="rounded-lg bg-[#3F4D32] text-[#F5EFE4] px-2.5 py-1 text-xs font-bold">
                    {isLocked ? 'Deal Locked' : isRejected ? 'Rejected' : 'Active Quote'}
                  </span>
                </div>

                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-editorial text-2xl font-semibold text-[#242D1C]">
                      {activeOrder.exporterName}
                    </h3>
                    <p className="text-xs text-[#242D1C]/75 mt-0.5">
                      {activeOrder.exporterLocation} · {activeOrder.exporterVerifiedOrdersPaid} verified platform payouts
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-xl bg-[#B76E50] text-white px-3 py-1.5 font-mono text-sm font-bold shrink-0">
                    <Star className="w-3.5 h-3.5 fill-white" aria-hidden="true" />
                    {activeOrder.exporterRating.toFixed(2)}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3">
                    <span className="block text-[11px] text-[#242D1C]/65">Pays On Time</span>
                    <span className="mt-0.5 block font-mono text-lg font-bold text-[#8A4B32] tabular-nums">
                      {activeOrder.exporterOnTimePayPct}%
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3">
                    <span className="block text-[11px] text-[#242D1C]/65">Avg Payout</span>
                    <span className="mt-0.5 block font-mono text-lg font-bold text-[#242D1C] tabular-nums">
                      {activeOrder.exporterAvgPayDays} days
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3">
                    <span className="block text-[11px] text-[#242D1C]/65">Current Rate</span>
                    <span className="mt-0.5 block font-mono text-lg font-bold text-[#3F4D32] tabular-nums">
                      {formatUnitPrice(activeOrder.offeredPriceBdt)}/pc
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#CBBBA0] flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#242D1C]/80">
                  <span>
                    Volume: {activeOrder.quantityPcs.toLocaleString('en-US')} pcs · {activeOrder.gsmSpec}
                  </span>
                  <span>Ready Target: {formatShortDate(activeOrder.offeredDeliveryDate)}</span>
                </div>
              </div>

              <TldrToggleCard
                title={`Order #${activeOrder.orderCode} Request Details`}
                subtitle={`${activeOrder.quantityPcs.toLocaleString('en-US')} ${activeOrder.productTitle}`}
                fullText={activeOrder.requestFullText}
                tldrBullets={activeOrder.requestTldr}
                surface="cream"
                tldrButtonLabel="Toggle TL;DR summary for incoming factory order request"
              />
            </div>

            {/* Right Column: Suggested Decision + Actions + Synced Thread + Other Incoming Requests */}
            <div className="lg:col-span-6 space-y-5">
              <SuggestedDecisionPanel
                decision={activeOrder.suggestedDecision}
                onPrimaryAction={handlePrefillFactoryCounter}
                actionCompleted={isLocked}
                actionCompletedLabel="Deal Locked"
                buttonLabel="Suggested Decision (Factory)"
              />

              {/* Primary Actions Card */}
              <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 space-y-4 shadow-xs">
                <div>
                  <h3 className="font-editorial text-lg font-semibold text-[#242D1C]">
                    Respond Directly to {activeOrder.exporterName}
                  </h3>
                  <p className="text-xs text-[#242D1C]/75">
                    {activeOrder.syncedToExporterOrderId
                      ? 'Accept, counter-offer, or decline—every action syncs live to Exporter Stage 2.'
                      : 'Accept, counter-offer, or decline—status updates immediately across your factory order board.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onFactoryAccept(activeOrder.id)}
                    disabled={isLocked || isRejected}
                    className="min-h-[46px] rounded-xl bg-[#3F4D32] hover:bg-[#2F3A25] disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>{isLocked ? 'Deal Locked' : 'Accept & Lock'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCounterOpen((prev) => !prev)}
                    disabled={isRejected}
                    className="min-h-[46px] rounded-xl bg-[#B76E50] hover:bg-[#9A573C] disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{counterOpen ? 'Hide Counter Form' : 'Send Counter-Offer'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onFactoryReject(activeOrder.id)}
                    disabled={isRejected || isLocked}
                    className="min-h-[46px] rounded-xl bg-[#EFE6D5] hover:bg-[#D7C8AC] disabled:opacity-50 text-[#242D1C] border border-[#CBBBA0] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" aria-hidden="true" />
                    <span>{isRejected ? 'Rejected' : 'Decline'}</span>
                  </button>
                </div>

                {counterOpen && !isRejected && (
                  <form
                    onSubmit={handleSubmitFactoryCounter}
                    className="pt-4 border-t border-[#CBBBA0] space-y-3"
                    noValidate
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="factory-counter-price"
                          className="block text-xs font-semibold text-[#242D1C]/80 mb-1"
                        >
                          Counter Rate (৳/pc)
                        </label>
                        <input
                          id="factory-counter-price"
                          type="number"
                          step="0.5"
                          value={counterPrice}
                          onChange={(e) => setCounterPrice(e.target.value)}
                          className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-2.5 text-sm font-mono font-bold text-[#242D1C] tabular-nums"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="factory-counter-date"
                          className="block text-xs font-semibold text-[#242D1C]/80 mb-1"
                        >
                          Ready Handover Date
                        </label>
                        <input
                          id="factory-counter-date"
                          type="date"
                          value={counterDate}
                          onChange={(e) => setCounterDate(e.target.value)}
                          className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-2.5 text-sm font-mono font-bold text-[#242D1C] tabular-nums"
                        />
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="factory-counter-msg"
                        className="block text-xs font-semibold text-[#242D1C]/80 mb-1"
                      >
                        Banglish / English Message to Exporter
                      </label>
                      <textarea
                        id="factory-counter-msg"
                        rows={3}
                        value={counterMessage}
                        onChange={(e) => setCounterMessage(e.target.value)}
                        placeholder="Write your rate & schedule note in Banglish..."
                        className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-2.5 text-xs font-bangla text-[#242D1C]"
                      />
                    </div>
                    {counterErrors.length > 0 && (
                      <div role="alert" className="text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#DC2626] rounded-xl p-2.5">
                        {counterErrors[0]}
                      </div>
                    )}
                    <button
                      type="submit"
                      className="w-full min-h-[44px] rounded-xl bg-[#B76E50] hover:bg-[#9A573C] text-white text-xs font-bold cursor-pointer"
                    >
                      Send Counter to {activeOrder.exporterName}
                    </button>
                  </form>
                )}
              </div>

              {/* Synced Messages Preview */}
              {activeOrder.messages.length > 0 && (
                <div className="rounded-2xl bg-[#3F4D32] border border-[#6D805B]/50 p-5 space-y-3">
                  <p className="font-editorial text-lg font-semibold text-[#F5EFE4]">
                    Synced Negotiation Thread ({activeOrder.messages.length})
                  </p>
                  {activeOrder.messages.map((msg) => (
                    <div
                      key={msg.id}
                      className="rounded-xl bg-[#E5D9C3] text-[#242D1C] p-3.5 text-xs space-y-1 border border-[#CBBBA0]"
                    >
                      <div className="flex justify-between text-[#242D1C]/70">
                        <span className="font-bold text-[#242D1C]">{msg.senderName}</span>
                        <span>{msg.timestamp}</span>
                      </div>
                      <p className="font-bangla text-[#242D1C]/90 leading-relaxed">{msg.body}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* Additional Incoming Requests & In-Progress Orders Queue (fills right-column space cleanly) */}
              <div className="rounded-2xl bg-[#3F4D32] border border-[#6D805B]/50 p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#E5D9C3]/80">
                      Multi-Order Factory Queue
                    </p>
                    <h3 className="font-editorial text-lg font-semibold text-[#F5EFE4]">
                      Other Incoming Requests &amp; Active Orders ({otherFactoryOrders.length})
                    </h3>
                  </div>
                  <span className="rounded-lg bg-[#2F3A25] border border-[#E5D9C3]/20 text-[#E5D9C3] px-2.5 py-1 text-[11px] font-mono font-bold">
                    {factoryOrders.length} Total
                  </span>
                </div>

                <div className="space-y-3">
                  {otherFactoryOrders.map((ord) => (
                    <article
                      key={ord.id}
                      className="rounded-xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11px] font-bold text-[#8A4B32]">
                              #{ord.orderCode}
                            </span>
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                ord.isLocked
                                  ? 'bg-[#3F4D32] text-[#F5EFE4]'
                                  : 'bg-[#B76E50] text-white'
                              }`}
                            >
                              {ord.progressLabel}
                            </span>
                          </div>
                          <h4 className="mt-1 font-editorial text-base font-semibold text-[#242D1C]">
                            {ord.shortName} · {ord.exporterName}
                          </h4>
                          <p className="text-xs text-[#242D1C]/75">
                            {ord.quantityPcs.toLocaleString('en-US')} pcs · {ord.gsmSpec} · Due {formatShortDate(ord.offeredDeliveryDate)}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="block font-mono text-sm font-bold text-[#3F4D32] tabular-nums">
                            {formatUnitPrice(ord.offeredPriceBdt)}/pc
                          </span>
                          <span className="block text-[11px] font-mono text-[#8A4B32]">
                            {ord.exporterOnTimePayPct}% pay · {ord.exporterAvgPayDays}d
                          </span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-[#CBBBA0] flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-[#242D1C]/75 font-mono">
                          {ord.sewingLinesAllocated} lines · ★{ord.exporterRating.toFixed(2)} exporter rating
                        </span>
                        <button
                          type="button"
                          onClick={() => handleSwitchFactoryOrder(ord.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#3F4D32] hover:bg-[#2F3A25] text-[#F5EFE4] px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer"
                        >
                          <span>{ord.isLocked ? 'Open Active Order' : 'Inspect & Respond'}</span>
                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PROACTIVE FACTORY -> EXPORTER CAPACITY REQUESTS */}
      {activeTab === 'pitch' && (
        <div className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#F5EFE4]/80">
                Factory Workspace 02 · Direct Capacity Pitch to Verified Exporters
              </p>
              <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-semibold text-[#F5EFE4]">
                Send Subcontract Request to Exporters
              </h2>
              <p className="mt-1 text-sm text-[#F5EFE4]/80">
                Check verified payout speed and Red Payment Risk Alarms before pitching your idle sewing lines directly to exporters.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenMarketplace}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#B76E50] hover:bg-[#9A573C] text-white px-4 py-2.5 text-xs font-bold whitespace-nowrap cursor-pointer shrink-0"
            >
              <Store className="w-4 h-4" aria-hidden="true" />
              <span>Open Full Marketplace &amp; Unsold Lots</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Select Verified Exporter */}
            <aside className="lg:col-span-5 space-y-3.5" aria-label="Verified Exporters to Pitch">
              {verifiedExporters.map((exp) => {
                const isSelected = exp.id === selectedExporter?.id;
                const hasRisk = Boolean(exp.riskAlarm);
                return (
                  <button
                    key={exp.id}
                    type="button"
                    onClick={() => {
                      setSelectedExporterId(exp.id);
                      setPitchError(null);
                    }}
                    aria-pressed={isSelected}
                    className={`w-full text-left rounded-2xl p-4 sm:p-5 border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#E5D9C3] text-[#242D1C] border-[#B76E50] ring-2 ring-[#B76E50]/65 shadow-md'
                        : hasRisk
                          ? 'bg-[#E5D9C3]/95 text-[#242D1C] border-[#DC2626] hover:bg-[#E5D9C3]'
                          : 'bg-[#E5D9C3]/90 text-[#242D1C] border-[#CBBBA0] hover:bg-[#E5D9C3]'
                    }`}
                  >
                    {hasRisk && (
                      <div className="mb-2.5 rounded-lg bg-[#B91C1C] text-white px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{exp.riskAlarm}</span>
                      </div>
                    )}

                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-semibold text-[#8A4B32]">{exp.demoTag}</p>
                        <h3 className="font-editorial text-lg font-semibold text-[#242D1C]">
                          {exp.name}
                        </h3>
                        <p className="mt-0.5 text-xs text-[#242D1C]/70 inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-[#B76E50]" aria-hidden="true" />
                          {exp.location}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-xs font-bold shrink-0 ${
                          hasRisk ? 'bg-[#B91C1C] text-white' : 'bg-[#B76E50] text-white'
                        }`}
                      >
                        <Star className="w-3 h-3 fill-white" aria-hidden="true" />
                        {exp.verifiedRating.toFixed(2)}
                      </span>
                    </div>

                    <div className="mt-3 pt-3 border-t border-[#CBBBA0] grid grid-cols-3 gap-2 text-xs tabular-nums">
                      <div>
                        <span className="block text-[10px] text-[#242D1C]/65">On-Time Pay</span>
                        <span className={`font-mono font-bold ${hasRisk ? 'text-[#B91C1C]' : 'text-[#242D1C]'}`}>
                          {exp.onTimePct}%
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[#242D1C]/65">Avg Payout</span>
                        <span className={`font-mono font-bold ${hasRisk ? 'text-[#B91C1C]' : 'text-[#242D1C]'}`}>
                          {exp.avgPaymentDays} days
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[#242D1C]/65">Verified Paid</span>
                        <span className="font-mono font-bold text-[#8A4B32]">
                          ৳{((exp.totalPaidLakhsBdt || 0) / 100).toFixed(2)} Cr
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </aside>

            {/* Right Column: Compose Capacity Request + Sent Requests Log */}
            <div className="lg:col-span-7 space-y-5">
              <form
                onSubmit={handleSubmitCapacityPitch}
                className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 sm:p-6 space-y-4 shadow-xs"
                noValidate
              >
                <div className="pb-3.5 border-b border-[#CBBBA0] flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#8A4B32]">
                      Direct Factory → Exporter Request
                    </p>
                    <h3 className="font-editorial text-xl font-semibold text-[#242D1C]">
                      Pitch Available Lines to {selectedExporter?.name}
                    </h3>
                  </div>
                  {selectedExporter?.riskAlarm && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[#B91C1C] text-white px-2.5 py-1 text-[11px] font-bold">
                      <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                      Payment Risk Caution
                    </span>
                  )}
                </div>

                {selectedExporter?.riskAlarm && (
                  <div
                    role="alert"
                    className="rounded-xl bg-[#FEF2F2] border border-[#DC2626] px-4 py-3 text-xs text-[#991B1B] font-medium flex items-start gap-2"
                  >
                    <ShieldAlert className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Bunon Red Risk Guardrail: {selectedExporter.name} has a slow-payment record ({selectedExporter.avgPaymentDays}-day avg). Consider requiring 50% advance or pitching Uttara Cotton House / Gazipur Knit instead.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label htmlFor="pitch-lines" className="block text-xs font-semibold text-[#242D1C]/80 mb-1">
                      Free Lines
                    </label>
                    <input
                      id="pitch-lines"
                      type="number"
                      min="1"
                      max="20"
                      value={pitchLines}
                      onChange={(e) => setPitchLines(e.target.value)}
                      className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3 py-2.5 text-sm font-mono font-bold text-[#242D1C]"
                    />
                  </div>
                  <div>
                    <label htmlFor="pitch-qty" className="block text-xs font-semibold text-[#242D1C]/80 mb-1">
                      Capacity (pcs)
                    </label>
                    <input
                      id="pitch-qty"
                      type="number"
                      step="1000"
                      min="1000"
                      value={pitchQty}
                      onChange={(e) => setPitchQty(e.target.value)}
                      className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3 py-2.5 text-sm font-mono font-bold text-[#242D1C]"
                    />
                  </div>
                  <div>
                    <label htmlFor="pitch-cm" className="block text-xs font-semibold text-[#242D1C]/80 mb-1">
                      Proposed CM (৳/pc)
                    </label>
                    <input
                      id="pitch-cm"
                      type="number"
                      step="0.5"
                      value={pitchCm}
                      onChange={(e) => setPitchCm(e.target.value)}
                      className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3 py-2.5 text-sm font-mono font-bold text-[#8A4B32]"
                    />
                  </div>
                  <div>
                    <label htmlFor="pitch-date" className="block text-xs font-semibold text-[#242D1C]/80 mb-1">
                      Ready By
                    </label>
                    <input
                      id="pitch-date"
                      type="date"
                      value={pitchDate}
                      onChange={(e) => setPitchDate(e.target.value)}
                      className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3 py-2.5 text-xs font-mono font-bold text-[#242D1C]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="pitch-garment" className="block text-xs font-semibold text-[#242D1C]/80 mb-1">
                    Garment Line Specialty
                  </label>
                  <input
                    id="pitch-garment"
                    type="text"
                    value={pitchGarment}
                    onChange={(e) => setPitchGarment(e.target.value)}
                    className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-2.5 text-sm text-[#242D1C]"
                  />
                </div>

                <div>
                  <label htmlFor="pitch-message" className="block text-xs font-semibold text-[#242D1C]/80 mb-1">
                    Banglish / English Capacity Request Message
                  </label>
                  <textarea
                    id="pitch-message"
                    rows={3}
                    value={pitchMessage}
                    onChange={(e) => setPitchMessage(e.target.value)}
                    className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-2.5 text-sm font-bangla text-[#242D1C]"
                  />
                </div>

                {pitchError && (
                  <div role="alert" className="rounded-xl bg-[#FEF2F2] border border-[#DC2626] px-3.5 py-2.5 text-xs text-[#991B1B] flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{pitchError}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="text-xs text-[#242D1C]/75">
                    Includes your verified {subcontractorRecord.onTimeDeliveryPct}% On-Time &amp; {subcontractorRecord.qcPassRatePct.toFixed(1)}% QC badge automatically.
                  </span>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 rounded-xl bg-[#B76E50] hover:bg-[#9A573C] text-white px-5 py-2.5 text-sm font-bold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span>Send Request to Exporter</span>
                  </button>
                </div>
              </form>

              {/* Sent Capacity Requests Tracker */}
              <div className="rounded-2xl bg-[#3F4D32] border border-[#6D805B]/50 p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-editorial text-lg font-semibold text-[#F5EFE4]">
                    Sent Capacity Requests ({outgoingRequests.length})
                  </h3>
                  <span className="text-xs text-[#F5EFE4]/75">Direct to Exporter Desk</span>
                </div>

                <div className="space-y-3">
                  {outgoingRequests.map((req) => (
                    <article
                      key={req.id}
                      className="rounded-xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-4 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="font-editorial text-base font-semibold text-[#242D1C]">
                            {req.exporterName}
                          </h4>
                          <p className="text-xs text-[#242D1C]/70">
                            {req.garmentSpecialty} · {req.availableLines} lines · {req.capacityPcs.toLocaleString('en-US')} pcs
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#3F4D32] text-[#F5EFE4] px-2.5 py-1 text-[11px] font-bold">
                          <Clock className="w-3 h-3 text-[#E5D9C3]" aria-hidden="true" />
                          {req.status === 'under_review' ? 'Under Review' : 'Request Sent'}
                        </span>
                      </div>
                      <p className="font-bangla text-xs text-[#242D1C]/85 bg-[#EFE6D5] border border-[#CBBBA0] rounded-lg px-3 py-2">
                        “{req.message}”
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#242D1C]/75">
                        <span className="font-bold text-[#8A4B32]">
                          Proposed: {formatUnitPrice(req.proposedCmBdt)}/pc · Ready {formatShortDate(req.readyDate)}
                        </span>
                        <span>{req.sentAt}</span>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: FLOOR SUPERVISOR DAILY UPDATE (Consistent 2-Column Layout) */}
      {activeTab === 'daily' && (
        <div className="space-y-6">
          <div>
            <p className="text-xs font-semibold text-[#F5EFE4]/80">
              Factory Workspace 03 · Bangla / Banglish Floor Check-In · #{activeOrder.orderCode} ({activeOrder.shortName})
            </p>
            <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-semibold text-[#F5EFE4]">
              Daily Floor Updates ({activeOrder.syncedToExporterOrderId ? 'Live Synced to Exporter Stage 4' : activeOrder.exporterName})
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-6 rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 sm:p-6 space-y-4 shadow-xs">
              <div>
                <h3 className="font-editorial text-xl font-semibold text-[#242D1C]">
                  One-Tap Banglish Quick Updates
                </h3>
                <p className="text-xs text-[#242D1C]/75 mt-0.5">
                  Report progress or power outages early on {activeOrder.shortName} so external faults never penalize your on-time score.
                </p>
              </div>

              <div className="flex flex-col gap-2">
                {SUPERVISOR_QUICK_CHIPS.map((chip, idx) => {
                  const active = selectedChipIndex === idx;
                  const isRiskChip = chip.severity === 'warning';
                  return (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => handlePickChip(idx)}
                      className={`min-h-[46px] w-full text-left rounded-xl px-3.5 py-2.5 font-bangla text-sm font-medium border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        active
                          ? isRiskChip
                            ? 'bg-[#B91C1C] border-[#FCA5A5] text-white'
                            : 'bg-[#B76E50] border-[#9A573C] text-white'
                          : isRiskChip
                            ? 'bg-[#FEF2F2] border-[#DC2626] text-[#991B1B] hover:bg-[#FEE2E2]'
                            : 'bg-[#EFE6D5] border-[#CBBBA0] text-[#242D1C] hover:bg-white'
                      }`}
                    >
                      <span>“{chip.label}”</span>
                      {isRiskChip && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-sans font-bold shrink-0 ${
                            active ? 'bg-white text-[#991B1B]' : 'bg-[#B91C1C] text-white'
                          }`}
                        >
                          <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                          Risk Alert
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleSubmitDailyUpdate} className="space-y-3 pt-2 border-t border-[#CBBBA0]" noValidate>
                <div>
                  <label
                    htmlFor="supervisor-custom-update"
                    className="block text-xs font-semibold text-[#242D1C]/80 mb-1.5"
                  >
                    Message to Send (Editable)
                  </label>
                  <textarea
                    id="supervisor-custom-update"
                    rows={3}
                    value={customUpdateText}
                    onChange={(e) => {
                      setCustomUpdateText(e.target.value);
                      setUpdateError(null);
                    }}
                    placeholder="Type Bangla or Banglish daily floor update..."
                    className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-3 text-sm font-bangla text-[#242D1C] placeholder:text-[#242D1C]/50"
                  />
                </div>

                {updateError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-[#FEF2F2] border border-[#DC2626] px-3 py-2 text-xs text-[#991B1B] flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{updateError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full min-h-[46px] rounded-xl bg-[#B76E50] hover:bg-[#9A573C] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {activeOrder.syncedToExporterOrderId
                      ? 'Send Daily Update to Exporter Stage 4'
                      : `Log Floor Update for ${activeOrder.shortName}`}
                  </span>
                </button>
              </form>
            </div>

            <div className="lg:col-span-6 rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 sm:p-6 space-y-3.5 shadow-xs">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#CBBBA0]">
                <h3 className="font-editorial text-xl font-semibold text-[#242D1C]">
                  Recent Floor Logs Sent ({activeOrder.dailyUpdates.length})
                </h3>
                {activeOrder.syncedToExporterOrderId && (
                  <button
                    type="button"
                    onClick={() => onSwitchToExporter(4)}
                    className="text-xs font-bold text-[#8A4B32] hover:underline cursor-pointer"
                  >
                    Inspect on Exporter Stage 4 ↗
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {[...activeOrder.dailyUpdates].reverse().map((u) => {
                  const isWarn = u.severity === 'warning';
                  return (
                    <div
                      key={u.id}
                      className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
                        isWarn
                          ? 'bg-[#FEF2F2] border-[#DC2626] text-[#7F1D1D]'
                          : 'bg-[#EFE6D5] border-[#CBBBA0] text-[#242D1C]'
                      }`}
                    >
                      <div className="flex justify-between items-center">
                        <span className="font-mono font-bold inline-flex items-center gap-1">
                          {isWarn && <ShieldAlert className="w-3.5 h-3.5 text-[#B91C1C]" aria-hidden="true" />}
                          {u.dayLabel} · {u.supervisorName}
                        </span>
                        <span className="opacity-75">{u.dateLabel}</span>
                      </div>
                      <p className="font-bangla text-sm">“{u.message}”</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: TRACK RECORD & RATE EXPORTER (Consistent 2-Column Layout) */}
      {activeTab === 'record' && (
        <div className="space-y-6">
          <div>
            <p className="text-xs font-semibold text-[#F5EFE4]/80">
              Factory Workspace 04 · Verified Reputation &amp; Exporter Rating
            </p>
            <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-semibold text-[#F5EFE4]">
              My Verified Track Record &amp; Rate Exporter
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Own Track Record + Privacy + History */}
            <div className="lg:col-span-6 space-y-5">
              <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 sm:p-6 space-y-4 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-editorial text-xl font-semibold text-[#242D1C]">
                      {subcontractorRecord.factoryName}
                    </h3>
                    <span className="text-xs font-mono text-[#242D1C]/65">
                      {subcontractorRecord.tradeLicenceId} · Simulated Demo Ledger
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-1 rounded-xl bg-[#B76E50] text-white px-3 py-1.5 text-sm font-mono font-bold tabular-nums">
                    <Star className="w-3.5 h-3.5 fill-white" aria-hidden="true" />
                    <span>{subcontractorRecord.avgRating.toFixed(2)}</span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3 text-center">
                    <span className="block font-mono text-2xl font-bold text-[#242D1C] tabular-nums">
                      {subcontractorRecord.verifiedOrdersCompleted}
                    </span>
                    <span className="block text-[11px] text-[#242D1C]/70">Verified Orders</span>
                  </div>
                  <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3 text-center">
                    <span className="block font-mono text-2xl font-bold text-[#8A4B32] tabular-nums">
                      {subcontractorRecord.onTimeDeliveryPct}%
                    </span>
                    <span className="block text-[11px] text-[#242D1C]/70">On-Time</span>
                  </div>
                  <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3 text-center">
                    <span className="block font-mono text-2xl font-bold text-[#3F4D32] tabular-nums">
                      {subcontractorRecord.qcPassRatePct.toFixed(1)}%
                    </span>
                    <span className="block text-[11px] text-[#242D1C]/70">QC Pass</span>
                  </div>
                </div>

                {subcontractorRecord.latestExporterRating && (
                  <div className="rounded-xl bg-[#EFE6D5] border border-[#B76E50] p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#8A4B32]">
                        New Rating From {exporterRecord.companyName}
                      </span>
                      <span className="font-mono font-bold text-[#242D1C] inline-flex items-center gap-1">
                        <Star className="w-3.5 h-3.5 fill-[#B76E50] text-[#B76E50]" aria-hidden="true" />
                        {subcontractorRecord.latestExporterRating.overallStars.toFixed(1)}/5
                      </span>
                    </div>
                    <p className="font-bangla text-xs sm:text-sm text-[#242D1C]/90">
                      “{subcontractorRecord.latestExporterRating.comment}”
                    </p>
                  </div>
                )}

                <p className="text-xs text-[#242D1C]/80 leading-relaxed">
                  Only verified platform orders count toward your record—zero word-of-mouth rumors, and external utility outages are never unfairly penalized.
                </p>
              </div>

              {/* Privacy Control */}
              <div className="rounded-2xl bg-[#B76E50] text-white p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold">
                  {subcontractorRecord.sharePublicly ? (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Lock className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>You Control Who Sees Your Score</span>
                </div>
                <p className="text-xs text-white/90 leading-relaxed">
                  {subcontractorRecord.sharePublicly
                    ? 'Currently visible to verified exporters searching Tongi knit capacity on Bunon Marketplace.'
                    : 'Private Mode: Only shared with exporters you explicitly quote or pitch.'}
                </p>
                <button
                  type="button"
                  onClick={onToggleSharePrivacy}
                  className="rounded-xl bg-[#E5D9C3] hover:bg-[#EFE6D5] text-[#242D1C] px-4 py-2.5 text-xs font-bold transition-colors cursor-pointer"
                >
                  {subcontractorRecord.sharePublicly
                    ? 'Switch to Private (Quoted Exporters Only)'
                    : 'Share Publicly on Bunon Marketplace'}
                </button>
              </div>
            </div>

            {/* Right Column: Rate the Exporter + Recent Platform History */}
            <div className="lg:col-span-6 space-y-5">
              <RatingCard
                title={`Rate ${exporterRecord.companyName} (Factory → Exporter)`}
                subtitle="Share verified feedback on payment speed & fabric handover (Order #BN-2026-150K)"
                targetName={exporterRecord.companyName}
                criteriaLabels={[
                  'Payment Punctuality',
                  'Fabric Handover Accuracy',
                  'Fair Treatment',
                ]}
                placeholder="e.g., 7 diner moddhe full bill clear korse, fabric cutting time e ashche..."
                existingRating={exporterRecord.latestFactoryRating}
                onSubmitRating={onRateExporter}
              />

              <div className="rounded-2xl bg-[#3F4D32] border border-[#6D805B]/50 p-5 space-y-3">
                <h3 className="font-editorial text-lg font-semibold text-[#F5EFE4]">
                  Recent Verified Platform Orders
                </h3>
                <div className="space-y-2.5">
                  {FACTORY_HISTORY_ROWS.map((row) => (
                    <div
                      key={row.orderId}
                      className="rounded-xl bg-[#E5D9C3] text-[#242D1C] p-3.5 border border-[#CBBBA0] text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-[#242D1C]">
                          {row.orderId}
                        </span>
                        <span className="font-mono font-semibold text-[#8A4B32]">{row.qty}</span>
                      </div>
                      <p className="text-[#242D1C]/80">{row.exporter}</p>
                      <div className="pt-1 flex items-center justify-between text-[11px] text-[#242D1C]/75 font-mono">
                        <span>{row.delivery}</span>
                        <span>{row.qc}</span>
                        <span className="font-bold text-[#242D1C]">{row.payout}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'math' && (
        <DeepMathAnalysis
          key={activeOrder.id}
          mode="factory"
          orderQty={activeOrder.quantityPcs}
          initialCmRate={activeOrder.offeredPriceBdt}
          sewingLines={activeOrder.sewingLinesAllocated}
          factoryName={`${subcontractorRecord.factoryName} · ${activeOrder.shortName}`}
        />
      )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
};
