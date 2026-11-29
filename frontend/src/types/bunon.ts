export type UserRole = 'exporter' | 'factory' | 'marketplace';

export type OrderStage = 1 | 2 | 3 | 4 | 5 | 6;

export type DecisionVerdict =
  | 'ACCEPT OFFER'
  | 'COUNTER-OFFER'
  | 'DECLINE'
  | 'APPROVE RESCUE';

export interface TldrBullet {
  label: string;
  highlight: string;
  detail?: string;
}

export interface SuggestedDecisionData {
  verdict: DecisionVerdict;
  headline: string;
  reasoning: string[];
  guardrailNote: string;
  actionLabel: string;
  suggestedPriceBdt?: number;
  suggestedDeliveryDate?: string;
  suggestedNote?: string;
}

export interface ParsedOrderField {
  id: string;
  label: string;
  value: string;
  sublabel?: string;
  verbatimQuote: string;
}

export interface NegotiationMessage {
  id: string;
  sender: 'factory' | 'exporter';
  senderName: string;
  timestamp: string;
  body: string;
  priceBdt?: number;
  quantity?: number;
  deliveryDate?: string;
  tldr?: TldrBullet[];
}

export type CandidateStatus = 'pending' | 'countered' | 'accepted' | 'declined';

export interface FactoryCandidate {
  id: string;
  name: string;
  demoTag: string;
  location: string;
  distanceKm: number;
  complianceStatus: string;
  sewingLinesFree: number;
  capacityPcs: number;
  offeredPriceBdt: number;
  offeredDeliveryDate: string; // YYYY-MM-DD
  offeredDeliveryDisplay: string;
  onTimeRatePct: number;
  qcPassRatePct: number;
  completedOrders: number;
  recentNote: string;
  riskAlarm?: string;
  status: CandidateStatus;
  initialMessage: NegotiationMessage;
  messages: NegotiationMessage[];
  suggestedDecision: SuggestedDecisionData;
  hardcodedCounterReply: {
    priceBdt: number;
    deliveryDate: string;
    body: string;
    tldr: TldrBullet[];
  };
}

export interface DailyFloorUpdate {
  id: string;
  dayLabel: string;
  dateLabel: string;
  supervisorName: string;
  factoryName: string;
  message: string;
  translationNote: string;
  severity: 'normal' | 'warning' | 'rescue';
  piecesCompletedCumulative: number;
}

export interface DefectBreakdown {
  stitching: number;
  measurement: number;
  fabricSpot: number;
}

export interface QcSubmission {
  totalDelivered: number;
  acceptedPieces: number;
  rejectedPieces: number;
  defects: DefectBreakdown;
  recorded: boolean;
  recordedAt?: string;
}

export interface FabricColorwaySplit {
  colorName: string;
  targetPcs: number;
  dispatchedKg: number;
  rolls: number;
}

export interface HandoverChecklistItem {
  id: string;
  label: string;
  detail: string;
  included: boolean;
}

export interface FabricHandoverData {
  fabricSpec: string;
  gsm: number;
  consumptionKgPer1000Pcs: number;
  wastagePct: number;
  dispatchedKg: number;
  totalRolls: number;
  colorwaySplits: FabricColorwaySplit[];
  samples: HandoverChecklistItem[];
  machines: HandoverChecklistItem[];
  missingInfo: {
    sizeRatio: string;
    measurementSpecRef: string;
    trimAndLabels: string;
    packingInstruction: string;
    extraNotes: string;
  };
  dispatchDate: string;
  challanRef: string;
  dispatched: boolean;
  dispatchedAt?: string;
}

export interface VerifiedRatingSubmission {
  overallStars: number;
  criteriaA: number;
  criteriaB: number;
  criteriaC: number;
  comment: string;
  submittedAt: string;
  submittedBy: string;
}

export interface SubcontractorTrackRecord {
  factoryName: string;
  demoLabel: string;
  verifiedOrdersCompleted: number;
  onTimeDeliveryPct: number;
  qcPassRatePct: number;
  avgRating: number;
  ratingCount: number;
  activeSince: string;
  tradeLicenceId: string;
  verifiedPhone: string;
  sharePublicly: boolean;
  latestExporterRating?: VerifiedRatingSubmission;
}

export interface ExporterTrackRecord {
  companyName: string;
  location: string;
  verifiedOnTimePaymentPct: number;
  avgPaymentDays: number;
  disputeRatePct: number;
  verifiedOrdersPaid: number;
  totalVerifiedPayoutBdt: number;
  avgRating: number;
  ratingCount: number;
  paymentSent: boolean;
  paymentLoggedAt?: string;
  latestFactoryRating?: VerifiedRatingSubmission;
}

export interface UnsoldLot {
  id: string;
  lotCode: string;
  title: string;
  sellerName: string;
  sellerDemoTag: string;
  location: string;
  garmentCategory: 'T-Shirts' | 'Hoodies & Fleece' | 'Polos' | 'Kids Knit';
  quantityPcs: number;
  unitPriceBdt: number;
  originalFobBdt: number;
  gsmSpec: string;
  reasonUnsold: string;
  qcGrade: string;
  riskAlarm?: string;
  status: 'available' | 'reserved';
}

