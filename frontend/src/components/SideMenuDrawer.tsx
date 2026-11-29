import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  X,
  UserCircle2,
  Settings,
  Palette,
  History,
  Sparkles,
  MoreHorizontal,
  ArrowLeft,
  Star,
  MapPin,
  CheckCircle2,
  Package,
  Clock,
  Send,
  ShieldCheck,
  Calculator,
} from 'lucide-react';
import type {
  BunonThemeId,
  ExporterTrackRecord,
  HistoricalOrderRecord,
  SubcontractorTrackRecord,
  SynergyConnection,
  UserRole,
  WorkspaceSettings,
} from '../types/bunon';
import { HISTORICAL_ORDERS, SYNERGY_CONNECTIONS } from '../data/demoData';
import { formatBdt, formatUnitPrice } from '../logic/orderMath';

export type DrawerTabId = 'profile' | 'settings' | 'theme' | 'history' | 'synergy';

interface SideMenuDrawerProps {
  open: boolean;
  onClose: () => void;
  role: UserRole;
  theme: BunonThemeId;
  onChangeTheme: (theme: BunonThemeId) => void;
  settings: WorkspaceSettings;
  onChangeSettings: (next: WorkspaceSettings) => void;
  exporterRecord: ExporterTrackRecord;
  subcontractorRecord: SubcontractorTrackRecord;
  onConnectSynergyPartner: (partner: SynergyConnection) => void;
  onOpenDeepMath: () => void;
}

const THEME_OPTIONS: {
  id: BunonThemeId;
  name: string;
  desc: string;
  swatches: [string, string, string];
}[] = [
  {
    id: 'classic-olive',
    name: 'Bunon Classic Olive',
    desc: 'Signature Olive #596B48 canvas with Terracotta & warm parchment cards.',
    swatches: ['#596B48', '#B76E50', '#E5D9C3'],
  },
  {
    id: 'deep-forest',
    name: 'Deep Forest Loom',
    desc: 'Richer dark-olive tint over the factory floor for high-contrast pitch demos.',
    swatches: ['#354229', '#B76E50', '#E5D9C3'],
  },
  {
    id: 'warm-terracotta',
    name: 'Warm Terracotta Clay',
    desc: 'Earthy warm clay undertone blended over the olive textile backdrop.',
    swatches: ['#635542', '#B76E50', '#F5EFE4'],
  },
];

