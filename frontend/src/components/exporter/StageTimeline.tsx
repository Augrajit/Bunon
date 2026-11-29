import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Check, Info, ChevronLeft, ChevronRight, Calculator } from 'lucide-react';
import type { ActiveOrderProject, OrderStage } from '../../types/bunon';

interface StageTimelineProps {
  orders: ActiveOrderProject[];
  activeOrder: ActiveOrderProject;
  onSelectOrder: (orderId: string) => void;
  currentStage: OrderStage;
  onSelectStage: (stage: OrderStage) => void;
  intakeConfirmed: boolean;
  lockedFactoryName?: string;
  fabricDispatched: boolean;
  rescueSent: boolean;
  qcRecorded: boolean;
  paymentSent: boolean;
  showDeepMath: boolean;
  onToggleDeepMath: () => void;
}

const STAGES: { id: OrderStage; short: string; title: string; roleNote: string }[] = [
  { id: 1, short: '01', title: 'Order Intake', roleNote: 'Merchandiser' },
  { id: 2, short: '02', title: 'Negotiation', roleNote: 'Owner & Merchandiser' },
  { id: 3, short: '03', title: 'Fabric & Handover', roleNote: 'Store & Merchandiser' },
  { id: 4, short: '04', title: 'Follow-Up & Rescue', roleNote: 'Production Manager' },
  { id: 5, short: '05', title: 'Gate QC', roleNote: 'Quality Inspector' },
  { id: 6, short: '06', title: 'Track Record', roleNote: 'Two-Sided Ledger' },
];

