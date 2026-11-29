import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeUpdatedAverageRating,
  filterAndSortPartners,
  filterAndSortUnsoldLots,
  validateRatingSubmission,
} from './marketplace';
import type { MarketplacePartner, UnsoldLot } from '../types/bunon';

const SAMPLE_PARTNERS: MarketplacePartner[] = [
  {
    id: 'p1',
    name: 'Meghna Stitch Works',
    demoTag: 'Demo Factory A',
    role: 'subcontractor',
    location: 'Tongi',
    verifiedRating: 4.9,
    ratingCount: 24,
    onTimePct: 96,
    qcPassPct: 98.4,
    cmRateBdt: 41.5,
    completedOrders: 24,
    isPromising: false,
    highlightNote: 'Top rated Tongi unit',
  },
  {
    id: 'p2',
    name: 'Savar Rising Knit',
    demoTag: 'Demo Factory D',
    role: 'subcontractor',
    location: 'Savar',
    verifiedRating: 4.8,
    ratingCount: 5,
    onTimePct: 100,
    qcPassPct: 98.9,
    cmRateBdt: 39,
    completedOrders: 5,
    isPromising: true,
    highlightNote: 'New trial factory with 5/5 clean deliveries',
  },
  {
    id: 'p3',
    name: 'Narayanganj Fast-Line',
    demoTag: 'Demo Factory C',
    role: 'subcontractor',
    location: 'Fatullah',
    verifiedRating: 3.4,
    ratingCount: 15,
    onTimePct: 74,
    qcPassPct: 93,
    cmRateBdt: 37,
    completedOrders: 15,
    isPromising: false,
    highlightNote: 'Lowest rate',
    riskAlarm: '2 recent late deliveries',
  },
  {
    id: 'e1',
    name: 'Gazipur Knit Exports',
    demoTag: 'Demo Exporter A',
    role: 'exporter',
    location: 'Gazipur',
    verifiedRating: 4.8,
    ratingCount: 38,
    onTimePct: 95,
    avgPaymentDays: 8,
    totalPaidLakhsBdt: 420,
    completedOrders: 38,
    isPromising: false,
    highlightNote: 'Reliable 8-day bank settlement',
  },
  {
    id: 'e2',
    name: 'Uttara Cotton House',
    demoTag: 'Demo Exporter B',
    role: 'exporter',
    location: 'Uttara',
    verifiedRating: 4.9,
    ratingCount: 54,
    onTimePct: 98,
    avgPaymentDays: 6,
    totalPaidLakhsBdt: 685,
    completedOrders: 54,
    isPromising: true,
    highlightNote: 'Highest verified payout volume',
  },
];

const SAMPLE_LOTS: UnsoldLot[] = [
  {
    id: 'l1',
    lotCode: 'LOT-1',
    title: 'Cotton Tees',
    sellerName: 'Demo Seller A',
    sellerDemoTag: 'Demo',
    location: 'Tongi',
    garmentCategory: 'T-Shirts',
    quantityPcs: 12000,
    unitPriceBdt: 165,
    originalFobBdt: 260,
    gsmSpec: '180 GSM',
    reasonUnsold: 'Cancelled buyer drop',
    qcGrade: 'AQL 2.5',
    status: 'available',
  },
  {
    id: 'l2',
    lotCode: 'LOT-2',
    title: 'Fleece Hoodies',
    sellerName: 'Demo Seller B',
    sellerDemoTag: 'Demo',
    location: 'Ashulia',
    garmentCategory: 'Hoodies & Fleece',
    quantityPcs: 8500,
    unitPriceBdt: 340,
    originalFobBdt: 520,
    gsmSpec: '320 GSM',
    reasonUnsold: 'Port delay overrun',
    qcGrade: 'Shade variance',
    riskAlarm: 'Minor shade-band variance',
    status: 'available',
  },
];

test('computeUpdatedAverageRating calculates verified weighted rating accurately', () => {
  const res = computeUpdatedAverageRating(4.8, 24, 5);
  assert.equal(res.ratingCount, 25);
  assert.equal(res.avgRating, 4.81);
});

test('validateRatingSubmission enforces 1-5 stars and length limits', () => {
  assert.equal(validateRatingSubmission({ overallStars: 0, comment: 'ok' }).valid, false);
  assert.equal(validateRatingSubmission({ overallStars: 5, comment: 'Great payer!' }).valid, true);
});

test('filterAndSortPartners handles highest_rated, promising, cheapest, most_paid, and risk filters', () => {
  const cheapest = filterAndSortPartners(SAMPLE_PARTNERS, {
    roleFilter: 'all',
    preset: 'cheapest',
    riskFilter: 'all',
    query: '',
  });
  assert.equal(cheapest[0].id, 'p3');
  assert.equal(cheapest.every((p) => p.role === 'subcontractor'), true);

  const mostPaid = filterAndSortPartners(SAMPLE_PARTNERS, {
    roleFilter: 'all',
    preset: 'most_paid',
    riskFilter: 'all',
    query: '',
  });
  assert.equal(mostPaid[0].id, 'e2');
  assert.equal(mostPaid.every((p) => p.role === 'exporter'), true);

  const promising = filterAndSortPartners(SAMPLE_PARTNERS, {
    roleFilter: 'all',
    preset: 'promising',
    riskFilter: 'all',
    query: '',
  });
  assert.equal(promising.every((p) => p.isPromising), true);

  const riskyOnly = filterAndSortPartners(SAMPLE_PARTNERS, {
    roleFilter: 'all',
    preset: 'highest_rated',
    riskFilter: 'risky_only',
    query: '',
  });
  assert.equal(riskyOnly.length, 1);
  assert.equal(riskyOnly[0].id, 'p3');
});

test('filterAndSortUnsoldLots filters by category, risk alarm, and sorts by cheapest', () => {
  const safeLots = filterAndSortUnsoldLots(SAMPLE_LOTS, {
    category: 'all',
    riskFilter: 'safe_only',
    sortBy: 'cheapest',
    query: '',
  });
  assert.equal(safeLots.length, 1);
  assert.equal(safeLots[0].id, 'l1');

  const riskyLots = filterAndSortUnsoldLots(SAMPLE_LOTS, {
    category: 'all',
    riskFilter: 'risky_only',
    sortBy: 'cheapest',
    query: '',
  });
  assert.equal(riskyLots.length, 1);
  assert.equal(riskyLots[0].id, 'l2');
});
