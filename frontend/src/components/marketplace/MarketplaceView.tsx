import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Star,
  ShieldAlert,
  Package,
  Store,
  Search,
  Sparkles,
  TrendingUp,
  BadgePercent,
  Wallet,
  CheckCircle2,
  MapPin,
  ArrowUpRight,
  PlusCircle,
  X,
  AlertCircle,
} from 'lucide-react';
import type {
  MarketplacePartner,
  MarketplacePreset,
  UnsoldLot,
} from '../../types/bunon';
import {
  filterAndSortPartners,
  filterAndSortUnsoldLots,
} from '../../logic/marketplace';
import { formatBdt, formatUnitPrice } from '../../logic/orderMath';
import { TwoSidedTrustArt } from '../VectorArt';

interface MarketplaceViewProps {
  partners: MarketplacePartner[];
  unsoldLots: UnsoldLot[];
  onReserveLot: (lotId: string) => void;
  onContactPartner: (partnerId: string) => void;
  onPostUnsoldLot: (payload: {
    title: string;
    garmentCategory: UnsoldLot['garmentCategory'];
    sellerName: string;
    location: string;
    quantityPcs: number;
    unitPriceBdt: number;
    originalFobBdt: number;
    gsmSpec: string;
    qcGrade: string;
    reasonUnsold: string;
  }) => void;
}

type MarketplaceSection = 'lots' | 'directory';

const PRESET_TABS: {
  id: MarketplacePreset;
  label: string;
  hint: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'highest_rated', label: 'Highest Rated', hint: 'Top verified stars', icon: Star },
  { id: 'promising', label: 'Promising', hint: 'Rising trial stars', icon: TrendingUp },
  { id: 'cheapest', label: 'Cheapest CM', hint: 'Lowest factory rate', icon: BadgePercent },
  { id: 'most_paid', label: 'Most Paid Exporters', hint: 'Highest verified payouts', icon: Wallet },
];

