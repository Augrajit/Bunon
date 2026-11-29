import React, { useState } from 'react';
import {
  PackageCheck,
  Layers,
  Wrench,
  Scissors,
  ClipboardList,
  ShieldAlert,
  CheckCircle2,
  Truck,
  Plus,
  ArrowRight,
  AlertCircle,
  Scale,
} from 'lucide-react';
import type { ActiveOrderProject, FabricHandoverData } from '../../types/bunon';
import {
  evaluateFabricAllocation,
  formatShortDate,
  validateFabricHandover,
} from '../../logic/orderMath';

interface Stage3FabricHandoverProps {
  order: ActiveOrderProject;
  handover: FabricHandoverData;
  lockedFactoryName: string;
  isFactoryLocked: boolean;
  onChangeHandover: (next: FabricHandoverData) => void;
  onDispatchHandover: () => void;
  onProceedToFollowUp: () => void;
}

export const Stage3FabricHandover: React.FC<Stage3FabricHandoverProps> = ({
  order,
  handover,
  lockedFactoryName,
  isFactoryLocked,
  onChangeHandover,
  onDispatchHandover,
  onProceedToFollowUp,
}) => {
  const [newSampleLabel, setNewSampleLabel] = useState('');
  const [newMachineLabel, setNewMachineLabel] = useState('');
  const [formErrors, setFormErrors] = useState<string[]>([]);

  const fabricEval = evaluateFabricAllocation({
    contractedQty: order.subcontractNeed,
    consumptionKgPer1000Pcs: handover.consumptionKgPer1000Pcs,
    wastagePct: handover.wastagePct,
    dispatchedKg: handover.dispatchedKg,
  });

  const includedSamplesCount = handover.samples.filter((s) => s.included).length;
  const includedMachinesCount = handover.machines.filter((m) => m.included).length;

  const handleTotalKgChange = (nextKg: number) => {
    const safeKg = Math.max(0, Math.round(nextKg));
    const estimatedRolls = Math.max(1, Math.round(safeKg / 24));
    // Proportionally distribute across colorways so the breakdown stays aligned
    const currentSum = handover.colorwaySplits.reduce((acc, c) => acc + c.dispatchedKg, 0);
    const updatedSplits = handover.colorwaySplits.map((split, idx, arr) => {
      if (idx === arr.length - 1) {
        const priorKg = arr.slice(0, idx).reduce((acc, s) => {
          const ratio = currentSum > 0 ? s.dispatchedKg / currentSum : 1 / arr.length;
          return acc + Math.round(safeKg * ratio);
        }, 0);
        const remKg = Math.max(0, safeKg - priorKg);
        return { ...split, dispatchedKg: remKg, rolls: Math.max(0, Math.round(remKg / 24)) };
      }
      const ratio = currentSum > 0 ? split.dispatchedKg / currentSum : 1 / arr.length;
      const splitKg = Math.round(safeKg * ratio);
      return { ...split, dispatchedKg: splitKg, rolls: Math.max(0, Math.round(splitKg / 24)) };
    });

    onChangeHandover({
      ...handover,
      dispatchedKg: safeKg,
      totalRolls: estimatedRolls,
      colorwaySplits: updatedSplits,
    });
    setFormErrors([]);
  };

  const handleColorwayKgChange = (index: number, nextKg: number) => {
    const safeKg = Math.max(0, Math.round(nextKg));
    const nextSplits = handover.colorwaySplits.map((split, idx) =>
      idx === index
        ? { ...split, dispatchedKg: safeKg, rolls: Math.max(0, Math.round(safeKg / 24)) }
        : split
    );
    const totalKg = nextSplits.reduce((acc, s) => acc + s.dispatchedKg, 0);
    const totalRolls = nextSplits.reduce((acc, s) => acc + s.rolls, 0);
    onChangeHandover({
      ...handover,
      dispatchedKg: totalKg,
      totalRolls: Math.max(1, totalRolls),
      colorwaySplits: nextSplits,
    });
    setFormErrors([]);
  };

  const handleToggleChecklist = (listKey: 'samples' | 'machines', itemId: string) => {
    onChangeHandover({
      ...handover,
      [listKey]: handover[listKey].map((item) =>
        item.id === itemId ? { ...item, included: !item.included } : item
      ),
    });
  };

  const handleAddChecklistItem = (listKey: 'samples' | 'machines') => {
    const raw = listKey === 'samples' ? newSampleLabel.trim() : newMachineLabel.trim();
    if (!raw) return;
    const newItem = {
      id: `${listKey}-${Date.now()}`,
      label: raw,
      detail:
        listKey === 'samples'
          ? 'Added by Exporter Merchandiser for pre-cutting reference'
          : 'Added by Exporter Store · Return with final gate handover',
      included: true,
    };
    onChangeHandover({
      ...handover,
      [listKey]: [...handover[listKey], newItem],
    });
    if (listKey === 'samples') setNewSampleLabel('');
    else setNewMachineLabel('');
  };

  const handleTopUpFabric = () => {
    handleTotalKgChange(fabricEval.totalRequiredKg + 200);
  };

  const handleSubmitDispatch = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateFabricHandover({
      fabricSpec: handover.fabricSpec,
      dispatchedKg: handover.dispatchedKg,
      totalRolls: handover.totalRolls,
      sizeRatio: handover.missingInfo.sizeRatio,
      dispatchDate: handover.dispatchDate,
    });
    if (!validation.valid) {
      setFormErrors(validation.errors);
      return;
    }
    setFormErrors([]);
    onDispatchHandover();
  };

  return (
    <div className="space-y-6">
      {/* Stage Heading */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#F5EFE4]/80">
            Stage 3 · Post-Negotiation Material &amp; Tech Dispatch · #{order.orderCode}
          </p>
          <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-semibold text-[#F5EFE4] tracking-tight">
            Fabric Dispatch, Samples &amp; Missing Production Info
          </h2>
          <p className="mt-1.5 text-sm text-[#F5EFE4]/85 max-w-2xl">
            Send the main fabric allocation (exact kg &amp; rolls by colorway), sealed buyer samples, optional specialty machines, and remaining tech-pack specs directly to{' '}
            <span className="font-semibold text-[#E5D9C3]">{lockedFactoryName}</span> before cutting begins.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {!isFactoryLocked && (
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#FEF2F2] border border-[#DC2626] px-3 py-1.5 text-xs font-bold text-[#991B1B]">
              <ShieldAlert className="w-3.5 h-3.5 text-[#DC2626]" aria-hidden="true" />
              Partner Not Yet Locked on Stage 2
            </span>
          )}
          <span
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold border ${
              handover.dispatched
                ? 'bg-[#2F3A25] border-[#E5D9C3]/35 text-[#E5D9C3]'
                : 'bg-[#3F4D32]/90 border-[#6D805B]/50 text-[#F5EFE4]'
            }`}
          >
            <Truck className="w-4 h-4 text-[#B76E50]" aria-hidden="true" />
            <span>
              {handover.dispatched
                ? handover.dispatchedAt || `Challan ${handover.challanRef} Dispatched`
                : `Challan Draft · ${handover.challanRef}`}
            </span>
          </span>
        </div>
      </div>

      {/* Main 12-Column Handover Layout */}
      <form onSubmit={handleSubmitDispatch} noValidate className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT 7 COLS: MAIN FABRIC AMOUNT (PRIMARY) + MISSING TECH-PACK INFO */}
        <div className="lg:col-span-7 space-y-6">
          {/* Card 1: Main Fabric Allocation & Deterministic Sufficiency Check */}
          <section
            aria-label="Main fabric allocation and amount"
            className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 sm:p-6 shadow-xs space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#CBBBA0]">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-xl bg-[#B76E50] text-white flex items-center justify-center shrink-0">
                  <Layers className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-editorial text-xl font-semibold text-[#242D1C]">
                      Main Fabric Amount &amp; Allocation
                    </h3>
                    <span className="rounded-md bg-[#B76E50] text-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide">
                      Primary Dispatch
                    </span>
                  </div>
                  <p className="text-xs text-[#242D1C]/75 mt-0.5">
                    Deterministic cutting-floor math verifies fabric kg covers all {order.subcontractNeed.toLocaleString('en-US')} pcs plus {handover.wastagePct}% wastage.
                  </p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#242D1C]/65">
                  Required Minimum
                </p>
                <p className="font-mono text-lg font-bold text-[#242D1C] tabular-nums">
                  {fabricEval.totalRequiredKg.toLocaleString('en-US')} kg
                </p>
              </div>
            </div>

            {/* Fabric Spec + Primary Amount Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="sm:col-span-12">
                <label
                  htmlFor="fabric-spec-input"
                  className="block text-xs font-semibold text-[#242D1C]/80 mb-1.5"
                >
                  Main Fabric Quality &amp; Spec
                </label>
                <input
                  id="fabric-spec-input"
                  type="text"
                  value={handover.fabricSpec}
                  onChange={(e) =>
                    onChangeHandover({ ...handover, fabricSpec: e.target.value })
                  }
                  className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-2.5 text-sm font-medium text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-5">
                <label
                  htmlFor="fabric-amount-kg"
                  className="block text-xs font-bold text-[#8A4B32] mb-1.5"
                >
                  Total Fabric Dispatched (kg) *
                </label>
                <div className="relative">
                  <input
                    id="fabric-amount-kg"
                    type="number"
                    min={0}
                    step={50}
                    value={handover.dispatchedKg}
                    onChange={(e) => handleTotalKgChange(Number(e.target.value))}
                    className={`w-full rounded-xl px-3.5 py-3 pr-12 font-mono text-lg font-bold tabular-nums border focus:outline-none ${
                      fabricEval.isSufficient
                        ? 'bg-white border-[#B76E50] text-[#242D1C]'
                        : 'bg-[#FEF2F2] border-[#DC2626] text-[#991B1B]'
                    }`}
                  />
                  <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#242D1C]/60">
                    kg
                  </span>
                </div>
              </div>

              <div className="sm:col-span-3">
                <label
                  htmlFor="fabric-rolls-count"
                  className="block text-xs font-semibold text-[#242D1C]/80 mb-1.5"
                >
                  Fabric Rolls
                </label>
                <input
                  id="fabric-rolls-count"
                  type="number"
                  min={1}
                  value={handover.totalRolls}
                  onChange={(e) =>
                    onChangeHandover({
                      ...handover,
                      totalRolls: Math.max(0, Math.round(Number(e.target.value))),
                    })
                  }
                  className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-3 font-mono text-base font-bold text-[#242D1C] tabular-nums focus:border-[#B76E50] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-4">
                <label
                  htmlFor="fabric-dispatch-date"
                  className="block text-xs font-semibold text-[#242D1C]/80 mb-1.5"
                >
                  Store Dispatch Date
                </label>
                <input
                  id="fabric-dispatch-date"
                  type="date"
                  value={handover.dispatchDate}
                  onChange={(e) =>
                    onChangeHandover({ ...handover, dispatchDate: e.target.value })
                  }
                  className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3 py-3 text-sm font-mono font-semibold text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                />
              </div>
            </div>

            {/* Deterministic Fabric Sufficiency Strip (Red Risk Alarm if Short!) */}
            {fabricEval.shortfallRiskAlarm ? (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border-2 border-[#DC2626] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="w-5 h-5 text-[#B91C1C] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-bold text-[#991B1B] uppercase tracking-wide">
                      {fabricEval.shortfallRiskAlarm}
                    </p>
                    <p className="text-xs text-[#7F1D1D] mt-0.5">
                      Required: {fabricEval.baseRequiredKg.toLocaleString('en-US')} kg base +{' '}
                      {fabricEval.wastageKg.toLocaleString('en-US')} kg ({handover.wastagePct}% wastage) ={' '}
                      <span className="font-mono font-bold">
                        {fabricEval.totalRequiredKg.toLocaleString('en-US')} kg
                      </span>
                      . Current load yields ~{fabricEval.estimatedYieldPcs.toLocaleString('en-US')} pcs.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleTopUpFabric}
                  className="rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white px-3.5 py-2 text-xs font-bold shrink-0 cursor-pointer whitespace-nowrap"
                >
                  Top Up to {(fabricEval.totalRequiredKg + 200).toLocaleString('en-US')} kg
                </button>
              </div>
            ) : (
              <div className="rounded-xl bg-[#3F4D32] text-[#F5EFE4] p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <p className="text-[#E5D9C3]/75">Base + {handover.wastagePct}% Wastage</p>
                  <p className="mt-0.5 font-mono font-bold text-sm tabular-nums">
                    {fabricEval.totalRequiredKg.toLocaleString('en-US')} kg
                  </p>
                </div>
                <div>
                  <p className="text-[#E5D9C3]/75">Dispatched Load</p>
                  <p className="mt-0.5 font-mono font-bold text-sm text-[#E5D9C3] tabular-nums">
                    {fabricEval.dispatchedKg.toLocaleString('en-US')} kg ({fabricEval.coveragePct}%)
                  </p>
                </div>
                <div>
                  <p className="text-[#E5D9C3]/75">Safety Cushion</p>
                  <p className="mt-0.5 font-mono font-bold text-sm text-[#A7F3D0] tabular-nums">
                    +{fabricEval.deltaKg.toLocaleString('en-US')} kg
                  </p>
                </div>
                <div>
                  <p className="text-[#E5D9C3]/75">Est. Cutting Yield</p>
                  <p className="mt-0.5 font-mono font-bold text-sm tabular-nums">
                    {fabricEval.estimatedYieldPcs.toLocaleString('en-US')} pcs
                  </p>
                </div>
              </div>
            )}

            {/* Colorway Fabric Allocation Breakdown */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <p className="text-xs font-bold text-[#242D1C] uppercase tracking-wide flex items-center gap-1.5">
                  <Scale className="w-3.5 h-3.5 text-[#8A4B32]" aria-hidden="true" />
                  Fabric Breakdown by Colorway ({handover.gsm} GSM · {handover.consumptionKgPer1000Pcs} kg / 1,000 pcs)
                </p>
                <span className="text-[11px] font-mono text-[#242D1C]/70 tabular-nums">
                  {handover.colorwaySplits.length} colorways
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {handover.colorwaySplits.map((split, idx) => (
                  <div
                    key={split.colorName}
                    className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-[#242D1C] truncate">
                        {split.colorName}
                      </span>
                      <span className="text-[11px] font-mono text-[#242D1C]/70 tabular-nums shrink-0">
                        {split.targetPcs.toLocaleString('en-US')} pcs
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <label htmlFor={`colorway-kg-${idx}`} className="sr-only">
                        {split.colorName} fabric kg
                      </label>
                      <input
                        id={`colorway-kg-${idx}`}
                        type="number"
                        min={0}
                        step={50}
                        value={split.dispatchedKg}
                        onChange={(e) => handleColorwayKgChange(idx, Number(e.target.value))}
                        className="w-full rounded-lg bg-white border border-[#CBBBA0] px-2.5 py-1.5 font-mono text-xs font-bold text-[#242D1C] tabular-nums focus:border-[#B76E50] focus:outline-none"
                      />
                      <span className="text-[11px] font-mono text-[#242D1C]/75 shrink-0">
                        kg · {split.rolls}r
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Card 2: Necessary Production Info Not Given During Order Intake / Negotiation */}
          <section
            aria-label="Missing production specs and tech-pack details"
            className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 sm:p-6 shadow-xs space-y-4"
          >
            <div className="flex items-start gap-3 pb-3.5 border-b border-[#CBBBA0]">
              <div className="h-9 w-9 rounded-xl bg-[#3F4D32] text-[#E5D9C3] flex items-center justify-center shrink-0">
                <ClipboardList className="w-4.5 h-4.5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-editorial text-xl font-semibold text-[#242D1C]">
                  Remaining Production Info &amp; Tech-Pack Specs
                </h3>
                <p className="text-xs text-[#242D1C]/75 mt-0.5">
                  Send essential cutting &amp; packing details that were not shared during initial negotiation.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="size-ratio-input"
                  className="block text-xs font-semibold text-[#242D1C]/80 mb-1.5"
                >
                  Size Ratio Breakdown (Required for Cutting Lay) *
                </label>
                <input
                  id="size-ratio-input"
                  type="text"
                  value={handover.missingInfo.sizeRatio}
                  onChange={(e) =>
                    onChangeHandover({
                      ...handover,
                      missingInfo: { ...handover.missingInfo, sizeRatio: e.target.value },
                    })
                  }
                  className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-2.5 text-xs sm:text-sm font-mono text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="measurement-spec-input"
                  className="block text-xs font-semibold text-[#242D1C]/80 mb-1.5"
                >
                  Graded Measurement Sheet / Tech Pack
                </label>
                <input
                  id="measurement-spec-input"
                  type="text"
                  value={handover.missingInfo.measurementSpecRef}
                  onChange={(e) =>
                    onChangeHandover({
                      ...handover,
                      missingInfo: {
                        ...handover.missingInfo,
                        measurementSpecRef: e.target.value,
                      },
                    })
                  }
                  className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-2.5 text-xs text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="packing-spec-input"
                  className="block text-xs font-semibold text-[#242D1C]/80 mb-1.5"
                >
                  Carton Packing &amp; Polybag Spec
                </label>
                <input
                  id="packing-spec-input"
                  type="text"
                  value={handover.missingInfo.packingInstruction}
                  onChange={(e) =>
                    onChangeHandover({
                      ...handover,
                      missingInfo: {
                        ...handover.missingInfo,
                        packingInstruction: e.target.value,
                      },
                    })
                  }
                  className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-2.5 text-xs text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="trims-labels-input"
                  className="block text-xs font-semibold text-[#242D1C]/80 mb-1.5"
                >
                  Trims, Rib, Thread &amp; Care Labels Dispatched With Fabric
                </label>
                <input
                  id="trims-labels-input"
                  type="text"
                  value={handover.missingInfo.trimAndLabels}
                  onChange={(e) =>
                    onChangeHandover({
                      ...handover,
                      missingInfo: { ...handover.missingInfo, trimAndLabels: e.target.value },
                    })
                  }
                  className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-2.5 text-xs text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="extra-handover-notes"
                  className="block text-xs font-semibold text-[#242D1C]/80 mb-1.5"
                >
                  Special Floor Instructions (Cutting / Shade / Sewing Notes)
                </label>
                <textarea
                  id="extra-handover-notes"
                  rows={2}
                  value={handover.missingInfo.extraNotes}
                  onChange={(e) =>
                    onChangeHandover({
                      ...handover,
                      missingInfo: { ...handover.missingInfo, extraNotes: e.target.value },
                    })
                  }
                  className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3.5 py-2.5 text-xs text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                />
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT 5 COLS: SAMPLES, OPTIONAL MACHINES/ATTACHMENTS & DISPATCH CHALLAN CTA */}
        <div className="lg:col-span-5 space-y-6">
          {/* Card 3: Samples Sent */}
          <section
            aria-label="Reference samples sent to factory"
            className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 shadow-xs space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#CBBBA0]">
              <div className="flex items-center gap-2.5">
                <Scissors className="w-4.5 h-4.5 text-[#8A4B32]" aria-hidden="true" />
                <h3 className="font-editorial text-lg font-semibold text-[#242D1C]">
                  Reference Samples
                </h3>
              </div>
              <span className="rounded-md bg-[#3F4D32] text-[#E5D9C3] px-2 py-0.5 text-[11px] font-mono font-bold tabular-nums">
                {includedSamplesCount}/{handover.samples.length} Selected
              </span>
            </div>

            <div className="space-y-2">
              {handover.samples.map((item) => (
                <label
                  key={item.id}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors ${
                    item.included
                      ? 'bg-[#EFE6D5] border-[#B76E50]'
                      : 'bg-[#E5D9C3] border-[#CBBBA0] opacity-75 hover:opacity-100'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={item.included}
                    onChange={() => handleToggleChecklist('samples', item.id)}
                    className="mt-0.5 h-4 w-4 accent-[#B76E50] cursor-pointer shrink-0"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-bold text-[#242D1C]">{item.label}</span>
                    <span className="block text-[11px] text-[#242D1C]/75 mt-0.5 leading-snug">
                      {item.detail}
                    </span>
                  </span>
                </label>
              ))}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <label htmlFor="add-sample-item" className="sr-only">
                Add custom sample
              </label>
              <input
                id="add-sample-item"
                type="text"
                value={newSampleLabel}
                onChange={(e) => setNewSampleLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddChecklistItem('samples');
                  }
                }}
                placeholder="Add another sample (e.g. Wash Test Sample)..."
                className="flex-1 rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3 py-2 text-xs text-[#242D1C] placeholder:text-[#242D1C]/50 focus:border-[#B76E50] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleAddChecklistItem('samples')}
                aria-label="Add custom sample"
                className="rounded-xl bg-[#3F4D32] hover:bg-[#2F3A25] text-[#F5EFE4] px-3 py-2 text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add
              </button>
            </div>
          </section>

          {/* Card 4: Machines & Specialty Attachments (Optional Loan) */}
          <section
            aria-label="Specialty machines and attachments sent on loan"
            className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 shadow-xs space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#CBBBA0]">
              <div className="flex items-center gap-2.5">
                <Wrench className="w-4.5 h-4.5 text-[#8A4B32]" aria-hidden="true" />
                <h3 className="font-editorial text-lg font-semibold text-[#242D1C]">
                  Machines &amp; Attachments
                </h3>
              </div>
              <span className="rounded-md bg-[#3F4D32] text-[#E5D9C3] px-2 py-0.5 text-[11px] font-mono font-bold tabular-nums">
                {includedMachinesCount} Included
              </span>
            </div>

            <div className="space-y-2">
              {handover.machines.map((item) => (
                <label
                  key={item.id}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors ${
                    item.included
                      ? 'bg-[#EFE6D5] border-[#B76E50]'
                      : 'bg-[#E5D9C3] border-[#CBBBA0] opacity-75 hover:opacity-100'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={item.included}
                    onChange={() => handleToggleChecklist('machines', item.id)}
                    className="mt-0.5 h-4 w-4 accent-[#B76E50] cursor-pointer shrink-0"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-bold text-[#242D1C]">{item.label}</span>
                    <span className="block text-[11px] text-[#242D1C]/75 mt-0.5 leading-snug">
                      {item.detail}
                    </span>
                  </span>
                </label>
              ))}
            </div>

            <div className="flex items-center gap-2 pt-1">
              <label htmlFor="add-machine-item" className="sr-only">
                Add machine or attachment
              </label>
              <input
                id="add-machine-item"
                type="text"
                value={newMachineLabel}
                onChange={(e) => setNewMachineLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddChecklistItem('machines');
                  }
                }}
                placeholder="Add machine / folder / attachment..."
                className="flex-1 rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3 py-2 text-xs text-[#242D1C] placeholder:text-[#242D1C]/50 focus:border-[#B76E50] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleAddChecklistItem('machines')}
                aria-label="Add machine or attachment"
                className="rounded-xl bg-[#3F4D32] hover:bg-[#2F3A25] text-[#F5EFE4] px-3 py-2 text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add
              </button>
            </div>
          </section>

          {/* Card 5: Gate Pass / Challan Dispatch Confirmation */}
          <section
            aria-label="Dispatch challan confirmation"
            className="rounded-2xl bg-[#3F4D32] text-[#F5EFE4] border border-[#E5D9C3]/25 p-5 shadow-md space-y-4"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E5D9C3]/15">
              <div>
                <p className="text-[11px] font-mono uppercase tracking-wider text-[#E5D9C3]/80">
                  Gate Pass · {handover.challanRef}
                </p>
                <h3 className="font-editorial text-lg font-semibold text-[#F5EFE4]">
                  Handover Dispatch Summary
                </h3>
              </div>
              <PackageCheck className="w-6 h-6 text-[#B76E50]" aria-hidden="true" />
            </div>

            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-[#F5EFE4]/75">Receiving Factory</dt>
                <dd className="font-semibold text-[#E5D9C3] text-right">{lockedFactoryName}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#F5EFE4]/75">Main Fabric Load</dt>
                <dd className="font-mono font-bold text-[#F5EFE4] tabular-nums">
                  {handover.dispatchedKg.toLocaleString('en-US')} kg ({handover.totalRolls} rolls)
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#F5EFE4]/75">Samples &amp; Machines</dt>
                <dd className="font-mono text-[#F5EFE4] tabular-nums">
                  {includedSamplesCount} samples · {includedMachinesCount} machine items
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#F5EFE4]/75">Target Truck Dispatch</dt>
                <dd className="font-mono text-[#E5D9C3]">
                  {formatShortDate(handover.dispatchDate)}
                </dd>
              </div>
            </dl>

            {formErrors.length > 0 && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF2F2] border border-[#DC2626] p-3 text-xs text-[#991B1B] space-y-1"
              >
                {formErrors.map((err) => (
                  <p key={err} className="flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{err}</span>
                  </p>
                ))}
              </div>
            )}

            <button
              type="submit"
              className="w-full rounded-xl bg-[#B76E50] hover:bg-[#9A573C] text-white px-4 py-3 text-sm font-bold shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4.5 h-4.5" aria-hidden="true" />
              <span>
                {handover.dispatched
                  ? 'Update Challan & Go to Follow-Up'
                  : 'Dispatch Fabric & Tech Handover'}
              </span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>

            {handover.dispatched && (
              <button
                type="button"
                onClick={onProceedToFollowUp}
                className="w-full rounded-xl bg-[#2F3A25] hover:bg-[#242D1C] border border-[#E5D9C3]/25 text-[#E5D9C3] px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer"
              >
                Skip to Stage 4: Follow-Up &amp; Rescue →
              </button>
            )}
          </section>
        </div>
      </form>
    </div>
  );
};
