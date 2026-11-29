import React, { useState } from 'react';
import { Star, CheckCircle2, ShieldCheck, AlertCircle } from 'lucide-react';
import type { VerifiedRatingSubmission } from '../types/bunon';
import { validateRatingSubmission } from '../logic/marketplace';

interface RatingCardProps {
  title: string;
  subtitle: string;
  targetName: string;
  criteriaLabels: [string, string, string];
  placeholder: string;
  existingRating?: VerifiedRatingSubmission;
  onSubmitRating: (payload: {
    overallStars: number;
    criteriaA: number;
    criteriaB: number;
    criteriaC: number;
    comment: string;
  }) => void;
  compact?: boolean;
}

const StarRow: React.FC<{
  label: string;
  value: number;
  onChange: (val: number) => void;
  idPrefix: string;
}> = ({ label, value, onChange, idPrefix }) => (
  <div className="flex items-center justify-between gap-2">
    <span className="text-xs font-medium text-[#242D1C]/85">{label}</span>
    <div className="flex items-center gap-0.5" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= value;
        return (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={star === value}
            aria-label={`${label}: ${star} out of 5 stars`}
            data-testid={`${idPrefix}-star-${star}`}
            onClick={() => onChange(star)}
            className="p-1 rounded-md hover:bg-[#E8DEC9] transition-colors cursor-pointer"
          >
            <Star
              className={`w-4 h-4 ${
                filled
                  ? 'fill-[#B76E50] text-[#B76E50]'
                  : 'fill-transparent text-[#242D1C]/30'
              }`}
              aria-hidden="true"
            />
          </button>
        );
      })}
    </div>
  </div>
);

export const RatingCard: React.FC<RatingCardProps> = ({
  title,
  subtitle,
  targetName,
  criteriaLabels,
  placeholder,
  existingRating,
  onSubmitRating,
  compact = false,
}) => {
  const [criteriaA, setCriteriaA] = useState(5);
  const [criteriaB, setCriteriaB] = useState(5);
  const [criteriaC, setCriteriaC] = useState(5);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);

  const computedOverall = Math.round(((criteriaA + criteriaB + criteriaC) / 3) * 10) / 10;
  const roundedOverall = Math.round((criteriaA + criteriaB + criteriaC) / 3);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const check = validateRatingSubmission({
      overallStars: roundedOverall,
      comment,
    });
    if (!check.valid) {
      setError(check.error || 'Please provide a valid rating.');
      return;
    }
    setError(null);
    onSubmitRating({
      overallStars: computedOverall,
      criteriaA,
      criteriaB,
      criteriaC,
      comment: comment.trim() || `Verified Order #BN-2026-150K review for ${targetName}.`,
    });
  };

  if (existingRating) {
    return (
      <div
        className={`rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] ${
          compact ? 'p-4' : 'p-5'
        } space-y-3`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold text-[#8A4B32] inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              Verified Post-Order Rating Logged
            </p>
            <h4 className="mt-0.5 font-editorial text-base font-semibold text-[#242D1C]">
              {title}
            </h4>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-[#B76E50] text-white px-2.5 py-1 font-mono text-xs font-bold tabular-nums shrink-0">
            <Star className="w-3.5 h-3.5 fill-white text-white" aria-hidden="true" />
            <span>{existingRating.overallStars.toFixed(1)} / 5</span>
          </div>
        </div>

        <p className="font-bangla text-xs sm:text-sm text-[#242D1C]/90 leading-relaxed bg-[#EFE6D5] border border-[#CBBBA0] rounded-xl px-3.5 py-2.5">
          “{existingRating.comment}”
        </p>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#242D1C]/70">
          <span>
            {criteriaLabels[0]}: <strong className="text-[#242D1C]">{existingRating.criteriaA}/5</strong> ·{' '}
            {criteriaLabels[1]}: <strong className="text-[#242D1C]">{existingRating.criteriaB}/5</strong> ·{' '}
            {criteriaLabels[2]}: <strong className="text-[#242D1C]">{existingRating.criteriaC}/5</strong>
          </span>
          <span>{existingRating.submittedAt}</span>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={`rounded-2xl bg-[#E5D9C3] text-[#242D1C] border border-[#CBBBA0] ${
        compact ? 'p-4' : 'p-5'
      } space-y-3.5`}
      noValidate
    >
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[#CBBBA0]">
        <div>
          <h4 className="font-editorial text-base font-semibold text-[#242D1C]">
            {title}
          </h4>
          <p className="text-xs text-[#242D1C]/70 mt-0.5">{subtitle}</p>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-[#B76E50] text-[#F5EFE4] px-2.5 py-1 font-mono text-xs font-bold tabular-nums shrink-0">
          <Star className="w-3.5 h-3.5 fill-[#F5EFE4]" aria-hidden="true" />
          <span>{computedOverall.toFixed(1)}</span>
        </div>
      </div>

      <div className="space-y-1.5">
        <StarRow
          label={criteriaLabels[0]}
          value={criteriaA}
          onChange={setCriteriaA}
          idPrefix={`${targetName.slice(0, 6)}-a`}
        />
        <StarRow
          label={criteriaLabels[1]}
          value={criteriaB}
          onChange={setCriteriaB}
          idPrefix={`${targetName.slice(0, 6)}-b`}
        />
        <StarRow
          label={criteriaLabels[2]}
          value={criteriaC}
          onChange={setCriteriaC}
          idPrefix={`${targetName.slice(0, 6)}-c`}
        />
      </div>

      <div>
        <label
          htmlFor={`rating-note-${targetName}`}
          className="block text-[11px] font-semibold text-[#242D1C]/80 mb-1"
        >
          Verified Order Note (Bangla / Banglish / English)
        </label>
        <textarea
          id={`rating-note-${targetName}`}
          rows={2}
          value={comment}
          onChange={(e) => {
            setComment(e.target.value);
            setError(null);
          }}
          placeholder={placeholder}
          className="w-full rounded-xl bg-[#EFE6D5] border border-[#CBBBA0] px-3 py-2 text-xs font-bangla text-[#242D1C] placeholder:text-[#242D1C]/45 focus:border-[#B76E50] focus:outline-none"
        />
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/40 px-3 py-2 text-xs text-[#991B1B] flex items-center gap-1.5"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
        <span className="text-[11px] text-[#242D1C]/70 inline-flex items-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5 text-[#8A4B32] shrink-0" aria-hidden="true" />
          Syncs live to Track Record &amp; Marketplace
        </span>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#B76E50] hover:bg-[#9A573C] text-[#F5EFE4] px-4 py-2.5 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
        >
          <Star className="w-3.5 h-3.5 fill-[#F5EFE4]" aria-hidden="true" />
          <span>Submit Verified Rating</span>
        </button>
      </div>
    </form>
  );
};