export type MarketplacePreset =
  | 'highest_rated'
  | 'promising'
  | 'cheapest'
  | 'most_paid';

export interface MarketplacePartner {
  id: string;
  name: string;
  demoTag: string;
  role: 'subcontractor' | 'exporter';
  location: string;
  verifiedRating: number;
  ratingCount: number;
  onTimePct: number;
  qcPassPct?: number;
  cmRateBdt?: number; // for subcontractors
  avgPaymentDays?: number; // for exporters
  totalPaidLakhsBdt?: number; // for exporters (total verified payouts in Lakhs ৳)
  completedOrders: number;
  isPromising: boolean;
  highlightNote: string;
  riskAlarm?: string;
  contacted?: boolean;
}

export interface ActiveOrderProject {
  id: string;
  shortName: string;
  orderCode: string;
  buyerCompany: string;
  buyerContact: string;
  exporterCompany: string;
  exporterLocation: string;
  productTitle: string;
  totalQuantity: number;
  ownLineCapacity: number;
  subcontractNeed: number;
  targetCmPriceBdt: number;
  buyerDeadlineIso: string;
  buyerDeadlineDisplay: string;
  aqlMaxDefectPct: number;
  shortTolerancePct: number;
  graceBufferDays: number;
  buyerPoRef: string;
  buyerEmailSubtitle: string;
  buyerEmailFull: string;
  buyerEmailTldr: TldrBullet[];
  parsedFields: ParsedOrderField[];
  riskBriefingFull: string;
  riskBriefingTldr: TldrBullet[];
  rescueDecision: SuggestedDecisionData;
  rescueBannerTitle: string;
  rescueBannerMitigatedTitle: string;
  rescueBannerSubtitle: string;
  rescueWindowLabel: string;
  atRiskVolumeLabel: string;
  initialRescueDraft: string;
  faultAttributionFull: string;
  faultAttributionTldr: TldrBullet[];
  currentStage: OrderStage;
  intakeConfirmed: boolean;
  candidates: FactoryCandidate[];
  selectedCandidateId: string;
  lockedFactoryId: string | null;
  fabricHandover: FabricHandoverData;
  dailyUpdates: DailyFloorUpdate[];
  rescueDraft: string;
  rescueSent: boolean;
  qc: QcSubmission;
}

export interface FactoryOutgoingRequest {
  id: string;
  exporterId: string;
  exporterName: string;
  exporterLocation: string;
  availableLines: number;
  capacityPcs: number;
  proposedCmBdt: number;
  readyDate: string;
  garmentSpecialty: string;
  message: string;
  sentAt: string;
  status: 'sent' | 'under_review';
}

export interface FactoryOrderProject {
  id: string;
  shortName: string;
  orderCode: string;
  productTitle: string;
  exporterName: string;
  exporterLocation: string;
  exporterRating: number;
  exporterOnTimePayPct: number;
  exporterAvgPayDays: number;
  exporterVerifiedOrdersPaid: number;
  exporterRiskAlarm?: string;
  quantityPcs: number;
  gsmSpec: string;
  sewingLinesAllocated: number;
  offeredPriceBdt: number;
  offeredDeliveryDate: string;
  status: CandidateStatus;
  isLocked: boolean;
  progressLabel: string;
  requestFullText: string;
  requestTldr: TldrBullet[];
  suggestedDecision: SuggestedDecisionData;
  messages: NegotiationMessage[];
  dailyUpdates: DailyFloorUpdate[];
  syncedToExporterOrderId?: string;
}

export type FaqCategory = 'onboarding' | 'compliance' | 'trust';

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
  tag: string;
  category: FaqCategory;
}

export type BunonThemeId = 'classic-olive' | 'deep-forest' | 'warm-terracotta';

export interface WorkspaceSettings {
  autoExpandTldr: boolean;
  defaultWastagePct: number;
  strictAqlAlerts: boolean;
  banglishNotifications: boolean;
}

export interface HistoricalOrderRecord {
  id: string;
  orderCode: string;
  shortName: string;
  productTitle: string;
  buyerCompany: string;
  partnerName: string;
  partnerRole: 'subcontractor' | 'exporter';
  partnerLocation: string;
  completedDate: string;
  quantityPcs: number;
  acceptedPcs: number;
  agreedCmBdt: number;
  totalPayoutBdt: number;
  fabricDispatchedKg: number;
  fabricWastageActualPct: number;
  qcPassPct: number;
  deliveryOutcome: 'On-Time' | 'Early (+2d)' | 'Protected (Power Exempt)';
  payoutDays: number;
  mutualRatingGiven: number;
  mutualRatingReceived: number;
  challanRef: string;
  highlights: string[];
  timelineSummary: { step: string; date: string; note: string }[];
}

export interface SynergyConnection {
  id: string;
  partnerName: string;
  partnerRole: 'subcontractor' | 'exporter';
  location: string;
  repeatOrders: number;
  onTimeOrPaymentPct: number;
  qcOrDisputeScorePct: number;
  avgResponseMinutes: number;
  synergyScore: number;
  totalVolumePcs: number;
  avgCmOrPayoutNote: string;
  connectionTag: string;
  sharedStrengths: string[];
  lastWorkedTogether: string;
}

export interface ToastNotice {
  id: string;
  title: string;
  detail?: string;
}