export const SideMenuDrawer: React.FC<SideMenuDrawerProps> = ({
  open,
  onClose,
  role,
  theme,
  onChangeTheme,
  settings,
  onChangeSettings,
  exporterRecord,
  subcontractorRecord,
  onConnectSynergyPartner,
  onOpenDeepMath,
}) => {
  const [activeSection, setActiveSection] = useState<DrawerTabId>('profile');
  const [selectedHistoryOrder, setSelectedHistoryOrder] = useState<HistoricalOrderRecord | null>(
    null
  );
  const [synergyFilter, setSynergyFilter] = useState<'recommended' | 'all'>('recommended');

  const visibleSynergy = SYNERGY_CONNECTIONS.filter((conn) => {
    if (synergyFilter === 'all') return true;
    return role === 'factory'
      ? conn.partnerRole === 'exporter'
      : conn.partnerRole === 'subcontractor';
  });

  const navItems: {
    id: DrawerTabId | 'other';
    label: string;
    icon: React.FC<{ className?: string }>;
    badge?: string;
    noOp?: boolean;
  }[] = [
    { id: 'profile', label: 'Profile', icon: UserCircle2 },
    { id: 'history', label: 'History', icon: History, badge: String(HISTORICAL_ORDERS.length) },
    { id: 'synergy', label: 'Synergy', icon: Sparkles, badge: String(visibleSynergy.length) },
    { id: 'settings', label: 'Settings', icon: Settings },
    { id: 'theme', label: 'Theme', icon: Palette },
    { id: 'other', label: 'Other', icon: MoreHorizontal, noOp: true },
  ];

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            key="drawer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            aria-hidden="true"
            className="fixed inset-0 z-50 bg-[#1B2215]/65"
          />

          {/* Slide-Out Drawer Panel */}
          <motion.aside
            key="drawer-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Bunon workspace menu"
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            className="fixed top-0 left-0 bottom-0 z-50 w-full max-w-2xl bg-[#3F4D32] text-[#F5EFE4] border-r border-[#E5D9C3]/25 shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Drawer Header */}
            <div className="px-5 py-4 bg-[#2F3A25] border-b border-[#E5D9C3]/20 flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#E5D9C3]/80">
                  Bunon Workspace Hub · {role === 'factory' ? 'Factory Mode' : 'Exporter Mode'}
                </p>
                <h2 className="font-editorial text-xl font-semibold text-[#F5EFE4]">
                  Account, Order History &amp; Partner Synergy
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close workspace menu"
                className="h-9 w-9 rounded-xl bg-[#3F4D32] hover:bg-[#242D1C] border border-[#E5D9C3]/20 flex items-center justify-center text-[#F5EFE4] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Two-Pane Body: Left Menu Rail + Right Content Area */}
            <div className="flex-1 flex flex-col sm:flex-row min-h-0 overflow-hidden">
              {/* Left Rail */}
              <nav
                aria-label="Menu sections"
                className="sm:w-48 shrink-0 bg-[#2F3A25]/80 border-b sm:border-b-0 sm:border-r border-[#E5D9C3]/15 p-3 flex sm:flex-col gap-1.5 overflow-x-auto sm:overflow-y-auto"
              >
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = !item.noOp && activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        // "Other" intentionally performs no action per user request
                        if (item.noOp) return;
                        setActiveSection(item.id as DrawerTabId);
                        if (item.id !== 'history') setSelectedHistoryOrder(null);
                      }}
                      aria-current={isActive ? 'page' : undefined}
                      className={`rounded-xl px-3 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'bg-[#B76E50] text-white shadow-xs'
                          : item.noOp
                            ? 'text-[#F5EFE4]/55 hover:text-[#F5EFE4]/70 hover:bg-[#3F4D32]/40'
                            : 'text-[#F5EFE4]/85 hover:bg-[#3F4D32] hover:text-white'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{item.label}</span>
                      </span>
                      {item.badge && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-mono font-bold ${
                            isActive ? 'bg-[#E5D9C3] text-[#8A4B32]' : 'bg-[#3F4D32] text-[#E5D9C3]'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}

                <div className="hidden sm:block mt-auto pt-3 border-t border-[#E5D9C3]/15">
                  <button
                    type="button"
                    onClick={() => {
                      onOpenDeepMath();
                      onClose();
                    }}
                    className="w-full rounded-xl bg-[#E5D9C3] hover:bg-[#EFE6D5] text-[#242D1C] px-3 py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Calculator className="w-3.5 h-3.5 text-[#8A4B32]" aria-hidden="true" />
                    <span>Deep Math Lab</span>
                  </button>
                </div>
              </nav>

              {/* Right Content Panel */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {/* 1. PROFILE */}
                {activeSection === 'profile' && (
                  <div className="space-y-4">
                    <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#3F4D32] text-[#E5D9C3] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide">
                            <ShieldCheck className="w-3 h-3 text-[#B76E50]" aria-hidden="true" />
                            Verified Account (Demo)
                          </span>
                          <h3 className="mt-2 font-editorial text-2xl font-semibold">
                            {role === 'factory'
                              ? subcontractorRecord.factoryName
                              : exporterRecord.companyName}
                          </h3>
                          <p className="text-xs text-[#242D1C]/75 mt-0.5">
                            {role === 'factory'
                              ? `Owner: Kamrul Hasan · ${subcontractorRecord.tradeLicenceId}`
                              : `Merchandising Director: Rafiqul Islam · ${exporterRecord.location}`}
                          </p>
                        </div>
                        <div className="rounded-xl bg-[#3F4D32] text-[#E5D9C3] px-3 py-2 text-center shrink-0">
                          <p className="font-mono text-lg font-bold leading-none">
                            {(role === 'factory'
                              ? subcontractorRecord.avgRating
                              : exporterRecord.avgRating
                            ).toFixed(2)}
                            ★
                          </p>
                          <p className="text-[10px] opacity-80 mt-1">Trust Rating</p>
                        </div>
                      </div>

                      <dl className="grid grid-cols-2 gap-3 pt-3 border-t border-[#CBBBA0] text-xs">
                        <div className="rounded-xl bg-[#EFE6D5] p-3">
                          <dt className="text-[#242D1C]/65">
                            {role === 'factory' ? 'On-Time Delivery' : 'On-Time Payment'}
                          </dt>
                          <dd className="font-mono text-base font-bold text-[#242D1C] mt-0.5">
                            {role === 'factory'
                              ? `${subcontractorRecord.onTimeDeliveryPct}%`
                              : `${exporterRecord.verifiedOnTimePaymentPct}%`}
                          </dd>
                        </div>
                        <div className="rounded-xl bg-[#EFE6D5] p-3">
                          <dt className="text-[#242D1C]/65">
                            {role === 'factory' ? 'Gate QC Pass Rate' : 'Average Payout Speed'}
                          </dt>
                          <dd className="font-mono text-base font-bold text-[#8A4B32] mt-0.5">
                            {role === 'factory'
                              ? `${subcontractorRecord.qcPassRatePct}%`
                              : `${exporterRecord.avgPaymentDays} Days`}
                          </dd>
                        </div>
                        <div className="rounded-xl bg-[#EFE6D5] p-3">
                          <dt className="text-[#242D1C]/65">Verified Contact</dt>
                          <dd className="font-mono font-semibold text-[#242D1C] mt-0.5">
                            {role === 'factory'
                              ? subcontractorRecord.verifiedPhone
                              : 'demo@example.com'}
                          </dd>
                        </div>
                        <div className="rounded-xl bg-[#EFE6D5] p-3">
                          <dt className="text-[#242D1C]/65">Completed Orders</dt>
                          <dd className="font-mono font-semibold text-[#242D1C] mt-0.5">
                            {role === 'factory'
                              ? `${subcontractorRecord.verifiedOrdersCompleted} orders`
                              : `${exporterRecord.verifiedOrdersPaid} orders paid`}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                )}

                {/* 2. HISTORY (CLICKABLE LIST -> FULL ORDER DETAILS) */}
                {activeSection === 'history' && (
                  <div className="space-y-4">
                    {!selectedHistoryOrder ? (
                      <>
                        <div>
                          <h3 className="font-editorial text-xl font-semibold text-[#F5EFE4]">
                            Previous Order History ({HISTORICAL_ORDERS.length})
                          </h3>
                          <p className="text-xs text-[#F5EFE4]/80 mt-0.5">
                            Click any completed order to inspect full fabric reconciliation, QC results, timeline, and mutual ratings.
                          </p>
                        </div>

                        <div className="space-y-3">
                          {HISTORICAL_ORDERS.map((hist) => (
                            <button
                              key={hist.id}
                              type="button"
                              onClick={() => setSelectedHistoryOrder(hist)}
                              className="w-full text-left rounded-2xl bg-[#E5D9C3] hover:bg-[#EFE6D5] text-[#242D1C] border border-[#CBBBA0] p-4 transition-colors shadow-xs cursor-pointer space-y-2"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div>
                                  <span className="font-mono text-[11px] font-bold text-[#8A4B32]">
                                    #{hist.orderCode} · {hist.completedDate}
                                  </span>
                                  <h4 className="font-editorial text-base font-semibold text-[#242D1C]">
                                    {hist.shortName} — {hist.partnerName}
                                  </h4>
                                  <p className="text-xs text-[#242D1C]/75">{hist.productTitle}</p>
                                </div>
                                <span className="rounded-lg bg-[#3F4D32] text-[#E5D9C3] px-2.5 py-1 text-[11px] font-mono font-bold shrink-0">
                                  {hist.qcPassPct}% QC
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 border-t border-[#CBBBA0] text-xs font-mono text-[#242D1C]/80">
                                <span>{hist.quantityPcs.toLocaleString('en-US')} pcs</span>
                                <span>{formatUnitPrice(hist.agreedCmBdt)}/pc</span>
                                <span>{formatBdt(hist.totalPayoutBdt)}</span>
                                <span className="text-[#8A4B32] font-bold ml-auto">
                                  View Details →
                                </span>
                              </div>
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      /* FULL HISTORICAL ORDER DETAILS VIEW */
                      <div className="space-y-4">
                        <button
                          type="button"
                          onClick={() => setSelectedHistoryOrder(null)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#2F3A25] hover:bg-[#242D1C] border border-[#E5D9C3]/20 px-3 py-1.5 text-xs font-semibold text-[#E5D9C3] cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Back to Previous Orders</span>
                        </button>

                        <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 space-y-4">
                          <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#CBBBA0]">
                            <div>
                              <p className="font-mono text-xs font-bold text-[#8A4B32]">
                                #{selectedHistoryOrder.orderCode} · Challan {selectedHistoryOrder.challanRef}
                              </p>
                              <h3 className="font-editorial text-2xl font-semibold mt-0.5">
                                {selectedHistoryOrder.shortName}
                              </h3>
                              <p className="text-xs text-[#242D1C]/75 mt-0.5">
                                {selectedHistoryOrder.productTitle} · {selectedHistoryOrder.buyerCompany}
                              </p>
                            </div>
                            <span className="rounded-lg bg-[#3F4D32] text-[#E5D9C3] px-2.5 py-1 text-xs font-bold">
                              {selectedHistoryOrder.deliveryOutcome}
                            </span>
                          </div>

                          {/* Key Reconciliation Numbers */}
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                            <div className="rounded-xl bg-[#EFE6D5] p-3">
                              <p className="text-[#242D1C]/65">Partner</p>
                              <p className="font-bold mt-0.5">{selectedHistoryOrder.partnerName}</p>
                              <p className="text-[11px] text-[#242D1C]/70">{selectedHistoryOrder.partnerLocation}</p>
                            </div>
                            <div className="rounded-xl bg-[#EFE6D5] p-3">
                              <p className="text-[#242D1C]/65">Final Settlement</p>
                              <p className="font-mono font-bold text-[#8A4B32] mt-0.5">
                                {formatBdt(selectedHistoryOrder.totalPayoutBdt)}
                              </p>
                              <p className="text-[11px] text-[#242D1C]/70">
                                {formatUnitPrice(selectedHistoryOrder.agreedCmBdt)}/pc · Paid in {selectedHistoryOrder.payoutDays}d
                              </p>
                            </div>
                            <div className="rounded-xl bg-[#EFE6D5] p-3">
                              <p className="text-[#242D1C]/65">Fabric Reconciled</p>
                              <p className="font-mono font-bold mt-0.5">
                                {selectedHistoryOrder.fabricDispatchedKg.toLocaleString('en-US')} kg
                              </p>
                              <p className="text-[11px] text-[#242D1C]/70">
                                {selectedHistoryOrder.fabricWastageActualPct}% actual wastage
                              </p>
                            </div>
                            <div className="rounded-xl bg-[#EFE6D5] p-3">
                              <p className="text-[#242D1C]/65">Accepted / Total</p>
                              <p className="font-mono font-bold mt-0.5">
                                {selectedHistoryOrder.acceptedPcs.toLocaleString('en-US')} / {selectedHistoryOrder.quantityPcs.toLocaleString('en-US')}
                              </p>
                              <p className="text-[11px] text-[#242D1C]/70">
                                {selectedHistoryOrder.qcPassPct}% Gate QC Pass
                              </p>
                            </div>
                            <div className="rounded-xl bg-[#EFE6D5] p-3 sm:col-span-2">
                              <p className="text-[#242D1C]/65">Two-Way Verified Ratings</p>
                              <p className="font-mono font-bold mt-0.5 flex items-center gap-3">
                                <span>Given: {selectedHistoryOrder.mutualRatingGiven.toFixed(1)}★</span>
                                <span>·</span>
                                <span>Received: {selectedHistoryOrder.mutualRatingReceived.toFixed(1)}★</span>
                              </p>
                            </div>
                          </div>

                          {/* Highlights */}
                          <div className="space-y-1.5">
                            <p className="text-xs font-bold uppercase tracking-wide text-[#242D1C]/70">
                              Verified Order Highlights
                            </p>
                            {selectedHistoryOrder.highlights.map((h) => (
                              <p key={h} className="text-xs flex items-start gap-2">
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#3F4D32] shrink-0 mt-0.5" aria-hidden="true" />
                                <span>{h}</span>
                              </p>
                            ))}
                          </div>

                          {/* Order Timeline */}
                          <div className="pt-3 border-t border-[#CBBBA0] space-y-2.5">
                            <p className="text-xs font-bold uppercase tracking-wide text-[#242D1C]/70">
                              Completed Stage Audit Trail
                            </p>
                            {selectedHistoryOrder.timelineSummary.map((row) => (
                              <div
                                key={row.step}
                                className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0]/80 p-3 text-xs"
                              >
                                <div className="flex justify-between gap-2 font-bold">
                                  <span>{row.step}</span>
                                  <span className="font-mono text-[#8A4B32]">{row.date}</span>
                                </div>
                                <p className="text-[#242D1C]/80 mt-0.5">{row.note}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 3. SYNERGY (HIGH-CONNECTION REPEAT PARTNERS) */}
                {activeSection === 'synergy' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-editorial text-xl font-semibold text-[#F5EFE4]">
                          Partner Synergy Hub
                        </h3>
                        <p className="text-xs text-[#F5EFE4]/80 mt-0.5">
                          Trusted factories and exporters you have strong repeat chemistry, fast communication, and spotless history with.
                        </p>
                      </div>
                      <div className="inline-flex rounded-xl bg-[#2F3A25] p-1 border border-[#E5D9C3]/15 text-[11px] font-semibold">
                        <button
                          type="button"
                          onClick={() => setSynergyFilter('recommended')}
                          className={`rounded-lg px-2.5 py-1 cursor-pointer ${
                            synergyFilter === 'recommended'
                              ? 'bg-[#B76E50] text-white'
                              : 'text-[#F5EFE4]/75 hover:text-white'
                          }`}
                        >
                          For My Role
                        </button>
                        <button
                          type="button"
                          onClick={() => setSynergyFilter('all')}
                          className={`rounded-lg px-2.5 py-1 cursor-pointer ${
                            synergyFilter === 'all'
                              ? 'bg-[#B76E50] text-white'
                              : 'text-[#F5EFE4]/75 hover:text-white'
                          }`}
                        >
                          All Partners
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3.5">
                      {visibleSynergy.map((conn) => (
                        <div
                          key={conn.id}
                          className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-4 sm:p-5 space-y-3 shadow-xs"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="rounded-md bg-[#B76E50] text-white px-2 py-0.5 text-[10px] font-bold">
                                  {conn.connectionTag}
                                </span>
                                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#242D1C]/65">
                                  {conn.partnerRole === 'subcontractor' ? 'Factory Partner' : 'Exporter Partner'}
                                </span>
                              </div>
                              <h4 className="mt-1 font-editorial text-lg font-semibold">
                                {conn.partnerName}
                              </h4>
                              <p className="text-xs text-[#242D1C]/75 inline-flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-[#8A4B32]" aria-hidden="true" />
                                {conn.location}
                              </p>
                            </div>
                            <div className="rounded-xl bg-[#3F4D32] text-[#E5D9C3] px-3 py-2 text-center shrink-0">
                              <p className="font-mono text-lg font-bold leading-none">
                                {conn.synergyScore}%
                              </p>
                              <p className="text-[10px] opacity-80 mt-1">Synergy</p>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                            <div className="rounded-xl bg-[#EFE6D5] p-2.5">
                              <p className="text-[10px] font-sans text-[#242D1C]/65">Repeat Runs</p>
                              <p className="font-bold">{conn.repeatOrders} orders</p>
                            </div>
                            <div className="rounded-xl bg-[#EFE6D5] p-2.5">
                              <p className="text-[10px] font-sans text-[#242D1C]/65">Total Volume</p>
                              <p className="font-bold">{(conn.totalVolumePcs / 1000).toFixed(0)}k pcs</p>
                            </div>
                            <div className="rounded-xl bg-[#EFE6D5] p-2.5">
                              <p className="text-[10px] font-sans text-[#242D1C]/65">Avg Reply</p>
                              <p className="font-bold">{conn.avgResponseMinutes} min</p>
                            </div>
                          </div>

                          <ul className="space-y-1 text-xs text-[#242D1C]/85">
                            {conn.sharedStrengths.map((s) => (
                              <li key={s} className="flex items-start gap-1.5">
                                <Star className="w-3.5 h-3.5 text-[#B76E50] shrink-0 mt-0.5" aria-hidden="true" />
                                <span>{s}</span>
                              </li>
                            ))}
                          </ul>

                          <div className="pt-2.5 border-t border-[#CBBBA0] flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-[#242D1C]/70 inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                              Last: {conn.lastWorkedTogether}
                            </span>
                            <button
                              type="button"
                              onClick={() => onConnectSynergyPartner(conn)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#B76E50] hover:bg-[#9A573C] text-white px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Start Repeat Connection</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 4. SETTINGS */}
                {activeSection === 'settings' && (
                  <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 space-y-4">
                    <div>
                      <h3 className="font-editorial text-xl font-semibold">Workspace Settings</h3>
                      <p className="text-xs text-[#242D1C]/75 mt-0.5">
                        Configure deterministic defaults and AI summary preferences for your live pitch demo.
                      </p>
                    </div>

                    <div className="space-y-3">
                      <label className="flex items-center justify-between gap-3 rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3.5 cursor-pointer">
                        <div>
                          <span className="block text-xs font-bold">Auto-Expand TL;DR Summaries</span>
                          <span className="block text-[11px] text-[#242D1C]/70">
                            Show concise bullet summaries alongside Banglish messages by default.
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={settings.autoExpandTldr}
                          onChange={(e) =>
                            onChangeSettings({ ...settings, autoExpandTldr: e.target.checked })
                          }
                          className="h-4 w-4 accent-[#B76E50]"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-3 rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3.5 cursor-pointer">
                        <div>
                          <span className="block text-xs font-bold">Strict Red Risk Alarms</span>
                          <span className="block text-[11px] text-[#242D1C]/70">
                            Highlight AQL 2.5 breaches, 0-day buffers, and fabric shortfalls in crimson red.
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={settings.strictAqlAlerts}
                          onChange={(e) =>
                            onChangeSettings({ ...settings, strictAqlAlerts: e.target.checked })
                          }
                          className="h-4 w-4 accent-[#B76E50]"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-3 rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3.5 cursor-pointer">
                        <div>
                          <span className="block text-xs font-bold">Bangla / Banglish Floor Alerts</span>
                          <span className="block text-[11px] text-[#242D1C]/70">
                            Keep bilingual translation hints active on daily supervisor updates.
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={settings.banglishNotifications}
                          onChange={(e) =>
                            onChangeSettings({
                              ...settings,
                              banglishNotifications: e.target.checked,
                            })
                          }
                          className="h-4 w-4 accent-[#B76E50]"
                        />
                      </label>

                      <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3.5 space-y-2">
                        <div className="flex justify-between text-xs font-bold">
                          <label htmlFor="setting-default-wastage">
                            Default Cutting Wastage Allowance (%)
                          </label>
                          <span className="font-mono text-[#8A4B32]">
                            {settings.defaultWastagePct}%
                          </span>
                        </div>
                        <input
                          id="setting-default-wastage"
                          type="range"
                          min={4}
                          max={10}
                          step={0.5}
                          value={settings.defaultWastagePct}
                          onChange={(e) =>
                            onChangeSettings({
                              ...settings,
                              defaultWastagePct: Number(e.target.value),
                            })
                          }
                          className="w-full accent-[#B76E50] cursor-pointer"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* 5. THEME */}
                {activeSection === 'theme' && (
                  <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-5 space-y-4">
                    <div>
                      <h3 className="font-editorial text-xl font-semibold">Workspace Theme</h3>
                      <p className="text-xs text-[#242D1C]/75 mt-0.5">
                        Adjust the opaque factory-floor canvas tint while preserving Bunon’s Olive, Terracotta, and Cream identity.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      {THEME_OPTIONS.map((opt) => {
                        const selected = theme === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onChangeTheme(opt.id)}
                            aria-pressed={selected}
                            className={`w-full text-left rounded-xl border p-3.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                              selected
                                ? 'bg-white border-2 border-[#B76E50] shadow-xs'
                                : 'bg-[#EFE6D5] border-[#CBBBA0] hover:bg-white/80'
                            }`}
                          >
                            <div>
                              <p className="text-xs font-bold text-[#242D1C] flex items-center gap-1.5">
                                <Package className="w-3.5 h-3.5 text-[#8A4B32]" aria-hidden="true" />
                                {opt.name}
                              </p>
                              <p className="text-[11px] text-[#242D1C]/75 mt-0.5">{opt.desc}</p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {opt.swatches.map((hex) => (
                                <span
                                  key={hex}
                                  className="h-5 w-5 rounded-full border border-[#242D1C]/20"
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
};
