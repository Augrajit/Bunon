import React, { useState } from 'react';
import { RotateCcw, LogOut, Info, HelpCircle, ChevronDown } from 'lucide-react';
import { ASSETS, BUNON_FAQS } from '../data/demoData';
import type { FaqCategory } from '../types/bunon';

interface FooterProps {
  onResetDemo: () => void;
  onLogout: () => void;
}

const FAQ_TABS: { id: 'all' | FaqCategory; label: string }[] = [
  { id: 'all', label: 'All Topics' },
  { id: 'onboarding', label: 'Onboarding' },
  { id: 'compliance', label: 'Factory Compliance' },
  { id: 'trust', label: 'Trust-Layer Policies' },
];

export const Footer: React.FC<FooterProps> = ({ onResetDemo, onLogout }) => {
  const [activeCategory, setActiveCategory] = useState<'all' | FaqCategory>('all');
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(BUNON_FAQS[0]?.id || null);

  const visibleFaqs =
    activeCategory === 'all'
      ? BUNON_FAQS
      : BUNON_FAQS.filter((item) => item.category === activeCategory);

  return (
    <footer className="relative z-10 mt-16 border-t border-[#E5D9C3]/20 bg-[#3F4D32]/96">
      {/* Inline FAQ Accordion Section inside Footer */}
      <section
        aria-label="Frequently Asked Questions"
        className="border-b border-[#E5D9C3]/15 bg-[#2F3A25]/85"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 space-y-5">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E5D9C3]/85">
                <HelpCircle className="w-3.5 h-3.5 text-[#B76E50]" aria-hidden="true" />
                Bunon Knowledge Base · Onboarding, Compliance &amp; Trust Policies
              </p>
              <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-semibold text-[#F5EFE4] tracking-tight">
                Frequently Asked Questions
              </h2>
            </div>

            {/* Category Filter Tabs */}
            <div
              role="tablist"
              aria-label="Filter FAQ topics"
              className="inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-[#3F4D32] p-1 border border-[#E5D9C3]/15"
            >
              {FAQ_TABS.map((tab) => {
                const selected = activeCategory === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setActiveCategory(tab.id);
                      const nextList =
                        tab.id === 'all'
                          ? BUNON_FAQS
                          : BUNON_FAQS.filter((f) => f.category === tab.id);
                      if (nextList.length > 0) {
                        setExpandedFaqId(nextList[0].id);
                      }
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      selected
                        ? 'bg-[#B76E50] text-white shadow-xs'
                        : 'text-[#F5EFE4]/80 hover:text-white hover:bg-[#2F3A25]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Clean Accordion Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 items-start gap-3">
            {visibleFaqs.map((item) => {
              const isOpen = expandedFaqId === item.id;
              return (
                <div
                  key={item.id}
                  className="rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] overflow-hidden shadow-xs"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedFaqId((prev) => (prev === item.id ? null : item.id))
                    }
                    aria-expanded={isOpen}
                    className="w-full px-4 py-3.5 text-left flex items-start justify-between gap-3 hover:bg-[#EFE6D5]/75 transition-colors cursor-pointer"
                  >
                    <div className="space-y-1">
                      <span className="inline-block rounded-md bg-[#3F4D32] text-[#E5D9C3] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide">
                        {item.tag}
                      </span>
                      <p className="font-editorial text-sm sm:text-base font-semibold text-[#242D1C] leading-snug">
                        {item.question}
                      </p>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 mt-1 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-[#8A4B32]' : 'text-[#242D1C]/65'
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <div className="px-4 pb-4 pt-2.5 text-xs sm:text-sm text-[#242D1C]/85 leading-relaxed border-t border-[#CBBBA0]/80 bg-[#EFE6D5]">
                      {item.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Compact Transparency & Session Controls Bar */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6 pb-24 sm:pb-6 sm:pr-56 lg:pr-56 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3">
          <div className="h-8 w-8 rounded-lg bg-[#F5EFE4] p-1 flex items-center justify-center shrink-0">
            <img
              src={ASSETS.logo}
              alt="Bunon logo"
              referrerPolicy="no-referrer"
              className="h-full w-full object-contain"
            />
          </div>
          <div className="text-xs text-[#F5EFE4]/80 leading-relaxed max-w-2xl">
            <span className="inline-flex items-center gap-1 font-semibold text-[#F5EFE4] mr-1.5">
              <Info className="w-3.5 h-3.5 text-[#B76E50]" aria-hidden="true" />
              Synthetic Demo Data Transparency:
            </span>
            All factory names and delivery histories in this pitch prototype are clearly labeled synthetic demo records. Real Bangladeshi factory names are never shown next to simulated scores; real verified track records build from completed orders.
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onResetDemo}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5EFE4]/25 bg-[#2F3A25] px-3.5 py-2 text-xs font-semibold text-[#F5EFE4] hover:bg-[#242D1C] transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset Demo</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F5EFE4]/20 px-3.5 py-2 text-xs font-medium text-[#F5EFE4]/85 hover:text-[#F5EFE4] hover:bg-[#2F3A25] transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Log Out</span>
          </button>
        </div>
      </div>
    </footer>
  );
};
