import React, { useState } from 'react';
import { FileText, ListChecks } from 'lucide-react';
import type { TldrBullet } from '../types/bunon';

interface TldrToggleCardProps {
  title: string;
  subtitle?: string;
  fullText: string;
  tldrBullets: TldrBullet[];
  banglaFont?: boolean;
  defaultMode?: 'full' | 'tldr';
  surface?: 'cream' | 'olive' | 'deep' | 'terracotta';
  tldrButtonLabel?: string;
}

export const TldrToggleCard: React.FC<TldrToggleCardProps> = ({
  title,
  subtitle,
  fullText,
  tldrBullets,
  banglaFont = false,
  defaultMode = 'full',
  surface = 'cream',
  tldrButtonLabel,
}) => {
  const [mode, setMode] = useState<'full' | 'tldr'>(defaultMode);

  const isCream = surface === 'cream';
  const containerSurface = isCream
    ? 'bg-[#E5D9C3] text-[#242D1C] border-[#CBBBA0]'
    : surface === 'deep'
      ? 'bg-[#2F3A25] text-[#F5EFE4] border-[#6D805B]/45'
      : surface === 'terracotta'
        ? 'bg-[#8A4B32]/45 text-[#F5EFE4] border-[#F5EFE4]/20'
        : 'bg-[#3F4D32] text-[#F5EFE4] border-[#6D805B]/50';

  const isTldr = mode === 'tldr';

  return (
    <div className={`rounded-2xl border p-5 transition-colors duration-200 shadow-xs ${containerSurface}`}>
      <div
        className={`flex flex-wrap items-start justify-between gap-3 pb-4 border-b ${
          isCream ? 'border-[#CBBBA0]' : 'border-[#F5EFE4]/15'
        }`}
      >
        <div className="min-w-0">
          <h4
            className={`font-editorial text-lg font-semibold leading-snug ${
              isCream ? 'text-[#242D1C]' : 'text-[#F5EFE4]'
            }`}
          >
            {title}
          </h4>
          {subtitle && (
            <p className={`mt-0.5 text-xs ${isCream ? 'text-[#242D1C]/70' : 'text-[#F5EFE4]/75'}`}>
              {subtitle}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMode(isTldr ? 'full' : 'tldr')}
          aria-pressed={isTldr}
          aria-label={tldrButtonLabel || `Toggle TL;DR summary for ${title}`}
          className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
            isTldr
              ? isCream
                ? 'bg-[#3F4D32] text-[#F5EFE4] hover:bg-[#2F3A25]'
                : 'bg-[#E5D9C3] text-[#242D1C] shadow-sm hover:bg-[#D7C8AC]'
              : 'bg-[#B76E50] text-white hover:bg-[#9A573C]'
          }`}
        >
          {isTldr ? (
            <>
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Show Full Text</span>
            </>
          ) : (
            <>
              <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
              <span>TL;DR</span>
            </>
          )}
        </button>
      </div>

      <div className="mt-4">
        {isTldr ? (
          <div className="space-y-2.5">
            <p
              className={`text-xs font-semibold ${
                isCream ? 'text-[#8A4B32]' : 'text-[#F5EFE4]/75'
              }`}
            >
              Summary · Key Verified Figures
            </p>
            <ul className="space-y-2.5">
              {tldrBullets.map((item, idx) => (
                <li
                  key={`${item.label}-${idx}`}
                  className={`flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-2.5 rounded-xl px-3.5 py-2.5 border ${
                    isCream
                      ? 'bg-[#EFE6D5] border-[#CBBBA0]'
                      : 'bg-[#242D1C]/45 border-[#F5EFE4]/10'
                  }`}
                >
                  <span
                    className={`text-xs font-medium shrink-0 ${
                      isCream ? 'text-[#242D1C]/70' : 'text-[#F5EFE4]/75'
                    }`}
                  >
                    {item.label}:
                  </span>
                  <span
                    className={`text-sm font-bold tabular-nums shrink-0 ${
                      isCream ? 'text-[#8A4B32]' : 'text-[#F5EFE4]'
                    }`}
                  >
                    {item.highlight}
                  </span>
                  {item.detail && (
                    <span
                      className={`text-xs leading-relaxed ${
                        isCream ? 'text-[#242D1C]/80' : 'text-[#F5EFE4]/80'
                      }`}
                    >
                      — {item.detail}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div
            className={`space-y-3 text-sm leading-relaxed whitespace-pre-line ${
              isCream ? 'text-[#242D1C]/90' : 'text-[#F5EFE4]/92'
            } ${banglaFont ? 'font-bangla text-[15px]' : ''}`}
          >
            {fullText}
          </div>
        )}
      </div>
    </div>
  );
};
