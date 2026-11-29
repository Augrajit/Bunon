import { useState, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, X } from 'lucide-react';
import type {
  ActiveOrderProject,
  BunonThemeId,
  DailyFloorUpdate,
  ExporterTrackRecord,
  FabricHandoverData,
  FactoryOrderProject,
  FactoryOutgoingRequest,
  MarketplacePartner,
  OrderStage,
  QcSubmission,
  SubcontractorTrackRecord,
  SynergyConnection,
  ToastNotice,
  UnsoldLot,
  UserRole,
  WorkspaceSettings,
} from './types/bunon';
import {
  ASSETS,
  FACTORY_INCOMING_FULL,
  FACTORY_INCOMING_TLDR,
  FACTORY_SUGGESTED_DECISION,
  createInitialExporterRecord,
  createInitialExtraFactoryOrders,
  createInitialFactoryRequests,
  createInitialMarketplacePartners,
  createInitialOrderProjects,
  createInitialSubcontractorRecord,
  createInitialUnsoldLots,
} from './data/demoData';
import {
  computeUpdatedSubcontractorScore,
  evaluateQcTolerance,
  formatShortDate,
  formatUnitPrice,
} from './logic/orderMath';
import { computeUpdatedAverageRating } from './logic/marketplace';
import { LoginPage } from './components/LoginPage';
import { TopBar } from './components/TopBar';
import { Footer } from './components/Footer';
import { StageTimeline } from './components/exporter/StageTimeline';
import { Stage1Intake } from './components/exporter/Stage1Intake';
import { Stage2Negotiation } from './components/exporter/Stage2Negotiation';
import { Stage3FabricHandover } from './components/exporter/Stage3FabricHandover';
import { Stage3FollowUp } from './components/exporter/Stage3FollowUp';
import { Stage4QualityControl } from './components/exporter/Stage4QualityControl';
import { Stage5TrackRecord } from './components/exporter/Stage5TrackRecord';
import { FactoryMobileView } from './components/factory/FactoryMobileView';
import { MarketplaceView } from './components/marketplace/MarketplaceView';
import { AiChatbotWidget } from './components/AiChatbotWidget';
import { DeepMathAnalysis } from './components/DeepMathAnalysis';
import { SideMenuDrawer } from './components/SideMenuDrawer';

function getInitialAuthFromQuery(): { signedIn: boolean; role: UserRole } {
  if (typeof window === 'undefined') {
    return { signedIn: false, role: 'exporter' };
  }
  const params = new URLSearchParams(window.location.search);
  const autostart = params.get('autostart');
  if (autostart === 'factory') {
    return { signedIn: true, role: 'factory' };
  }
  if (autostart === 'marketplace') {
    return { signedIn: true, role: 'marketplace' };
  }
  if (autostart === '1' || autostart === 'exporter') {
    return { signedIn: true, role: 'exporter' };
  }
  return { signedIn: false, role: 'exporter' };
}

const STAGE_SLIDE_VARIANTS = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 64 }),
  center: { opacity: 1, x: 0 },
  exit: (dir: number) => ({ opacity: 0, x: dir * -64 }),
};