export const MarketplaceView: React.FC<MarketplaceViewProps> = ({
  partners,
  unsoldLots,
  onReserveLot,
  onContactPartner,
  onPostUnsoldLot,
}) => {
  const [section, setSection] = useState<MarketplaceSection>('directory');

  // Partner Directory filters
  const [roleFilter, setRoleFilter] = useState<'all' | 'subcontractor' | 'exporter'>('all');
  const [preset, setPreset] = useState<MarketplacePreset>('highest_rated');
  const [partnerRiskFilter, setPartnerRiskFilter] = useState<'all' | 'safe_only' | 'risky_only'>('all');
  const [partnerQuery, setPartnerQuery] = useState('');

  // Unsold Lots filters
  const [lotCategory, setLotCategory] = useState<'all' | UnsoldLot['garmentCategory']>('all');
  const [lotRiskFilter, setLotRiskFilter] = useState<'all' | 'safe_only' | 'risky_only'>('all');
  const [lotSort, setLotSort] = useState<'cheapest' | 'largest' | 'discount'>('cheapest');
  const [lotQuery, setLotQuery] = useState('');

  // List Unsold Lot form state (usable by Factories & Exporters)
  const [showPostForm, setShowPostForm] = useState(false);
  const [lotTitle, setLotTitle] = useState('4,200 pcs 200 GSM Combed Cotton Crew Tees (Overrun)');
  const [lotCatInput, setLotCatInput] = useState<UnsoldLot['garmentCategory']>('T-Shirts');
  const [lotSeller, setLotSeller] = useState('Meghna Stitch Works');
  const [lotLocation, setLotLocation] = useState('Tongi BSCIC, Gazipur');
  const [lotQty, setLotQty] = useState('4200');
  const [lotPrice, setLotPrice] = useState('145');
  const [lotFob, setLotFob] = useState('255');
  const [lotGsm, setLotGsm] = useState('200 GSM · 100% Cotton');
  const [lotReason, setLotReason] = useState(
    'Verified factory cutting overrun packed in export cartons — ready for gate inspection.'
  );
  const [lotFormError, setLotFormError] = useState<string | null>(null);

  const filteredPartners = useMemo(
    () =>
      filterAndSortPartners(partners, {
        roleFilter,
        preset,
        riskFilter: partnerRiskFilter,
        query: partnerQuery,
      }),
    [partners, roleFilter, preset, partnerRiskFilter, partnerQuery]
  );

  const filteredLots = useMemo(
    () =>
      filterAndSortUnsoldLots(unsoldLots, {
        category: lotCategory,
        riskFilter: lotRiskFilter,
        sortBy: lotSort,
        query: lotQuery,
      }),
    [unsoldLots, lotCategory, lotRiskFilter, lotSort, lotQuery]
  );

  const riskyPartnerCount = partners.filter((p) => Boolean(p.riskAlarm)).length;
  const riskyLotCount = unsoldLots.filter((l) => Boolean(l.riskAlarm)).length;

  const handleCreateLot = (e: React.FormEvent) => {
    e.preventDefault();
    const qtyNum = Number(lotQty);
    const priceNum = Number(lotPrice);
    const fobNum = Number(lotFob);
    if (!lotTitle.trim() || lotTitle.trim().length < 6) {
      setLotFormError('Please enter a descriptive lot title.');
      return;
    }
    if (!Number.isFinite(qtyNum) || qtyNum < 100) {
      setLotFormError('Lot quantity must be at least 100 pieces.');
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum <= 0 || !Number.isFinite(fobNum) || fobNum <= priceNum) {
      setLotFormError('Unit clearance price must be positive and below original FOB.');
      return;
    }
    setLotFormError(null);
    onPostUnsoldLot({
      title: lotTitle.trim(),
      garmentCategory: lotCatInput,
      sellerName: lotSeller.trim() || 'Meghna Stitch Works',
      location: lotLocation.trim() || 'Tongi BSCIC, Gazipur',
      quantityPcs: Math.round(qtyNum),
      unitPriceBdt: Math.round(priceNum),
      originalFobBdt: Math.round(fobNum),
      gsmSpec: lotGsm.trim() || '180 GSM · Cotton Knit',
      qcGrade: 'AQL 2.5 Passed (Verified)',
      reasonUnsold: lotReason.trim() || 'Export overrun ready for gate inspection.',
    });
    setShowPostForm(false);
  };

  return (
    <div className="space-y-6">
      {/* Warm Sand Editorial Marketplace Header */}
      <section className="rounded-3xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-6 sm:p-8 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 rounded-2xl bg-[#B76E50] flex items-center justify-center shrink-0">
              <Store className="w-6 h-6 text-[#F5EFE4]" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#8A4B32]">
                Bunon Marketplace · Open to Both Exporters &amp; Verified Factories
              </p>
              <h1 className="mt-1 font-editorial text-2xl sm:text-3xl font-semibold text-[#242D1C] tracking-tight">
                Verified Partners &amp; Unsold Export Lots
              </h1>
              <p className="mt-1 text-sm text-[#242D1C]/80 max-w-2xl">
                Compare highest-rated, promising, cheapest CM factories and most-paid exporters, send direct capacity requests, or trade verified unsold export lots with transparent red risk alarms.
              </p>
            </div>
          </div>

          {/* Section Switcher */}
          <div
            role="tablist"
            aria-label="Marketplace sections"
            className="inline-flex items-center rounded-2xl bg-[#D9CCB3] p-1.5 border border-[#CBBBA0] shrink-0 self-start lg:self-center"
          >
            <button
              type="button"
              role="tab"
              aria-selected={section === 'directory'}
              onClick={() => setSection('directory')}
              className={`relative inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer ${
                section === 'directory'
                  ? 'text-[#F5EFE4]'
                  : 'text-[#242D1C]/80 hover:text-[#242D1C]'
              }`}
            >
              {section === 'directory' && (
                <motion.span
                  layoutId="marketplaceSectionPill"
                  transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                  className="absolute inset-0 rounded-xl bg-[#B76E50] shadow-xs"
                />
              )}
              <Sparkles className="relative z-10 w-4 h-4" aria-hidden="true" />
              <span className="relative z-10">Exporters &amp; Subcontractors ({partners.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'lots'}
              onClick={() => setSection('lots')}
              className={`relative inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer ${
                section === 'lots'
                  ? 'text-[#F5EFE4]'
                  : 'text-[#242D1C]/80 hover:text-[#242D1C]'
              }`}
            >
              {section === 'lots' && (
                <motion.span
                  layoutId="marketplaceSectionPill"
                  transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                  className="absolute inset-0 rounded-xl bg-[#B76E50] shadow-xs"
                />
              )}
              <Package className="relative z-10 w-4 h-4" aria-hidden="true" />
              <span className="relative z-10">Unsold Lots ({unsoldLots.length})</span>
            </button>
          </div>
        </div>
      </section>

      <div className="overflow-x-clip">
        <AnimatePresence mode="wait">
          <motion.div
            key={section}
            initial={{ opacity: 0, x: section === 'lots' ? 48 : -48 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: section === 'lots' ? -48 : 48 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* SECTION 1: VERIFIED PARTNERS DIRECTORY */}
      {section === 'directory' && (
        <div className="space-y-5">
          {/* Curated Highlight Presets & Filter Bar */}
          <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              {PRESET_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = preset === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setPreset(tab.id);
                      if (tab.id === 'cheapest') setRoleFilter('subcontractor');
                      else if (tab.id === 'most_paid') setRoleFilter('exporter');
                      else setRoleFilter('all');
                    }}
                    aria-pressed={active}
                    className={`rounded-xl px-3.5 py-3 text-left border transition-all cursor-pointer flex items-center gap-3 ${
                      active
                        ? 'bg-[#B76E50] border-[#9A573C] text-[#F5EFE4] shadow-xs'
                        : 'bg-[#EFE6D5] border-[#CBBBA0] text-[#242D1C] hover:bg-[#D9CCB3]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <span className="block text-xs sm:text-sm font-bold truncate">
                        {tab.label}
                      </span>
                      <span
                        className={`block text-[11px] truncate ${
                          active ? 'text-[#F5EFE4]/85' : 'text-[#242D1C]/65'
                        }`}
                      >
                        {tab.hint}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-[#CBBBA0]">
              <div className="flex flex-wrap items-center gap-2">
                {/* Role Filter */}
                <div className="inline-flex rounded-xl bg-[#D9CCB3] p-1">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'subcontractor', label: 'Subcontractors' },
                      { id: 'exporter', label: 'Exporters' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setRoleFilter(item.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        roleFilter === item.id
                          ? 'bg-[#3F4D32] text-[#F5EFE4]'
                          : 'text-[#242D1C]/80 hover:text-[#242D1C]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {/* Risk Filter */}
                <div className="inline-flex rounded-xl bg-[#D9CCB3] p-1">
                  <button
                    type="button"
                    onClick={() => setPartnerRiskFilter('all')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      partnerRiskFilter === 'all'
                        ? 'bg-[#3F4D32] text-[#F5EFE4]'
                        : 'text-[#242D1C]/80'
                    }`}
                  >
                    All Statuses
                  </button>
                  <button
                    type="button"
                    onClick={() => setPartnerRiskFilter('safe_only')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      partnerRiskFilter === 'safe_only'
                        ? 'bg-[#3F4D32] text-[#F5EFE4]'
                        : 'text-[#242D1C]/80'
                    }`}
                  >
                    Verified Clean
                  </button>
                  <button
                    type="button"
                    onClick={() => setPartnerRiskFilter('risky_only')}
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                      partnerRiskFilter === 'risky_only'
                        ? 'bg-[#B91C1C] text-white'
                        : 'text-[#B91C1C] hover:bg-[#FEE2E2]'
                    }`}
                  >
                    <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Risk Alarms ({riskyPartnerCount})</span>
                  </button>
                </div>
              </div>

              {/* Search Input */}
              <div className="relative w-full md:w-64">
                <Search
                  className="w-4 h-4 text-[#242D1C]/50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <label htmlFor="marketplace-partner-search" className="sr-only">
                  Search factories or exporters
                </label>
                <input
                  id="marketplace-partner-search"
                  type="search"
                  value={partnerQuery}
                  onChange={(e) => setPartnerQuery(e.target.value)}
                  placeholder="Search name or location..."
                  className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] pl-9 pr-3 py-2 text-xs text-[#242D1C] placeholder:text-[#242D1C]/45 focus:border-[#B76E50] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Partner Cards Grid */}
          {filteredPartners.length === 0 ? (
            <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-8 text-center space-y-2">
              <p className="font-editorial text-lg font-semibold">
                No matching verified partners found
              </p>
              <p className="text-xs text-[#242D1C]/70">
                Try switching the preset filter or clearing your search query.
              </p>
              <button
                type="button"
                onClick={() => {
                  setPreset('highest_rated');
                  setRoleFilter('all');
                  setPartnerRiskFilter('all');
                  setPartnerQuery('');
                }}
                className="mt-2 inline-flex items-center rounded-xl bg-[#B76E50] text-[#F5EFE4] px-4 py-2 text-xs font-bold cursor-pointer"
              >
                Reset Marketplace Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {filteredPartners.map((partner) => {
                const hasRisk = Boolean(partner.riskAlarm);
                return (
                  <article
                    key={partner.id}
                    className={`rounded-2xl bg-[#E5D9C3] text-[#242D1C] border p-5 flex flex-col justify-between space-y-4 shadow-xs ${
                      hasRisk ? 'border-[#DC2626] ring-1 ring-[#DC2626]/30' : 'border-[#CBBBA0]'
                    }`}
                  >
                    <div className="space-y-3">
                      {/* Red Risk Alarm Banner if Risky */}
                      {partner.riskAlarm && (
                        <div
                          role="alert"
                          className="rounded-xl bg-[#B91C1C] text-white px-3.5 py-2.5 text-xs font-semibold flex items-start gap-2"
                        >
                          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{partner.riskAlarm}</span>
                        </div>
                      )}

                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                            <span className="text-[#8A4B32]">
                              {partner.role === 'subcontractor' ? 'Subcontractor' : 'Exporter'}
                            </span>
                            <span aria-hidden="true" className="text-[#242D1C]/35">·</span>
                            <span className="text-[#242D1C]/70">{partner.demoTag}</span>
                            {partner.isPromising && (
                              <>
                                <span aria-hidden="true" className="text-[#242D1C]/35">·</span>
                                <span className="text-[#3F4D32] font-bold">Promising</span>
                              </>
                            )}
                          </div>
                          <h3 className="mt-1 font-editorial text-xl font-semibold text-[#242D1C]">
                            {partner.name}
                          </h3>
                          <p className="mt-0.5 text-xs text-[#242D1C]/70 flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-[#B76E50]" aria-hidden="true" />
                            <span>{partner.location}</span>
                          </p>
                        </div>

                        <div
                          className={`rounded-xl px-3 py-1.5 text-right shrink-0 ${
                            hasRisk
                              ? 'bg-[#FEF2F2] border border-[#DC2626]/40 text-[#991B1B]'
                              : 'bg-[#B76E50] text-[#F5EFE4]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1 font-mono text-sm font-bold tabular-nums">
                            <Star
                              className={`w-3.5 h-3.5 ${
                                hasRisk ? 'fill-[#DC2626] text-[#DC2626]' : 'fill-[#F5EFE4] text-[#F5EFE4]'
                              }`}
                              aria-hidden="true"
                            />
                            {partner.verifiedRating.toFixed(2)}
                          </span>
                          <span className="block text-[10px] opacity-85 tabular-nums">
                            {partner.ratingCount} verified
                          </span>
                        </div>
                      </div>

                      <p className="text-xs text-[#242D1C]/85 leading-relaxed">
                        {partner.highlightNote}
                      </p>

                      {/* Key Metrics Row */}
                      <div className="grid grid-cols-3 gap-2.5 pt-1">
                        <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3">
                          <span className="block text-[10px] text-[#242D1C]/65">
                            {partner.role === 'subcontractor' ? 'On-Time Delivery' : 'On-Time Payout'}
                          </span>
                          <span
                            className={`mt-0.5 block font-mono text-base font-bold tabular-nums ${
                              partner.onTimePct < 80 ? 'text-[#B91C1C]' : 'text-[#242D1C]'
                            }`}
                          >
                            {partner.onTimePct}%
                          </span>
                        </div>

                        {partner.role === 'subcontractor' ? (
                          <>
                            <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3">
                              <span className="block text-[10px] text-[#242D1C]/65">Typical CM</span>
                              <span className="mt-0.5 block font-mono text-base font-bold text-[#8A4B32] tabular-nums">
                                {formatUnitPrice(partner.cmRateBdt || 40)}/pc
                              </span>
                            </div>
                            <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3">
                              <span className="block text-[10px] text-[#242D1C]/65">QC Pass</span>
                              <span className="mt-0.5 block font-mono text-base font-bold text-[#242D1C] tabular-nums">
                                {(partner.qcPassPct || 97).toFixed(1)}%
                              </span>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3">
                              <span className="block text-[10px] text-[#242D1C]/65">Total Verified Paid</span>
                              <span className="mt-0.5 block font-mono text-base font-bold text-[#8A4B32] tabular-nums">
                                ৳{((partner.totalPaidLakhsBdt || 0) / 100).toFixed(2)} Cr
                              </span>
                            </div>
                            <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3">
                              <span className="block text-[10px] text-[#242D1C]/65">Avg Payout</span>
                              <span
                                className={`mt-0.5 block font-mono text-base font-bold tabular-nums ${
                                  (partner.avgPaymentDays || 8) > 15 ? 'text-[#B91C1C]' : 'text-[#242D1C]'
                                }`}
                              >
                                {partner.avgPaymentDays} days
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[#CBBBA0] flex items-center justify-between gap-3">
                      <span className="text-xs text-[#242D1C]/70 font-mono tabular-nums">
                        {partner.completedOrders} completed orders
                      </span>
                      <button
                        type="button"
                        onClick={() => onContactPartner(partner.id)}
                        disabled={partner.contacted}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                          partner.contacted
                            ? 'bg-[#3F4D32] text-[#F5EFE4] cursor-default'
                            : hasRisk
                              ? 'bg-[#242D1C] hover:bg-[#3F4D32] text-[#F5EFE4]'
                              : 'bg-[#B76E50] hover:bg-[#9A573C] text-[#F5EFE4]'
                        }`}
                      >
                        {partner.contacted ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {partner.role === 'exporter' ? 'Request Sent' : 'Intro Sent'}
                            </span>
                          </>
                        ) : (
                          <>
                            <span>
                              {partner.role === 'subcontractor'
                                ? 'Invite to Quote'
                                : 'Send Capacity Request'}
                            </span>
                            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </>
                        )}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: UNSOLD EXPORT LOTS EXCHANGE */}
      {section === 'lots' && (
        <div className="space-y-5">
          {/* Unsold Lot Filter Bar + Post Lot Button */}
          <div className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  ['all', 'T-Shirts', 'Hoodies & Fleece', 'Polos', 'Kids Knit'] as const
                ).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setLotCategory(cat)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      lotCategory === cat
                        ? 'bg-[#B76E50] text-[#F5EFE4]'
                        : 'bg-[#D9CCB3] text-[#242D1C]/85 hover:bg-[#CBBBA0]'
                    }`}
                  >
                    {cat === 'all' ? 'All Categories' : cat}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <label htmlFor="lot-sort-select" className="sr-only">
                  Sort unsold lots
                </label>
                <select
                  id="lot-sort-select"
                  value={lotSort}
                  onChange={(e) => setLotSort(e.target.value as 'cheapest' | 'largest' | 'discount')}
                  className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3 py-2 text-xs font-semibold text-[#242D1C]"
                >
                  <option value="cheapest">Sort: Cheapest Unit Price</option>
                  <option value="discount">Sort: Biggest Discount</option>
                  <option value="largest">Sort: Largest Lot Volume</option>
                </select>

                <button
                  type="button"
                  onClick={() =>
                    setLotRiskFilter((prev) =>
                      prev === 'risky_only' ? 'all' : 'risky_only'
                    )
                  }
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                    lotRiskFilter === 'risky_only'
                      ? 'bg-[#B91C1C] border-[#991B1B] text-white'
                      : 'bg-[#FEF2F2] border-[#DC2626]/40 text-[#B91C1C] hover:bg-[#FEE2E2]'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Risk Marked ({riskyLotCount})</span>
                </button>

                <div className="relative w-full sm:w-48">
                  <Search
                    className="w-4 h-4 text-[#242D1C]/50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <label htmlFor="lot-search-input" className="sr-only">
                    Search unsold lots
                  </label>
                  <input
                    id="lot-search-input"
                    type="search"
                    value={lotQuery}
                    onChange={(e) => setLotQuery(e.target.value)}
                    placeholder="Search GSM or lot..."
                    className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] pl-9 pr-3 py-2 text-xs text-[#242D1C] placeholder:text-[#242D1C]/45 focus:border-[#B76E50] focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setShowPostForm((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#3F4D32] hover:bg-[#2F3A25] text-[#F5EFE4] px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                >
                  {showPostForm ? (
                    <>
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Close Form</span>
                    </>
                  ) : (
                    <>
                      <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>List Unsold Lot</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Expandable List Unsold Lot Form for Factories & Exporters */}
            {showPostForm && (
              <form
                onSubmit={handleCreateLot}
                className="rounded-2xl bg-[#EFE6D5] border border-[#CBBBA0] p-4 sm:p-5 space-y-3.5"
                noValidate
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-editorial text-lg font-semibold text-[#242D1C]">
                      Publish an Unsold Export Lot (Factory or Exporter)
                    </h2>
                    <p className="text-xs text-[#242D1C]/70">
                      Clear cancelled PO stock or verified cutting overruns straight to local buying houses and exporters.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="new-lot-title" className="block text-xs font-semibold text-[#242D1C] mb-1">
                      Lot Title
                    </label>
                    <input
                      id="new-lot-title"
                      type="text"
                      value={lotTitle}
                      onChange={(e) => setLotTitle(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#CBBBA0] px-3 py-2 text-xs text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-lot-category" className="block text-xs font-semibold text-[#242D1C] mb-1">
                      Category
                    </label>
                    <select
                      id="new-lot-category"
                      value={lotCatInput}
                      onChange={(e) => setLotCatInput(e.target.value as UnsoldLot['garmentCategory'])}
                      className="w-full rounded-xl bg-white border border-[#CBBBA0] px-3 py-2 text-xs text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                    >
                      <option value="T-Shirts">T-Shirts</option>
                      <option value="Hoodies & Fleece">Hoodies &amp; Fleece</option>
                      <option value="Polos">Polos</option>
                      <option value="Kids Knit">Kids Knit</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="new-lot-seller" className="block text-xs font-semibold text-[#242D1C] mb-1">
                      Factory / Seller Name
                    </label>
                    <input
                      id="new-lot-seller"
                      type="text"
                      value={lotSeller}
                      onChange={(e) => setLotSeller(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#CBBBA0] px-3 py-2 text-xs text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-lot-qty" className="block text-xs font-semibold text-[#242D1C] mb-1">
                      Quantity (pcs)
                    </label>
                    <input
                      id="new-lot-qty"
                      type="number"
                      min={100}
                      step={100}
                      value={lotQty}
                      onChange={(e) => setLotQty(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#CBBBA0] px-3 py-2 text-xs font-mono text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-lot-price" className="block text-xs font-semibold text-[#242D1C] mb-1">
                      Clearance Price (৳/pc)
                    </label>
                    <input
                      id="new-lot-price"
                      type="number"
                      min={20}
                      value={lotPrice}
                      onChange={(e) => setLotPrice(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#CBBBA0] px-3 py-2 text-xs font-mono text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-lot-fob" className="block text-xs font-semibold text-[#242D1C] mb-1">
                      Original FOB (৳/pc)
                    </label>
                    <input
                      id="new-lot-fob"
                      type="number"
                      min={30}
                      value={lotFob}
                      onChange={(e) => setLotFob(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#CBBBA0] px-3 py-2 text-xs font-mono text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-lot-gsm" className="block text-xs font-semibold text-[#242D1C] mb-1">
                      Fabric / GSM Spec
                    </label>
                    <input
                      id="new-lot-gsm"
                      type="text"
                      value={lotGsm}
                      onChange={(e) => setLotGsm(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#CBBBA0] px-3 py-2 text-xs text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="new-lot-location" className="block text-xs font-semibold text-[#242D1C] mb-1">
                      Gate Inspection Location
                    </label>
                    <input
                      id="new-lot-location"
                      type="text"
                      value={lotLocation}
                      onChange={(e) => setLotLocation(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#CBBBA0] px-3 py-2 text-xs text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="new-lot-reason" className="block text-xs font-semibold text-[#242D1C] mb-1">
                      Reason Available &amp; Packing Note
                    </label>
                    <input
                      id="new-lot-reason"
                      type="text"
                      value={lotReason}
                      onChange={(e) => setLotReason(e.target.value)}
                      className="w-full rounded-xl bg-white border border-[#CBBBA0] px-3 py-2 text-xs text-[#242D1C] focus:border-[#B76E50] focus:outline-none"
                    />
                  </div>
                </div>

                {lotFormError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-[#B91C1C] text-white px-3.5 py-2 text-xs font-semibold flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{lotFormError}</span>
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPostForm(false)}
                    className="rounded-xl bg-[#D9CCB3] hover:bg-[#CBBBA0] text-[#242D1C] px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-[#B76E50] hover:bg-[#9A573C] text-[#F5EFE4] px-5 py-2 text-xs font-bold cursor-pointer"
                  >
                    Publish Lot to Marketplace
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Unsold Lots Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {filteredLots.map((lot) => {
              const discountPct = Math.round(
                ((lot.originalFobBdt - lot.unitPriceBdt) / lot.originalFobBdt) * 100
              );
              const totalLotValue = lot.quantityPcs * lot.unitPriceBdt;
              const hasRisk = Boolean(lot.riskAlarm);

              return (
                <article
                  key={lot.id}
                  className={`rounded-2xl bg-[#E5D9C3] text-[#242D1C] border p-5 flex flex-col justify-between space-y-4 shadow-xs ${
                    hasRisk ? 'border-[#DC2626] ring-1 ring-[#DC2626]/30' : 'border-[#CBBBA0]'
                  }`}
                >
                  <div className="space-y-3">
                    {lot.riskAlarm && (
                      <div
                        role="alert"
                        className="rounded-xl bg-[#B91C1C] text-white px-3.5 py-2.5 text-xs font-semibold flex items-start gap-2"
                      >
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{lot.riskAlarm}</span>
                      </div>
                    )}

                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#242D1C]/70">
                          <span className="font-mono font-bold text-[#8A4B32]">{lot.lotCode}</span>
                          <span aria-hidden="true">·</span>
                          <span>{lot.garmentCategory}</span>
                          <span aria-hidden="true">·</span>
                          <span>{lot.location}</span>
                        </div>
                        <h3 className="mt-1 font-editorial text-lg font-semibold text-[#242D1C] leading-snug">
                          {lot.title}
                        </h3>
                        <p className="mt-0.5 text-xs text-[#242D1C]/75">
                          Seller: <strong className="text-[#242D1C]">{lot.sellerName}</strong> ({lot.sellerDemoTag})
                        </p>
                      </div>

                      <div className="rounded-xl bg-[#B76E50] text-[#F5EFE4] px-3 py-1.5 text-right shrink-0">
                        <span className="block font-mono text-base font-bold tabular-nums">
                          ৳{lot.unitPriceBdt}/pc
                        </span>
                        <span className="block text-[10px] text-[#F5EFE4]/85 tabular-nums">
                          {discountPct}% off FOB ৳{lot.originalFobBdt}
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-[#242D1C]/85 leading-relaxed">
                      {lot.reasonUnsold}
                    </p>

                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3">
                        <span className="block text-[10px] text-[#242D1C]/65">Spec</span>
                        <span className="mt-0.5 block text-xs font-semibold text-[#242D1C]">
                          {lot.gsmSpec}
                        </span>
                      </div>
                      <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3">
                        <span className="block text-[10px] text-[#242D1C]/65">QC Grade</span>
                        <span
                          className={`mt-0.5 block text-xs font-semibold ${
                            hasRisk ? 'text-[#B91C1C]' : 'text-[#3F4D32]'
                          }`}
                        >
                          {lot.qcGrade}
                        </span>
                      </div>
                      <div className="rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] p-3">
                        <span className="block text-[10px] text-[#242D1C]/65">Full Lot Value</span>
                        <span className="mt-0.5 block font-mono text-xs font-bold text-[#242D1C] tabular-nums">
                          {formatBdt(totalLotValue)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#CBBBA0] flex items-center justify-between gap-3">
                    <span className="text-xs font-mono font-semibold text-[#242D1C]/75 tabular-nums">
                      {lot.quantityPcs.toLocaleString('en-US')} pcs ready for gate inspection
                    </span>
                    <button
                      type="button"
                      onClick={() => onReserveLot(lot.id)}
                      disabled={lot.status === 'reserved'}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                        lot.status === 'reserved'
                          ? 'bg-[#3F4D32] text-[#F5EFE4] cursor-default'
                          : 'bg-[#B76E50] hover:bg-[#9A573C] text-[#F5EFE4]'
                      }`}
                    >
                      {lot.status === 'reserved' ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Offer Reserved</span>
                        </>
                      ) : (
                        <>
                          <span>Reserve / Buy Lot</span>
                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Subtle Bottom Verification Banner */}
      <div className="rounded-2xl bg-[#3F4D32] border border-[#E5D9C3]/20 p-4 flex items-center gap-3 text-xs text-[#F5EFE4]/85">
        <TwoSidedTrustArt className="w-9 h-9 shrink-0" />
        <p>
          Every rating, payout figure, and unsold lot risk mark on Bunon Marketplace comes strictly from verified platform events—synthetic demo data is clearly labeled for this pitch.
        </p>
      </div>
    </div>
  );
};
