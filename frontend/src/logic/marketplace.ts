import type {
  MarketplacePartner,
  MarketplacePreset,
  UnsoldLot,
} from '../types/bunon';

export interface PartnerFilterOptions {
  roleFilter: 'all' | 'subcontractor' | 'exporter';
  preset: MarketplacePreset;
  riskFilter: 'all' | 'safe_only' | 'risky_only';
  query: string;
}

export interface LotFilterOptions {
  category: 'all' | UnsoldLot['garmentCategory'];
  riskFilter: 'all' | 'safe_only' | 'risky_only';
  sortBy: 'cheapest' | 'largest' | 'discount';
  query: string;
}

export function computeUpdatedAverageRating(
  currentAvg: number,
  currentCount: number,
  newScore: number
): { avgRating: number; ratingCount: number } {
  const clamped = Math.min(5, Math.max(1, newScore));
  const nextCount = currentCount + 1;
  const nextAvg =
    Math.round(((currentAvg * currentCount + clamped) / nextCount) * 100) / 100;
  return {
    avgRating: nextAvg,
    ratingCount: nextCount,
  };
}

export function validateRatingSubmission(params: {
  overallStars: number;
  comment: string;
}): { valid: boolean; error?: string } {
  if (!Number.isFinite(params.overallStars) || params.overallStars < 1 || params.overallStars > 5) {
    return { valid: false, error: 'Please select a star rating between 1 and 5.' };
  }
  if (params.comment.trim().length > 280) {
    return { valid: false, error: 'Keep feedback concise (under 280 characters).' };
  }
  return { valid: true };
}

export function filterAndSortPartners(
  partners: MarketplacePartner[],
  options: PartnerFilterOptions
): MarketplacePartner[] {
  const q = options.query.trim().toLowerCase();

  let list = partners.filter((p) => {
    if (options.roleFilter !== 'all' && p.role !== options.roleFilter) {
      return false;
    }
    if (options.riskFilter === 'safe_only' && p.riskAlarm) {
      return false;
    }
    if (options.riskFilter === 'risky_only' && !p.riskAlarm) {
      return false;
    }
    if (options.preset === 'promising' && !p.isPromising) {
      return false;
    }
    if (options.preset === 'cheapest' && p.role !== 'subcontractor') {
      return false;
    }
    if (options.preset === 'most_paid' && p.role !== 'exporter') {
      return false;
    }
    if (q) {
      const hay = `${p.name} ${p.location} ${p.highlightNote} ${p.demoTag}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  list = [...list].sort((a, b) => {
    if (options.preset === 'cheapest') {
      return (a.cmRateBdt ?? 999) - (b.cmRateBdt ?? 999);
    }
    if (options.preset === 'most_paid') {
      return (b.totalPaidLakhsBdt ?? 0) - (a.totalPaidLakhsBdt ?? 0);
    }
    if (options.preset === 'promising') {
      return b.verifiedRating - a.verifiedRating || b.onTimePct - a.onTimePct;
    }
    // highest_rated default
    return b.verifiedRating - a.verifiedRating || b.onTimePct - a.onTimePct;
  });

  return list;
}

export function filterAndSortUnsoldLots(
  lots: UnsoldLot[],
  options: LotFilterOptions
): UnsoldLot[] {
  const q = options.query.trim().toLowerCase();

  const filtered = lots.filter((lot) => {
    if (options.category !== 'all' && lot.garmentCategory !== options.category) {
      return false;
    }
    if (options.riskFilter === 'safe_only' && lot.riskAlarm) {
      return false;
    }
    if (options.riskFilter === 'risky_only' && !lot.riskAlarm) {
      return false;
    }
    if (q) {
      const hay = `${lot.title} ${lot.sellerName} ${lot.location} ${lot.gsmSpec} ${lot.lotCode}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (options.sortBy === 'cheapest') {
      return a.unitPriceBdt - b.unitPriceBdt;
    }
    if (options.sortBy === 'largest') {
      return b.quantityPcs - a.quantityPcs;
    }
    const discountA = (a.originalFobBdt - a.unitPriceBdt) / a.originalFobBdt;
    const discountB = (b.originalFobBdt - b.unitPriceBdt) / b.originalFobBdt;
    return discountB - discountA;
  });
}