export default function App() {
  const initialAuth = getInitialAuthFromQuery();
  const [signedIn, setSignedIn] = useState<boolean>(initialAuth.signedIn);
  const [role, setRole] = useState<UserRole>(initialAuth.role);

  // Multi-Order State (3 live concurrent subcontract orders switchable left-to-right)
  const [orders, setOrders] = useState<ActiveOrderProject[]>(createInitialOrderProjects);
  const [activeOrderId, setActiveOrderId] = useState<string>('nordmark-tees');
  const [slideDirection, setSlideDirection] = useState<1 | -1>(1);
  const [replyPendingForId, setReplyPendingForId] = useState<string | null>(null);
  const replyTimerRef = useRef<number | null>(null);

  // Stage 5 Two-Sided Track Record State (shared with Factory Dashboard & Marketplace)
  const [subcontractorRecord, setSubcontractorRecord] =
    useState<SubcontractorTrackRecord>(createInitialSubcontractorRecord);
  const [exporterRecord, setExporterRecord] = useState<ExporterTrackRecord>(
    createInitialExporterRecord
  );

  // Marketplace State (live synced with verified ratings & factory capacity requests)
  const [marketplacePartners, setMarketplacePartners] = useState<MarketplacePartner[]>(
    createInitialMarketplacePartners
  );
  const [unsoldLots, setUnsoldLots] = useState<UnsoldLot[]>(createInitialUnsoldLots);

  // Factory Outgoing Capacity Requests & Multi-Order State (3 concurrent factory orders)
  const [factoryRequests, setFactoryRequests] = useState<FactoryOutgoingRequest[]>(
    createInitialFactoryRequests
  );
  const [extraFactoryOrders, setExtraFactoryOrders] = useState<FactoryOrderProject[]>(
    createInitialExtraFactoryOrders
  );
  const [activeFactoryOrderId, setActiveFactoryOrderId] = useState<string>('nordmark-tees');

  // Auto-Hiding Top Bar Scroll State & Slide-Out Workspace Menu State
  const [topBarVisible, setTopBarVisible] = useState<boolean>(true);
  const lastScrollYRef = useRef<number>(0);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [theme, setTheme] = useState<BunonThemeId>('classic-olive');
  const [showExporterMath, setShowExporterMath] = useState<boolean>(false);
  const [factoryMathJumpSignal, setFactoryMathJumpSignal] = useState<number>(0);
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings>({
    autoExpandTldr: false,
    defaultWastagePct: 6,
    strictAqlAlerts: true,
    banglishNotifications: true,
  });

  // Subtle Toast Notifications
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (title: string, detail?: string) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: String(Date.now()), title, detail });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3600);
  };

  // Helper updaters for multi-order state
  const updateOrder = (
    orderId: string,
    updater: (order: ActiveOrderProject) => ActiveOrderProject
  ) => {
    setOrders((prev) => prev.map((o) => (o.id === orderId ? updater(o) : o)));
  };

  const updateActiveOrder = (
    updater: (order: ActiveOrderProject) => ActiveOrderProject
  ) => {
    updateOrder(activeOrderId, updater);
  };

  // Smooth scroll listener: hides top bar when scrolling down past 60px, reappears on scroll up or top
  useEffect(() => {
    if (!signedIn) return;
    lastScrollYRef.current = window.scrollY;

    const handleScroll = () => {
      const currentY = window.scrollY;
      if (currentY <= 60) {
        setTopBarVisible(true);
      } else if (currentY > lastScrollYRef.current + 4) {
        setTopBarVisible(false);
      } else if (currentY < lastScrollYRef.current - 4) {
        setTopBarVisible(true);
      }
      lastScrollYRef.current = currentY;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [signedIn]);

  useEffect(() => {
    return () => {
      if (replyTimerRef.current) window.clearTimeout(replyTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const activeOrder = orders.find((o) => o.id === activeOrderId) || orders[0];
  const flagshipOrder = orders.find((o) => o.id === 'nordmark-tees') || orders[0];

  const lockedCandidate =
    activeOrder.candidates.find((c) => c.id === activeOrder.lockedFactoryId) || null;
  const fallbackCandidate = activeOrder.candidates[0];
  const activePartnerName = lockedCandidate
    ? `${lockedCandidate.name} (${lockedCandidate.demoTag})`
    : `${fallbackCandidate.name} (${fallbackCandidate.demoTag})`;
  const agreedPriceBdt = lockedCandidate
    ? lockedCandidate.offeredPriceBdt
    : fallbackCandidate.offeredPriceBdt;

  // Factory Dashboard Order 1 syncs directly to flagship Order #BN-2026-150K (Meghna Stitch Works)
  const meghnaCandidate =
    flagshipOrder.candidates.find((c) => c.id === 'meghna') || flagshipOrder.candidates[0];

  const syncedNordmarkFactoryOrder: FactoryOrderProject = {
    id: 'nordmark-tees',
    shortName: flagshipOrder.shortName,
    orderCode: flagshipOrder.orderCode,
    productTitle: flagshipOrder.productTitle,
    exporterName: exporterRecord.companyName,
    exporterLocation: exporterRecord.location,
    exporterRating: exporterRecord.avgRating,
    exporterOnTimePayPct: exporterRecord.verifiedOnTimePaymentPct,
    exporterAvgPayDays: exporterRecord.avgPaymentDays,
    exporterVerifiedOrdersPaid: exporterRecord.verifiedOrdersPaid,
    quantityPcs: flagshipOrder.subcontractNeed,
    gsmSpec: '180 GSM Cotton',
    sewingLinesAllocated: meghnaCandidate.sewingLinesFree,
    offeredPriceBdt: meghnaCandidate.offeredPriceBdt,
    offeredDeliveryDate: meghnaCandidate.offeredDeliveryDate,
    status: meghnaCandidate.status,
    isLocked: flagshipOrder.lockedFactoryId === meghnaCandidate.id,
    progressLabel:
      flagshipOrder.lockedFactoryId === meghnaCandidate.id
        ? 'Deal Locked · Synced Live'
        : meghnaCandidate.status === 'declined'
          ? 'Declined'
          : 'Active Quote · Synced Live',
    requestFullText: FACTORY_INCOMING_FULL,
    requestTldr: FACTORY_INCOMING_TLDR,
    suggestedDecision: FACTORY_SUGGESTED_DECISION,
    messages: meghnaCandidate.messages,
    dailyUpdates: flagshipOrder.dailyUpdates,
    syncedToExporterOrderId: 'nordmark-tees',
  };

  const factoryOrders: FactoryOrderProject[] = [
    syncedNordmarkFactoryOrder,
    ...extraFactoryOrders,
  ];

  const verifiedExporters = marketplacePartners.filter((p) => p.role === 'exporter');

  const scrollToTopClean = () => {
    setTopBarVisible(true);
    lastScrollYRef.current = 0;
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleLogin = (selectedRole: UserRole) => {
    setRole(selectedRole);
    setSignedIn(true);
    setTopBarVisible(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
    showToast(
      selectedRole === 'exporter'
        ? 'Entered Exporter Dashboard'
        : 'Entered Factory Dashboard',
      selectedRole === 'exporter'
        ? '3 active orders ready · Switch orders left-to-right at the top.'
        : 'Meghna Stitch Works (Demo) · Request exporters, send updates, and browse Marketplace.'
    );
  };

  const handleLogout = () => {
    setSignedIn(false);
    setTopBarVisible(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleResetDemo = () => {
    if (replyTimerRef.current) window.clearTimeout(replyTimerRef.current);
    setOrders(createInitialOrderProjects());
    setActiveOrderId('nordmark-tees');
    setReplyPendingForId(null);
    setSubcontractorRecord(createInitialSubcontractorRecord());
    setExporterRecord(createInitialExporterRecord());
    setMarketplacePartners(createInitialMarketplacePartners());
    setUnsoldLots(createInitialUnsoldLots());
    setFactoryRequests(createInitialFactoryRequests());
    setExtraFactoryOrders(createInitialExtraFactoryOrders());
    setActiveFactoryOrderId('nordmark-tees');
    setTopBarVisible(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(
      'Demo Reset Complete',
      'All orders, factory requests, ratings, and marketplace listings restored.'
    );
  };

  const handleSelectOrder = (nextOrderId: string) => {
    const targetIdx = orders.findIndex((o) => o.id === nextOrderId);
    const currentIdx = orders.findIndex((o) => o.id === activeOrderId);
    const target = orders[targetIdx];
    if (!target) return;
    setSlideDirection(targetIdx >= currentIdx ? 1 : -1);
    setActiveOrderId(nextOrderId);
    scrollToTopClean();
    showToast(
      `Switched to ${target.shortName}`,
      `${target.orderCode} · ${target.subcontractNeed.toLocaleString('en-US')} pcs · Stage ${target.currentStage}`
    );
  };

  const handleSetCurrentStage = (stage: OrderStage) => {
    setShowExporterMath(false);
    setSlideDirection(stage >= activeOrder.currentStage ? 1 : -1);
    updateActiveOrder((order) => ({ ...order, currentStage: stage }));
    scrollToTopClean();
  };

  const handleConnectSynergyPartner = (partner: SynergyConnection) => {
    setMenuOpen(false);
    showToast(
      `Repeat Connection Sent to ${partner.partnerName}`,
      `High-synergy priority thread (${partner.synergyScore}% match · ${partner.repeatOrders} past orders) opened.`
    );
  };

  const handleConfirmIntake = () => {
    setSlideDirection(1);
    updateActiveOrder((order) => ({
      ...order,
      intakeConfirmed: true,
      currentStage: 2,
    }));
    scrollToTopClean();
    showToast(
      `Order Terms Confirmed (${activeOrder.shortName})`,
      `${activeOrder.subcontractNeed.toLocaleString('en-US')} pcs subcontract gap opened for direct 1-on-1 factory negotiation.`
    );
  };

  const handleExporterCounterOffer = (
    candidateId: string,
    payload: { unitPriceBdt: number; quantity: number; deliveryDate: string; message: string }
  ) => {
    const targetOrderId = activeOrder.id;
    const exporterMsg = {
      id: `exp-${Date.now()}`,
      sender: 'exporter' as const,
      senderName: 'Rafiqul Islam · Gazipur Knit Exports',
      timestamp: 'Just now',
      priceBdt: payload.unitPriceBdt,
      quantity: payload.quantity,
      deliveryDate: payload.deliveryDate,
      body: payload.message,
    };

    updateOrder(targetOrderId, (order) => ({
      ...order,
      candidates: order.candidates.map((c) =>
        c.id === candidateId
          ? {
              ...c,
              status: 'countered',
              messages: [...c.messages, exporterMsg],
            }
          : c
      ),
    }));

    setReplyPendingForId(candidateId);
    showToast('Counter-Offer Sent', `Direct Banglish counter sent at ৳${payload.unitPriceBdt}/pc.`);

    if (replyTimerRef.current) window.clearTimeout(replyTimerRef.current);
    replyTimerRef.current = window.setTimeout(() => {
      updateOrder(targetOrderId, (order) => ({
        ...order,
        candidates: order.candidates.map((c) => {
          if (c.id !== candidateId) return c;
          const reply = c.hardcodedCounterReply;
          return {
            ...c,
            offeredPriceBdt: reply.priceBdt,
            offeredDeliveryDate: reply.deliveryDate,
            offeredDeliveryDisplay: formatShortDate(reply.deliveryDate),
            messages: [
              ...c.messages,
              {
                id: `fac-reply-${Date.now()}`,
                sender: 'factory' as const,
                senderName: c.initialMessage.senderName,
                timestamp: 'Replied · Just now',
                priceBdt: reply.priceBdt,
                quantity: c.capacityPcs,
                deliveryDate: reply.deliveryDate,
                body: reply.body,
                tldr: reply.tldr,
              },
            ],
          };
        }),
      }));
      setReplyPendingForId(null);
      showToast('Factory Replied', 'Updated counter terms received in live thread.');
    }, 600);
  };

  const handleAcceptAndLock = (candidateId: string) => {
    const chosen = activeOrder.candidates.find((c) => c.id === candidateId);
    if (!chosen) return;

    updateActiveOrder((order) => ({
      ...order,
      lockedFactoryId: candidateId,
      intakeConfirmed: true,
      currentStage: 3,
      candidates: order.candidates.map((c) =>
        c.id === candidateId
          ? { ...c, status: 'accepted' }
          : c.status === 'accepted'
            ? { ...c, status: 'pending' }
            : c
      ),
    }));

    if (activeOrder.id === 'nordmark-tees') {
      setSubcontractorRecord((prev) => ({
        ...prev,
        factoryName: chosen.name,
        demoLabel: chosen.demoTag,
        verifiedOrdersCompleted: chosen.completedOrders,
        onTimeDeliveryPct: chosen.onTimeRatePct,
        qcPassRatePct: chosen.qcPassRatePct,
      }));
    }

    scrollToTopClean();
    showToast(
      `Deal Locked with ${chosen.name}`,
      `${activeOrder.subcontractNeed.toLocaleString('en-US')} pcs locked at ${formatUnitPrice(chosen.offeredPriceBdt)}/pc · Advancing to Stage 3: Fabric & Handover.`
    );
  };

  const handleDispatchFabricHandover = () => {
    const h = activeOrder.fabricHandover;
    const sampleCount = h.samples.filter((s) => s.included).length;
    const machineCount = h.machines.filter((m) => m.included).length;

    setSlideDirection(1);
    updateActiveOrder((order) => ({
      ...order,
      currentStage: 4,
      fabricHandover: {
        ...order.fabricHandover,
        dispatched: true,
        dispatchedAt: `Dispatched ${formatShortDate(order.fabricHandover.dispatchDate)} · Challan ${order.fabricHandover.challanRef}`,
      },
    }));

    scrollToTopClean();
    showToast(
      `Fabric & Handover Dispatched (${h.challanRef})`,
      `${h.dispatchedKg.toLocaleString('en-US')} kg (${h.totalRolls} rolls), ${sampleCount} samples & ${machineCount} machine items sent to ${activePartnerName}.`
    );
  };

  const handleDeclineCandidate = (candidateId: string) => {
    const target = activeOrder.candidates.find((c) => c.id === candidateId);
    updateActiveOrder((order) => ({
      ...order,
      candidates: order.candidates.map((c) =>
        c.id === candidateId ? { ...c, status: 'declined' } : c
      ),
    }));
    if (target) {
      showToast('Candidate Declined', `${target.name} marked as declined for ${activeOrder.orderCode}.`);
    }
  };

  const handleApproveRescue = () => {
    const lastCumulative =
      activeOrder.dailyUpdates[activeOrder.dailyUpdates.length - 1]?.piecesCompletedCumulative ||
      Math.round(activeOrder.subcontractNeed * 0.65);

    updateActiveOrder((order) => ({
      ...order,
      rescueSent: true,
      dailyUpdates: [
        ...order.dailyUpdates,
        {
          id: `rescue-${Date.now()}`,
          dayLabel: 'Rescue',
          dateLabel: 'Live · Human Approved',
          supervisorName: 'Production Manager (Human Approved)',
          factoryName: activePartnerName,
          message: order.rescueDraft.trim(),
          translationNote:
            'Human-approved rescue plan dispatched to protect buyer ex-factory handover.',
          severity: 'rescue',
          piecesCompletedCumulative: lastCumulative,
        },
      ],
    }));

    showToast(
      'Rescue Message Approved & Sent',
      `Mitigation plan logged on ${activeOrder.shortName} timeline.`
    );
  };

  const handleRecordQc = () => {
    const qcEval = evaluateQcTolerance({
      totalDelivered: activeOrder.qc.totalDelivered,
      acceptedPieces: activeOrder.qc.acceptedPieces,
      contractedQty: activeOrder.subcontractNeed,
      aqlMaxDefectPct: activeOrder.aqlMaxDefectPct,
      shortTolerancePct: activeOrder.shortTolerancePct,
    });

    if (!activeOrder.qc.recorded && activeOrder.id === 'nordmark-tees') {
      const updated = computeUpdatedSubcontractorScore({
        priorOrders: subcontractorRecord.verifiedOrdersCompleted,
        priorOnTimePct: subcontractorRecord.onTimeDeliveryPct,
        priorQcPassPct: subcontractorRecord.qcPassRatePct,
        newOrderQcPassPct: qcEval.acceptanceRatePct,
        deliveredOnTime: false,
        externalFaultExempt: true,
      });

      setSubcontractorRecord((prev) => ({
        ...prev,
        ...updated,
      }));
    }

    updateActiveOrder((order) => ({
      ...order,
      currentStage: 6,
      qc: {
        ...order.qc,
        recorded: true,
        recordedAt: 'Logged · Gate QC Verified',
      },
    }));

    scrollToTopClean();
    showToast(
      'Gate QC Recorded & Verified',
      `${qcEval.acceptanceRatePct.toFixed(1)}% Acceptance (${qcEval.statusLabel}) logged to Stage 6.`
    );
  };

  const handleMarkPaymentSent = () => {
    setExporterRecord((prev) => ({
      ...prev,
      paymentSent: true,
      verifiedOrdersPaid: prev.verifiedOrdersPaid + 1,
      verifiedOnTimePaymentPct: 96,
      paymentLoggedAt: 'Dec 28, 2026 (7 Days)',
    }));
    showToast(
      'Exporter Payment Logged',
      'Verified On-Time Payment badge updated to 96% and synced to Factory Dashboard.'
    );
  };

  // Factory Dashboard Multi-Order Handlers (Order #1 stays live-synced to Exporter Dashboard)
  const handleSelectFactoryOrder = (nextOrderId: string) => {
    const target = factoryOrders.find((o) => o.id === nextOrderId);
    if (!target) return;
    setActiveFactoryOrderId(nextOrderId);
    showToast(
      `Switched Factory Order: ${target.shortName}`,
      `${target.orderCode} · ${target.exporterName} · ${target.quantityPcs.toLocaleString('en-US')} pcs`
    );
  };

  const handleFactoryAccept = (orderId: string) => {
    if (orderId === 'nordmark-tees') {
      updateOrder('nordmark-tees', (order) => ({
        ...order,
        lockedFactoryId: 'meghna',
        candidates: order.candidates.map((c) =>
          c.id === 'meghna' ? { ...c, status: 'accepted' } : c
        ),
      }));
      showToast(
        'Order Accepted by Meghna Stitch Works',
        'Synced live: Exporter Dashboard now shows Meghna Stitch Works locked.'
      );
      return;
    }

    const target = extraFactoryOrders.find((o) => o.id === orderId);
    setExtraFactoryOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? { ...o, status: 'accepted', isLocked: true, progressLabel: 'Deal Locked · Ready to Cut' }
          : o
      )
    );
    if (target) {
      showToast(
        `Locked ${target.shortName} (${target.orderCode})`,
        `${target.quantityPcs.toLocaleString('en-US')} pcs locked with ${target.exporterName} at ${formatUnitPrice(target.offeredPriceBdt)}/pc.`
      );
    }
  };

  const handleFactoryReject = (orderId: string) => {
    if (orderId === 'nordmark-tees') {
      updateOrder('nordmark-tees', (order) => ({
        ...order,
        candidates: order.candidates.map((c) =>
          c.id === 'meghna' ? { ...c, status: 'declined' } : c
        ),
      }));
      showToast('Request Rejected', 'Synced live to Exporter Dashboard.');
      return;
    }

    const target = extraFactoryOrders.find((o) => o.id === orderId);
    setExtraFactoryOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? { ...o, status: 'declined', isLocked: false, progressLabel: 'Declined' }
          : o
      )
    );
    if (target) {
      showToast(`Declined ${target.shortName}`, `${target.exporterName} notified cleanly.`);
    }
  };

  const handleFactoryCounterOffer = (
    orderId: string,
    payload: {
      unitPriceBdt: number;
      deliveryDate: string;
      message: string;
    }
  ) => {
    if (orderId === 'nordmark-tees') {
      updateOrder('nordmark-tees', (order) => ({
        ...order,
        candidates: order.candidates.map((c) =>
          c.id === 'meghna'
            ? {
                ...c,
                status: 'countered',
                offeredPriceBdt: payload.unitPriceBdt,
                offeredDeliveryDate: payload.deliveryDate,
                offeredDeliveryDisplay: formatShortDate(payload.deliveryDate),
                messages: [
                  ...c.messages,
                  {
                    id: `fac-mob-${Date.now()}`,
                    sender: 'factory' as const,
                    senderName: 'Kamrul Hasan · Owner, Meghna Stitch Works',
                    timestamp: 'From Factory Dashboard · Just now',
                    priceBdt: payload.unitPriceBdt,
                    quantity: 50000,
                    deliveryDate: payload.deliveryDate,
                    body: payload.message,
                  },
                ],
              }
            : c
        ),
      }));
      showToast(
        'Factory Counter-Offer Sent',
        `৳${payload.unitPriceBdt}/pc counter synced immediately to Exporter Stage 2.`
      );
      return;
    }

    const target = extraFactoryOrders.find((o) => o.id === orderId);
    setExtraFactoryOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: 'countered',
              offeredPriceBdt: payload.unitPriceBdt,
              offeredDeliveryDate: payload.deliveryDate,
              progressLabel: `Counter Sent @ ৳${payload.unitPriceBdt}/pc`,
              messages: [
                ...o.messages,
                {
                  id: `fac-ext-${Date.now()}`,
                  sender: 'factory' as const,
                  senderName: 'Kamrul Hasan · Owner, Meghna Stitch Works',
                  timestamp: 'From Factory Dashboard · Just now',
                  priceBdt: payload.unitPriceBdt,
                  quantity: o.quantityPcs,
                  deliveryDate: payload.deliveryDate,
                  body: payload.message,
                },
              ],
            }
          : o
      )
    );
    if (target) {
      showToast(
        `Counter Sent to ${target.exporterName}`,
        `৳${payload.unitPriceBdt}/pc counter logged on ${target.orderCode} thread.`
      );
    }
  };

  const handleFactoryDailyUpdate = (
    orderId: string,
    payload: {
      message: string;
      translationNote: string;
      severity: 'normal' | 'warning';
      deltaPieces: number;
    }
  ) => {
    if (orderId === 'nordmark-tees') {
      const prevUpdates = flagshipOrder.dailyUpdates;
      const nextDayNum = prevUpdates.length + 1;
      const prevCumulative =
        prevUpdates[prevUpdates.length - 1]?.piecesCompletedCumulative || 32100;
      const nextCumulative = Math.min(50000, prevCumulative + payload.deltaPieces);

      const newUpdate: DailyFloorUpdate = {
        id: `fac-upd-${Date.now()}`,
        dayLabel: `Day ${nextDayNum}`,
        dateLabel: 'Live · Factory Dashboard',
        supervisorName: 'Sajjad Hossain (Floor Supervisor)',
        factoryName: `${subcontractorRecord.factoryName} (Demo)`,
        message: payload.message,
        translationNote: payload.translationNote,
        severity: payload.severity,
        piecesCompletedCumulative: nextCumulative,
      };

      updateOrder('nordmark-tees', (order) => ({
        ...order,
        dailyUpdates: [...order.dailyUpdates, newUpdate],
      }));

      showToast(
        'Daily Update Pushed Live',
        'Supervisor Banglish update is now visible in Exporter Stage 4.'
      );
      return;
    }

    const target = extraFactoryOrders.find((o) => o.id === orderId);
    setExtraFactoryOrders((prev) =>
      prev.map((o) => {
        if (o.id !== orderId) return o;
        const nextDayNum = o.dailyUpdates.length + 1;
        const prevCumulative =
          o.dailyUpdates[o.dailyUpdates.length - 1]?.piecesCompletedCumulative || 0;
        const nextCumulative = Math.min(o.quantityPcs, prevCumulative + payload.deltaPieces);
        const pct = Math.round((nextCumulative / o.quantityPcs) * 100);
        return {
          ...o,
          progressLabel: o.isLocked ? `In Production · ${pct}% Stitched` : o.progressLabel,
          dailyUpdates: [
            ...o.dailyUpdates,
            {
              id: `fac-ext-upd-${Date.now()}`,
              dayLabel: `Day ${nextDayNum}`,
              dateLabel: 'Live · Factory Dashboard',
              supervisorName: 'Sajjad Hossain (Floor Supervisor)',
              factoryName: `${subcontractorRecord.factoryName} (Demo)`,
              message: payload.message,
              translationNote: payload.translationNote,
              severity: payload.severity,
              piecesCompletedCumulative: nextCumulative,
            },
          ],
        };
      })
    );
    if (target) {
      showToast(
        `Floor Update Logged (${target.shortName})`,
        `Supervisor Banglish check-in saved to ${target.orderCode} timeline.`
      );
    }
  };

  const handleSendCapacityRequest = (payload: {
    exporterId: string;
    exporterName: string;
    exporterLocation: string;
    availableLines: number;
    capacityPcs: number;
    proposedCmBdt: number;
    readyDate: string;
    garmentSpecialty: string;
    message: string;
  }) => {
    const newReq: FactoryOutgoingRequest = {
      id: `freq-${Date.now()}`,
      exporterId: payload.exporterId,
      exporterName: payload.exporterName,
      exporterLocation: payload.exporterLocation,
      availableLines: payload.availableLines,
      capacityPcs: payload.capacityPcs,
      proposedCmBdt: payload.proposedCmBdt,
      readyDate: payload.readyDate,
      garmentSpecialty: payload.garmentSpecialty,
      message: payload.message,
      sentAt: 'Just now',
      status: 'sent',
    };

    setFactoryRequests((prev) => [newReq, ...prev]);
    setMarketplacePartners((prev) =>
      prev.map((p) => (p.id === payload.exporterId ? { ...p, contacted: true } : p))
    );

    showToast(
      `Capacity Request Sent to ${payload.exporterName}`,
      `${payload.availableLines} lines (${payload.capacityPcs.toLocaleString('en-US')} pcs) offered at ৳${payload.proposedCmBdt}/pc.`
    );
  };

  const handleToggleSharePrivacy = () => {
    setSubcontractorRecord((prev) => ({
      ...prev,
      sharePublicly: !prev.sharePublicly,
    }));
    showToast('Track Record Visibility Updated');
  };

  // Two-Way Post-Order Verified Ratings (synced across Stage 5, Factory Dashboard, and Marketplace)
  const handleRateSubcontractor = (payload: {
    overallStars: number;
    criteriaA: number;
    criteriaB: number;
    criteriaC: number;
    comment: string;
  }) => {
    const updated = computeUpdatedAverageRating(
      subcontractorRecord.avgRating,
      subcontractorRecord.ratingCount,
      payload.overallStars
    );
    const submission = {
      overallStars: payload.overallStars,
      criteriaA: payload.criteriaA,
      criteriaB: payload.criteriaB,
      criteriaC: payload.criteriaC,
      comment: payload.comment,
      submittedAt: `Order ${activeOrder.orderCode} · Just now`,
      submittedBy: exporterRecord.companyName,
    };

    setSubcontractorRecord((prev) => ({
      ...prev,
      avgRating: updated.avgRating,
      ratingCount: updated.ratingCount,
      latestExporterRating: submission,
    }));

    const targetPartnerId = activeOrder.lockedFactoryId || 'meghna';
    setMarketplacePartners((prev) =>
      prev.map((p) =>
        p.id === targetPartnerId
          ? { ...p, verifiedRating: updated.avgRating, ratingCount: updated.ratingCount }
          : p
      )
    );

    showToast(
      `Rated ${subcontractorRecord.factoryName} (${payload.overallStars.toFixed(1)}★)`,
      'Synced live to Factory Track Record and Marketplace directory.'
    );
  };

  const handleRateExporter = (payload: {
    overallStars: number;
    criteriaA: number;
    criteriaB: number;
    criteriaC: number;
    comment: string;
  }) => {
    const updated = computeUpdatedAverageRating(
      exporterRecord.avgRating,
      exporterRecord.ratingCount,
      payload.overallStars
    );
    const submission = {
      overallStars: payload.overallStars,
      criteriaA: payload.criteriaA,
      criteriaB: payload.criteriaB,
      criteriaC: payload.criteriaC,
      comment: payload.comment,
      submittedAt: `Order ${flagshipOrder.orderCode} · Just now`,
      submittedBy: `${subcontractorRecord.factoryName} (${subcontractorRecord.demoLabel})`,
    };

    setExporterRecord((prev) => ({
      ...prev,
      avgRating: updated.avgRating,
      ratingCount: updated.ratingCount,
      latestFactoryRating: submission,
    }));

    setMarketplacePartners((prev) =>
      prev.map((p) =>
        p.id === 'gazipur-knit'
          ? { ...p, verifiedRating: updated.avgRating, ratingCount: updated.ratingCount }
          : p
      )
    );

    showToast(
      `Rated ${exporterRecord.companyName} (${payload.overallStars.toFixed(1)}★)`,
      'Synced live to Exporter Stage 6 Trust Ledger and Marketplace.'
    );
  };

  // Marketplace Actions
  const handleReserveLot = (lotId: string) => {
    const target = unsoldLots.find((l) => l.id === lotId);
    setUnsoldLots((prev) =>
      prev.map((lot) => (lot.id === lotId ? { ...lot, status: 'reserved' } : lot))
    );
    if (target) {
      showToast(
        `Lot ${target.lotCode} Reserved`,
        `Direct inspection request sent to ${target.sellerName} · ${target.quantityPcs.toLocaleString()} pcs.`
      );
    }
  };

  const handleContactPartner = (partnerId: string) => {
    const target = marketplacePartners.find((p) => p.id === partnerId);
    setMarketplacePartners((prev) =>
      prev.map((p) => (p.id === partnerId ? { ...p, contacted: true } : p))
    );
    if (target) {
      showToast(
        target.role === 'subcontractor'
          ? `Quote Invite Sent to ${target.name}`
          : `Capacity Request Sent to ${target.name}`,
        'Verified profile unlocked for direct 1-on-1 Bunon negotiation.'
      );
    }
  };

  const handlePostUnsoldLot = (payload: {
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
  }) => {
    const nextNum = 415 + unsoldLots.length;
    const newLot: UnsoldLot = {
      id: `lot-${Date.now()}`,
      lotCode: `LOT-2026-${nextNum}`,
      title: payload.title,
      garmentCategory: payload.garmentCategory,
      sellerName: payload.sellerName,
      sellerDemoTag: 'Live Posted',
      location: payload.location,
      quantityPcs: payload.quantityPcs,
      unitPriceBdt: payload.unitPriceBdt,
      originalFobBdt: payload.originalFobBdt,
      gsmSpec: payload.gsmSpec,
      qcGrade: payload.qcGrade,
      reasonUnsold: payload.reasonUnsold,
      status: 'available',
    };
    setUnsoldLots((prev) => [newLot, ...prev]);
    showToast(
      `Published ${newLot.lotCode}`,
      `${newLot.quantityPcs.toLocaleString('en-US')} pcs listed at ৳${newLot.unitPriceBdt}/pc on Bunon Marketplace.`
    );
  };

  if (!signedIn) {
    return <LoginPage onLogin={handleLogin} />;
  }

  const themeCoverClass =
    theme === 'deep-forest'
      ? 'bg-[#2E3A24]/[0.88]'
      : theme === 'warm-terracotta'
        ? 'bg-[#5B4F3D]/[0.85]'
        : 'bg-[#596B48]/[0.84]';

  return (
    <div
      data-theme={theme}
      className="relative min-h-screen bg-[#596B48] text-[#F5EFE4] flex flex-col"
    >
      {/* Bangladeshi Garment Factory Backdrop with Opaque Theme-Aware Olive Cover */}
      <img
        src={ASSETS.factoryFloorBg}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className="pointer-events-none fixed inset-0 w-full h-full object-cover object-center"
      />
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 transition-colors duration-300 ${themeCoverClass}`}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.10] bg-cover bg-center"
        style={{ backgroundImage: `url(${ASSETS.watercolorBg})` }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-br from-[#E5D9C3]/[0.08] via-transparent to-[#B76E50]/[0.14]"
      />

      {/* Auto-Hiding Top Navigation Bar */}
      <TopBar
        visible={topBarVisible}
        role={role}
        onRoleChange={(nextRole) => {
          setRole(nextRole);
          setShowExporterMath(false);
          scrollToTopClean();
        }}
        onOpenMenu={() => setMenuOpen(true)}
        onLogout={handleLogout}
      />

      {/* Slide-Out Three-Bar Workspace Drawer (Profile, History, Synergy, Settings, Theme, Other) */}
      <SideMenuDrawer
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        role={role}
        theme={theme}
        onChangeTheme={(nextTheme) => {
          setTheme(nextTheme);
          showToast('Workspace Theme Updated', `Switched canvas tint to ${nextTheme}.`);
        }}
        settings={workspaceSettings}
        onChangeSettings={setWorkspaceSettings}
        exporterRecord={exporterRecord}
        subcontractorRecord={subcontractorRecord}
        onConnectSynergyPartner={handleConnectSynergyPartner}
        onOpenDeepMath={() => {
          if (role === 'factory') {
            setFactoryMathJumpSignal((n) => n + 1);
          } else {
            if (role === 'marketplace') {
              setRole('exporter');
            }
            setShowExporterMath(true);
          }
          scrollToTopClean();
        }}
      />

      {/* Main Content Container */}
      <main className="relative z-10 flex-1 pt-22 pb-6 px-4 sm:px-6 lg:px-8 overflow-x-clip">
        <div className="mx-auto max-w-7xl">
          <AnimatePresence mode="wait">
            {role === 'exporter' ? (
              <motion.div
                key="workspace-exporter"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-7"
              >
                <StageTimeline
                  orders={orders}
                  activeOrder={activeOrder}
                  onSelectOrder={handleSelectOrder}
                  currentStage={activeOrder.currentStage}
                  onSelectStage={handleSetCurrentStage}
                  intakeConfirmed={activeOrder.intakeConfirmed}
                  lockedFactoryName={lockedCandidate?.name}
                  fabricDispatched={activeOrder.fabricHandover.dispatched}
                  rescueSent={activeOrder.rescueSent}
                  qcRecorded={activeOrder.qc.recorded}
                  paymentSent={exporterRecord.paymentSent}
                  showDeepMath={showExporterMath}
                  onToggleDeepMath={() => {
                    setSlideDirection(showExporterMath ? -1 : 1);
                    setShowExporterMath((prev) => !prev);
                    scrollToTopClean();
                  }}
                />

                {/* Smooth Directional Sliding Stage Panel (or Exporter Deep Math Analysis Lab) */}
                <div className="overflow-x-clip">
                  <AnimatePresence mode="wait" custom={slideDirection}>
                    <motion.div
                      key={
                        showExporterMath
                          ? `${activeOrder.id}-deep-math`
                          : `${activeOrder.id}-stage-${activeOrder.currentStage}`
                      }
                      custom={slideDirection}
                      variants={STAGE_SLIDE_VARIANTS}
                      initial="enter"
                      animate="center"
                      exit="exit"
                      transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                    >
                      {showExporterMath ? (
                        <DeepMathAnalysis
                          mode="exporter"
                          order={activeOrder}
                          onBackToTimeline={() => {
                            setSlideDirection(-1);
                            setShowExporterMath(false);
                          }}
                        />
                      ) : (
                        <>
                          {activeOrder.currentStage === 1 && (
                        <Stage1Intake
                          order={activeOrder}
                          intakeConfirmed={activeOrder.intakeConfirmed}
                          onConfirmIntake={handleConfirmIntake}
                        />
                      )}

                      {activeOrder.currentStage === 2 && (
                        <Stage2Negotiation
                          order={activeOrder}
                          candidates={activeOrder.candidates}
                          selectedCandidateId={activeOrder.selectedCandidateId}
                          onSelectCandidate={(candidateId) =>
                            updateActiveOrder((order) => ({
                              ...order,
                              selectedCandidateId: candidateId,
                            }))
                          }
                          lockedFactoryId={activeOrder.lockedFactoryId}
                          onSendCounterOffer={handleExporterCounterOffer}
                          onAcceptAndLock={(candidateId) => {
                            setSlideDirection(1);
                            handleAcceptAndLock(candidateId);
                          }}
                          onDeclineCandidate={handleDeclineCandidate}
                          replyPendingForId={replyPendingForId}
                        />
                      )}

                      {activeOrder.currentStage === 3 && (
                        <Stage3FabricHandover
                          order={activeOrder}
                          handover={activeOrder.fabricHandover}
                          lockedFactoryName={activePartnerName}
                          isFactoryLocked={Boolean(lockedCandidate)}
                          onChangeHandover={(nextHandover: FabricHandoverData) =>
                            updateActiveOrder((order) => ({
                              ...order,
                              fabricHandover: nextHandover,
                            }))
                          }
                          onDispatchHandover={handleDispatchFabricHandover}
                          onProceedToFollowUp={() => handleSetCurrentStage(4)}
                        />
                      )}

                      {activeOrder.currentStage === 4 && (
                        <Stage3FollowUp
                          order={activeOrder}
                          updates={activeOrder.dailyUpdates}
                          rescueDraft={activeOrder.rescueDraft}
                          onChangeRescueDraft={(val) =>
                            updateActiveOrder((order) => ({ ...order, rescueDraft: val }))
                          }
                          rescueSent={activeOrder.rescueSent}
                          onApproveRescue={handleApproveRescue}
                          onProceedToQc={() => handleSetCurrentStage(5)}
                          lockedFactoryName={activePartnerName}
                        />
                      )}

                      {activeOrder.currentStage === 5 && (
                        <Stage4QualityControl
                          order={activeOrder}
                          qc={activeOrder.qc}
                          onChangeQc={(nextQc: QcSubmission) =>
                            updateActiveOrder((order) => ({ ...order, qc: nextQc }))
                          }
                          onRecordQc={() => {
                            setSlideDirection(1);
                            handleRecordQc();
                          }}
                          lockedFactoryName={activePartnerName}
                        />
                      )}

                      {activeOrder.currentStage === 6 && (
                        <Stage5TrackRecord
                          order={activeOrder}
                          subcontractorRecord={subcontractorRecord}
                          exporterRecord={exporterRecord}
                          qc={activeOrder.qc}
                          agreedPriceBdt={agreedPriceBdt}
                          onMarkPaymentSent={handleMarkPaymentSent}
                          onRateSubcontractor={handleRateSubcontractor}
                          onSwitchToFactoryView={() => {
                            setRole('factory');
                            scrollToTopClean();
                          }}
                          onOpenMarketplace={() => {
                            setRole('marketplace');
                            scrollToTopClean();
                          }}
                        />
                      )}
                        </>
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>
              </motion.div>
            ) : role === 'marketplace' ? (
              <motion.div
                key="workspace-marketplace"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              >
                <MarketplaceView
                  partners={marketplacePartners}
                  unsoldLots={unsoldLots}
                  onReserveLot={handleReserveLot}
                  onContactPartner={handleContactPartner}
                  onPostUnsoldLot={handlePostUnsoldLot}
                />
              </motion.div>
            ) : (
              <motion.div
                key="workspace-factory"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              >
                <FactoryMobileView
                  factoryOrders={factoryOrders}
                  activeFactoryOrderId={activeFactoryOrderId}
                  onSelectFactoryOrder={handleSelectFactoryOrder}
                  exporterRecord={exporterRecord}
                  subcontractorRecord={subcontractorRecord}
                  verifiedExporters={verifiedExporters}
                  outgoingRequests={factoryRequests}
                  jumpToMathSignal={factoryMathJumpSignal}
                  onFactoryAccept={handleFactoryAccept}
                  onFactoryReject={handleFactoryReject}
                  onFactoryCounterOffer={handleFactoryCounterOffer}
                  onSendCapacityRequest={handleSendCapacityRequest}
                  onSendDailyUpdate={handleFactoryDailyUpdate}
                  onToggleSharePrivacy={handleToggleSharePrivacy}
                  onRateExporter={handleRateExporter}
                  onSwitchToExporter={(targetStage) => {
                    setActiveOrderId('nordmark-tees');
                    setRole('exporter');
                    if (targetStage) {
                      setSlideDirection(1);
                      updateOrder('nordmark-tees', (order) => ({
                        ...order,
                        currentStage: targetStage,
                      }));
                    }
                    scrollToTopClean();
                  }}
                  onOpenMarketplace={() => {
                    setRole('marketplace');
                    scrollToTopClean();
                  }}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      <Footer onResetDemo={handleResetDemo} onLogout={handleLogout} />

      {/* Floating Context-Aware Bunon AI Demo Chatbot */}
      <AiChatbotWidget
        context={{
          role,
          activeOrder,
          allOrders: orders,
          subcontractorRecord,
          exporterRecord,
          marketplacePartners,
          unsoldLots,
          factoryRequests,
        }}
      />

      {/* Subtle Toast Confirmation (top-right below TopBar so it never covers Bunon AI Chat) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-20 right-4 sm:right-6 z-50 max-w-sm rounded-2xl bg-[#242D1C] border border-[#E5D9C3]/35 text-[#F5EFE4] px-4 py-3.5 shadow-xl flex items-start gap-3"
        >
          <CheckCircle2 className="w-5 h-5 text-[#B76E50] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[#F5EFE4] leading-snug">{toast.title}</p>
            {toast.detail && (
              <p className="mt-0.5 text-xs text-[#F5EFE4]/80 leading-relaxed">{toast.detail}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="text-[#F5EFE4]/70 hover:text-[#F5EFE4] p-0.5 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
