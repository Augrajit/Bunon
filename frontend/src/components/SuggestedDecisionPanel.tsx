import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ShieldCheck, ShieldAlert, ArrowRight, Scale } from 'lucide-react';
import type { SuggestedDecisionData } from '../types/bunon';

interface SuggestedDecisionPanelProps {
  decision: SuggestedDecisionData;
  onPrimaryAction?: () => void;
  actionCompleted?: boolean;
  actionCompletedLabel?: string;
  buttonLabel?: string;
  defaultOpen?: boolean;
}

export const SuggestedDecisionPanel: React.FC<SuggestedDecisionPanelProps> = ({
  decision,
  onPrimaryAction,
  actionCompleted = false,
  actionCompletedLabel = 'Applied',
  buttonLabel = 'Suggested Decision',
  defaultOpen = false,
}) => {
  const [expanded, setExpanded] = useState(defaultOpen);
  const isDeclineRisk = decision.verdict === 'DECLINE';

  const verdictStyle = isDeclineRisk
    ? 'bg-[#FEF2F2] text-[#991B1B] border border-[#DC2626]/40'
    : decision.verdict === 'ACCEPT OFFER'
      ? 'bg-[#F5EFE4] text-[#242D1C]'
      : 'bg-[#F5EFE4] text-[#8A4B32]';

  return (
    <div
      className={`rounded-2xl border overflow-hidden shadow-sm ${
        isDeclineRisk
          ? 'border-[#FCA5A5]/60 bg-[#B91C1C] text-[#FEF2F2]'
          : 'border-[#F5EFE4]/20 bg-[#B76E50] text-[#F5EFE4]'
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className={`w-full flex items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors duration-150 cursor-pointer ${
          isDeclineRisk ? 'hover:bg-[#991B1B]' : 'hover:bg-[#9A573C]'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span
            className={`flex h-8 w-8 items-center justify-center rounded-lg shrink-0 ${
              isDeclineRisk ? 'bg-[#FEF2F2]/18' : 'bg-[#242D1C]/25'
            }`}
          >
            {isDeclineRisk ? (
              <ShieldAlert className="w-4 h-4 text-[#FEF2F2]" aria-hidden="true" />
            ) : (
              <Scale className="w-4 h-4 text-[#F5EFE4]" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0">
            <span className="block text-sm font-bold leading-tight">
              {buttonLabel}
            </span>
            <span className="block text-xs opacity-90 truncate">
              {expanded
                ? 'Hide deterministic recommendation'
                : `${isDeclineRisk ? 'Risk Alarm · ' : 'View AI recommendation · '}${decision.verdict}`}
            </span>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0">
          <span>{expanded ? 'Collapse' : 'Inspect'}</span>
          {expanded ? (
            <ChevronUp className="w-4 h-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4" aria-hidden="true" />
          )}
        </span>
      </button>

      {expanded && (
        <div
          className={`px-5 pb-5 pt-4 border-t border-[#F5EFE4]/20 space-y-4 ${
            isDeclineRisk ? 'bg-[#7F1D1D]/75' : 'bg-[#9A573C]/55'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-bold tracking-wide ${verdictStyle}`}
            >
              {isDeclineRisk && <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />}
              {decision.verdict}
            </span>
            <p className="font-editorial text-base font-semibold text-[#F5EFE4]">
              {decision.headline}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#F5EFE4]/85">Core Reasoning</p>
            <ul className="space-y-2">
              {decision.reasoning.map((point, index) => (
                <li
                  key={index}
                  className="text-sm text-[#F5EFE4]/95 leading-relaxed pl-3.5 relative before:content-[''] before:absolute before:left-0 before:top-2 before:w-1.5 before:h-1.5 before:rounded-full before:bg-[#F5EFE4]"
                >
                  {point}
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl bg-[#242D1C]/45 border border-[#F5EFE4]/15 px-4 py-3 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#F5EFE4] mt-0.5 shrink-0" aria-hidden="true" />
            <p className="text-xs text-[#F5EFE4]/90 leading-relaxed">
              {decision.guardrailNote}
            </p>
          </div>

          {onPrimaryAction && (
            <div className="pt-1 flex justify-end">
              <button
                type="button"
                onClick={onPrimaryAction}
                disabled={actionCompleted}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer ${
                  actionCompleted
                    ? 'bg-[#3F4D32] text-[#F5EFE4]/80 cursor-default'
                    : 'bg-[#F5EFE4] text-[#242D1C] hover:bg-[#E8DEC9] shadow-sm'
                }`}
              >
                <span>{actionCompleted ? actionCompletedLabel : decision.actionLabel}</span>
                {!actionCompleted && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