export const StageTimeline: React.FC<StageTimelineProps> = ({
  orders,
  activeOrder,
  onSelectOrder,
  currentStage,
  onSelectStage,
  intakeConfirmed,
  lockedFactoryName,
  fabricDispatched,
  rescueSent,
  qcRecorded,
  paymentSent,
  showDeepMath,
  onToggleDeepMath,
}) => {
  const [detailsPinned, setDetailsPinned] = useState(false);

  const activeIdx = Math.max(
    0,
    orders.findIndex((o) => o.id === activeOrder.id)
  );

  const handlePrevOrder = () => {
    const prevIdx = (activeIdx - 1 + orders.length) % orders.length;
    onSelectOrder(orders[prevIdx].id);
  };

  const handleNextOrder = () => {
    const nextIdx = (activeIdx + 1) % orders.length;
    onSelectOrder(orders[nextIdx].id);
  };

  const isCompleted = (stage: OrderStage): boolean => {
    if (stage === 1) return intakeConfirmed;
    if (stage === 2) return Boolean(lockedFactoryName);
    if (stage === 3) return fabricDispatched;
    if (stage === 4) return rescueSent;
    if (stage === 5) return qcRecorded;
    return paymentSent;
  };

  return (
    <section
      aria-label="Order switcher and timeline navigation"
      className="rounded-2xl bg-[#3F4D32]/95 border border-[#6D805B]/45 px-5 py-4 sm:px-6 sm:py-5 shadow-xs"
    >
      {/* Compact Top Row: Left-to-Right Switchable Order Names + Hover/Click Details Popover */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Switch active in-progress orders"
          className="flex items-center gap-1.5 rounded-xl bg-[#2F3A25] p-1 border border-[#E5D9C3]/15 max-w-full overflow-x-auto"
        >
          <button
            type="button"
            onClick={handlePrevOrder}
            aria-label="Previous in-progress order"
            className="h-8 w-8 rounded-lg flex items-center justify-center text-[#F5EFE4]/80 hover:text-white hover:bg-[#3F4D32] transition-colors shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>

          <div className="flex items-center gap-1">
            {orders.map((order) => {
              const isCurrent = order.id === activeOrder.id;
              return (
                <button
                  key={order.id}
                  type="button"
                  onClick={() => onSelectOrder(order.id)}
                  aria-pressed={isCurrent}
                  className={`relative rounded-lg px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                    isCurrent
                      ? 'text-[#242D1C]'
                      : 'text-[#F5EFE4]/80 hover:text-[#F5EFE4] hover:bg-[#3F4D32]/80'
                  }`}
                >
                  {isCurrent && (
                    <motion.span
                      layoutId="activeOrderPill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-[#E5D9C3] shadow-xs"
                    />
                  )}
                  <span className="relative z-10">{order.shortName}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleNextOrder}
            aria-label="Next in-progress order"
            className="h-8 w-8 rounded-lg flex items-center justify-center text-[#F5EFE4]/80 hover:text-white hover:bg-[#3F4D32] transition-colors shrink-0 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Right Controls: Deep Math Toggle + Hover / Click Popover Trigger for Order Brief Metadata */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onToggleDeepMath}
            aria-pressed={showDeepMath}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
              showDeepMath
                ? 'bg-[#B76E50] border-[#E5D9C3]/40 text-white shadow-xs'
                : 'bg-[#2F3A25] hover:bg-[#242D1C] border-[#E5D9C3]/20 text-[#E5D9C3]'
            }`}
          >
            <Calculator className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Deep Math Analysis</span>
          </button>

          <div
            className="relative group"
            onMouseLeave={() => setDetailsPinned(false)}
          >
            <button
              type="button"
              onClick={() => setDetailsPinned((prev) => !prev)}
              aria-expanded={detailsPinned}
              aria-label="Show order details and assigned partner"
              className="inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs text-[#F5EFE4]/85 hover:text-[#F5EFE4] hover:bg-[#2F3A25]/80 border border-[#6D805B]/45 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Info className="w-3.5 h-3.5 text-[#B76E50] shrink-0" aria-hidden="true" />
              <span>
                {lockedFactoryName
                  ? lockedFactoryName
                  : `Negotiating (${activeOrder.candidates.length} factories)`}
              </span>
              <span className="text-[#F5EFE4]/55">· Details</span>
            </button>

          {/* Floating Order Brief Card (Reveals on Hover, Focus, or Click) */}
          <div
            role="region"
            aria-label="Order brief details"
            className={`absolute right-0 top-full mt-2 w-80 sm:w-96 z-30 rounded-2xl bg-[#242D1C] border border-[#E5D9C3]/25 p-4 shadow-2xl transition-all duration-150 origin-top-right ${
              detailsPinned
                ? 'opacity-100 scale-100 pointer-events-auto'
                : 'opacity-0 scale-95 pointer-events-none group-hover:opacity-100 group-hover:scale-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:scale-100 group-focus-within:pointer-events-auto'
            }`}
          >
            <p className="text-xs font-semibold text-[#E5D9C3] pb-2.5 border-b border-[#E5D9C3]/15">
              Order Brief · #{activeOrder.orderCode}
            </p>
            <dl className="mt-2.5 space-y-2 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-[#F5EFE4]/65 shrink-0">Buyer</dt>
                <dd className="text-[#F5EFE4] font-medium text-right">
                  {activeOrder.buyerCompany}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#F5EFE4]/65 shrink-0">Garment Spec</dt>
                <dd className="text-[#F5EFE4] text-right">
                  {activeOrder.productTitle}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#F5EFE4]/65 shrink-0">Subcontract Gap</dt>
                <dd className="font-mono text-[#F5EFE4] tabular-nums text-right">
                  {activeOrder.subcontractNeed.toLocaleString('en-US')} pcs · Due {activeOrder.buyerDeadlineDisplay}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#F5EFE4]/65 shrink-0">Target CM</dt>
                <dd className="font-mono text-[#F5EFE4] tabular-nums text-right">
                  ৳{activeOrder.targetCmPriceBdt}/pc · AQL {activeOrder.aqlMaxDefectPct}
                </dd>
              </div>
              <div className="flex justify-between gap-3 pt-2 border-t border-[#E5D9C3]/15">
                <dt className="text-[#F5EFE4]/65 shrink-0">Assigned Partner</dt>
                <dd className="text-[#E5D9C3] font-semibold text-right">
                  {lockedFactoryName
                    ? `${lockedFactoryName} (Locked)`
                    : `Negotiating (${activeOrder.candidates.length} Candidates)`}
                </dd>
              </div>
            </dl>
          </div>
          </div>
        </div>
      </div>

      {/* Uniformly Spaced Single-Line Stepper with Equal Flexible Connectors */}
      <nav
        aria-label="Order stages"
        className="mt-4 pt-3.5 border-t border-[#E5D9C3]/15"
      >
        <ol className="flex flex-wrap lg:flex-nowrap items-center gap-y-2 gap-x-2 lg:gap-x-3">
          {STAGES.map((stage, index) => {
            const active = !showDeepMath && currentStage === stage.id;
            const done = isCompleted(stage.id);
            return (
              <React.Fragment key={stage.id}>
                <li className="relative group shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectStage(stage.id)}
                    aria-current={active ? 'step' : undefined}
                    aria-label={`${stage.short} ${stage.title} (${stage.roleNote})`}
                    className={`relative rounded-xl px-3 py-2 text-left transition-colors duration-150 inline-flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                      active
                        ? 'text-white'
                        : done
                          ? 'text-[#F5EFE4] hover:bg-[#2F3A25]/70'
                          : 'text-[#F5EFE4]/75 hover:bg-[#2F3A25]/70 hover:text-[#F5EFE4]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="activeStagePill"
                        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                        className="absolute inset-0 rounded-xl bg-[#B76E50] shadow-xs"
                      />
                    )}
                    <span
                      className={`relative z-10 flex h-6 w-6 items-center justify-center rounded-md text-[11px] font-mono font-bold shrink-0 transition-colors ${
                        active
                          ? 'bg-[#E5D9C3] text-[#8A4B32]'
                          : done
                            ? 'bg-[#E5D9C3] text-[#242D1C]'
                            : 'bg-[#2F3A25] text-[#F5EFE4]/80'
                      }`}
                    >
                      {done && !active ? (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        stage.short
                      )}
                    </span>
                    <span className="relative z-10 text-xs xl:text-[13px] font-medium">
                      {stage.title}
                    </span>
                  </button>

                  {/* Subtle Hover / Focus Role Hint Tooltip */}
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-full mt-1.5 z-20 rounded-lg bg-[#242D1C] border border-[#E5D9C3]/20 px-2.5 py-1 text-[11px] text-[#F5EFE4] whitespace-nowrap shadow-lg opacity-0 translate-y-0.5 transition-all duration-150 group-hover:opacity-100 group-hover:translate-y-0 group-focus-within:opacity-100 group-focus-within:translate-y-0"
                  >
                    Role: {stage.roleNote}
                  </span>
                </li>

                {index < STAGES.length - 1 && (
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
  );
};
