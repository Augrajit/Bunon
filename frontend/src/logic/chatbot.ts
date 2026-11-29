import type {
  ActiveOrderProject,
  ExporterTrackRecord,
  FactoryOutgoingRequest,
  MarketplacePartner,
  SubcontractorTrackRecord,
  UnsoldLot,
  UserRole,
} from '../types/bunon';
import {
  calculateOfferEconomics,
  evaluateFabricAllocation,
  evaluateQcTolerance,
  formatBdt,
  formatUnitPrice,
} from './orderMath';

export interface BunonChatContext {
  role: UserRole;
  activeOrder: ActiveOrderProject;
  allOrders: ActiveOrderProject[];
  subcontractorRecord: SubcontractorTrackRecord;
  exporterRecord: ExporterTrackRecord;
  marketplacePartners: MarketplacePartner[];
  unsoldLots: UnsoldLot[];
  factoryRequests: FactoryOutgoingRequest[];
}

export interface BunonChatReply {
  text: string;
  suggestedPrompts: string[];
}

export function getContextualQuickPrompts(ctx: BunonChatContext): string[] {
  if (ctx.role === 'marketplace') {
    return [
      'Which unsold lot is cheapest right now?',
      'Which partners have red risk alarms?',
      'Who is the highest-paid reliable exporter?',
      'Show promising new factories',
    ];
  }
  if (ctx.role === 'factory') {
    return [
      'Should Meghna accept or counter Gazipur Knit?',
      'Which exporter pays fastest for a new request?',
      'How is my on-time score protected during power cuts?',
      'Summarize all active orders',
    ];
  }

  const stage = ctx.activeOrder.currentStage;
  if (stage === 2) {
    return [
      `Which factory is safest for ${ctx.activeOrder.shortName}?`,
      'Why does Narayanganj have a red risk alarm?',
      'Draft a Banglish counter-offer',
      'Summarize all 3 active orders',
    ];
  }
  if (stage === 3) {
    return [
      `Is the fabric amount enough for ${ctx.activeOrder.shortName}?`,
      'What samples and machines are in this handover?',
      'Summarize all 3 active orders',
      'Which partners have red risk alarms?',
    ];
  }
  if (stage === 4) {
    return [
      'Explain the current delay risk & rescue window',
      'Will the power outage hurt the factory score?',
      'Summarize all 3 active orders',
      'Which unsold lots are available in Marketplace?',
    ];
  }
  if (stage === 5 || stage === 6) {
    return [
      'Check live QC pass status & payable CM',
      'Have both sides submitted verified ratings?',
      'Show promising factories in Marketplace',
      'Summarize all 3 active orders',
    ];
  }
  return [
    `Summarize ${ctx.activeOrder.shortName} specs & budget`,
    'Which factory is safest to negotiate with?',
    'Summarize all 3 active orders',
    'Which partners have red risk alarms?',
  ];
}

export function generateBunonAiReply(
  rawInput: string,
  ctx: BunonChatContext
): BunonChatReply {
  const q = rawInput.trim().toLowerCase();
  const order = ctx.activeOrder;
  const locked = order.candidates.find((c) => c.id === order.lockedFactoryId) || null;
  const qcEval = evaluateQcTolerance({
    totalDelivered: order.qc.totalDelivered,
    acceptedPieces: order.qc.acceptedPieces,
    contractedQty: order.subcontractNeed,
    aqlMaxDefectPct: order.aqlMaxDefectPct,
    shortTolerancePct: order.shortTolerancePct,
  });
  const agreedPrice = locked ? locked.offeredPriceBdt : order.candidates[0]?.offeredPriceBdt || order.targetCmPriceBdt;
  const payable = Math.round(qcEval.acceptedPieces * agreedPrice);

  // 1) Multi-order summary
  if (/(all.*order|3.*order|other order|progress|orders in progress|switch order)/i.test(q)) {
    const lines = ctx.allOrders.map((o) => {
      const partner = o.candidates.find((c) => c.id === o.lockedFactoryId)?.name || 'Negotiating';
      return `• ${o.shortName} (#${o.orderCode}): ${o.subcontractNeed.toLocaleString('en-US')} pcs · Stage ${o.currentStage}/6 · Partner: ${partner} · Due ${o.buyerDeadlineDisplay}`;
    });
    return {
      text: `You currently have ${ctx.allOrders.length} active subcontract orders in progress:\n${lines.join('\n')}\n\nYou can switch between them anytime using the top left-to-right order switcher bar.`,
      suggestedPrompts: getContextualQuickPrompts(ctx),
    };
  }

  // 1b) Fabric Dispatch / Samples / Machines / Missing Tech-Pack Handover (Stage 3)
  if (/(fabric|handover|challan|roll|gsm|sample|machine|size ratio|trim|wastage)/i.test(q)) {
    const h = order.fabricHandover;
    const fEval = evaluateFabricAllocation({
      contractedQty: order.subcontractNeed,
      consumptionKgPer1000Pcs: h.consumptionKgPer1000Pcs,
      wastagePct: h.wastagePct,
      dispatchedKg: h.dispatchedKg,
    });
    const sampleLabels = h.samples.filter((s) => s.included).map((s) => s.label);
    const machineLabels = h.machines.filter((m) => m.included).map((m) => m.label);
    return {
      text: `Stage 3 Fabric & Handover for ${order.shortName} (#${order.orderCode}):\n• Main Fabric: ${h.dispatchedKg.toLocaleString('en-US')} kg (${h.totalRolls} rolls) of ${h.fabricSpec}.\n• Sufficiency Check: ${
        fEval.isSufficient
          ? `PASS (+${fEval.deltaKg.toLocaleString('en-US')} kg buffer above ${fEval.totalRequiredKg.toLocaleString('en-US')} kg required incl. ${h.wastagePct}% wastage).`
          : `RED RISK ALARM — ${fEval.shortfallRiskAlarm}.`
      }\n• Samples Included (${sampleLabels.length}): ${sampleLabels.join(', ') || 'None selected'}.\n• Machines/Attachments (${machineLabels.length}): ${machineLabels.join(', ') || 'None selected'}.\n• Challan Status: ${h.dispatched ? h.dispatchedAt || `${h.challanRef} Dispatched` : `${h.challanRef} Draft (Ready to Dispatch)`}.`,
      suggestedPrompts: [
        'Summarize all 3 active orders',
        'Explain the current delay risk & rescue window',
        'Check live QC pass status & payable CM',
      ],
    };
  }

  // 2) Red risk alarms across orders & marketplace
  if (/(risk|alarm|red|danger|narayanganj|mirpur|unsafe|warning)/i.test(q)) {
    const riskyCandidates = order.candidates.filter((c) => Boolean(c.riskAlarm) || c.onTimeRatePct < 80);
    const riskyPartners = ctx.marketplacePartners.filter((p) => Boolean(p.riskAlarm));
    const riskyLots = ctx.unsoldLots.filter((l) => Boolean(l.riskAlarm));
    const fEval = evaluateFabricAllocation({
      contractedQty: order.subcontractNeed,
      consumptionKgPer1000Pcs: order.fabricHandover.consumptionKgPer1000Pcs,
      wastagePct: order.fabricHandover.wastagePct,
      dispatchedKg: order.fabricHandover.dispatchedKg,
    });

    const parts: string[] = [];
    if (riskyCandidates.length > 0) {
      parts.push(
        `In ${order.shortName} (Stage 2): ${riskyCandidates
          .map((c) => `${c.name} (${c.onTimeRatePct}% on-time, ${formatUnitPrice(c.offeredPriceBdt)}/pc — ${c.riskAlarm || '0-day buffer'})`)
          .join('; ')}.`
      );
    }
    if (fEval.shortfallRiskAlarm) {
      parts.push(`In ${order.shortName} (Stage 3): ${fEval.shortfallRiskAlarm}.`);
    }
    if (!order.rescueSent) {
      parts.push(
        `In ${order.shortName} (Stage 4): Unmitigated schedule disruption alarm (${order.rescueBannerTitle}) — approve rescue before ${order.rescueWindowLabel}.`
      );
    }
    if (!qcEval.overallPass) {
      parts.push(
        `In ${order.shortName} (Stage 5): RED QC HOLD ALARM active (${qcEval.defectRatePct.toFixed(1)}% defects / ${qcEval.shortagePct.toFixed(1)}% shortage).`
      );
    }
    parts.push(
      `In Marketplace: ${riskyPartners.length} partners flagged (${riskyPartners.map((p) => p.name).join(', ')}) and ${riskyLots.length} unsold lots flagged (${riskyLots.map((l) => l.lotCode).join(', ')}).`
    );

    return {
      text: `Active Red Risk Alarms detected across your live context:\n• ${parts.join('\n• ')}`,
      suggestedPrompts: [
        `Which factory is safest for ${order.shortName}?`,
        'Check live QC pass status & payable CM',
        'Which unsold lot is cheapest right now?',
      ],
    };
  }

  // 3) Unsold lots / Marketplace clearance
  if (/(unsold|lot|clearance|stock|overrun|buy lot|sell lot)/i.test(q)) {
    const available = ctx.unsoldLots.filter((l) => l.status === 'available');
    const reservedCount = ctx.unsoldLots.length - available.length;
    const sorted = [...ctx.unsoldLots].sort((a, b) => a.unitPriceBdt - b.unitPriceBdt);
    const cheapest = sorted[0];
    const cleanCheapest = sorted.find((l) => !l.riskAlarm);

    return {
      text: `Bunon Marketplace currently lists ${ctx.unsoldLots.length} unsold export lots (${available.length} available, ${reservedCount} reserved).\n• Cheapest overall: ${cheapest.lotCode} (${cheapest.title}) at ${formatUnitPrice(cheapest.unitPriceBdt)}/pc${cheapest.riskAlarm ? ' — NOTE: carries a Red Risk Mark (unverified third-party QC)' : ''}.\n${cleanCheapest ? `• Safest clean-QC bargain: ${cleanCheapest.lotCode} by ${cleanCheapest.sellerName} at ${formatUnitPrice(cleanCheapest.unitPriceBdt)}/pc (${cleanCheapest.qcGrade}).` : ''}`,
      suggestedPrompts: [
        'Which partners have red risk alarms?',
        'Who is the highest-paid reliable exporter?',
        'Show promising new factories',
      ],
    };
  }

  // 4) Promising / Most paid / Cheapest Marketplace directory
  if (/(promising|most paid|fastest|best exporter|top payer|cheapest cm|directory|marketplace)/i.test(q)) {
    const exporters = ctx.marketplacePartners
      .filter((p) => p.role === 'exporter')
      .sort((a, b) => (b.totalPaidLakhsBdt || 0) - (a.totalPaidLakhsBdt || 0));
    const promising = ctx.marketplacePartners.filter((p) => p.isPromising && !p.riskAlarm);
    const subs = ctx.marketplacePartners
      .filter((p) => p.role === 'subcontractor')
      .sort((a, b) => (a.cmRateBdt || 999) - (b.cmRateBdt || 999));

    const topPayer = exporters[0];
    const cheapestSub = subs[0];

    return {
      text: `Live Marketplace Snapshot:\n• Most Paid Verified Exporter: ${topPayer.name} (৳${((topPayer.totalPaidLakhsBdt || 0) / 100).toFixed(2)} Cr verified payouts, ${topPayer.onTimePct}% on-time, avg ${topPayer.avgPaymentDays} days, ★${topPayer.verifiedRating.toFixed(2)}).\n• Promising Rising Partners: ${promising.map((p) => `${p.name} (★${p.verifiedRating.toFixed(2)})`).join(', ')}.\n• Cheapest CM Factory: ${cheapestSub.name} at ${formatUnitPrice(cheapestSub.cmRateBdt || 0)}/pc${cheapestSub.riskAlarm ? ' (flagged with Red Risk Alarm — consider Savar Rising Knit at ৳38.50/pc instead)' : ''}.`,
      suggestedPrompts: [
        'Which unsold lot is cheapest right now?',
        'Which partners have red risk alarms?',
        'Summarize all 3 active orders',
      ],
    };
  }

  // 5) Counter-offer / Banglish draft / Factory negotiation advice
  if (/(counter|draft|banglish|accept|negotiate|safest|which factory|best factory)/i.test(q)) {
    if (ctx.role === 'factory') {
      return {
        text: `For ${ctx.subcontractorRecord.factoryName}: ${ctx.exporterRecord.companyName} pays on time ${ctx.exporterRecord.verifiedOnTimePaymentPct}% of the time (avg ${ctx.exporterRecord.avgPaymentDays} days, ★${ctx.exporterRecord.avgRating.toFixed(2)}).\n\nSuggested Banglish Counter:\n“Rafiqul vai, apnader payment record bhalo tai amra 50,000 pcs nite raji achi. Diesel backup cover korar jonno ৳42/pc (minimum ৳41.50/pc) confirm korle Dec 21 er moddhe handover dibo.”\n\nYou can also pitch idle lines directly to top payers like Uttara Cotton House Ltd. from the "02 Request Exporters" tab.`,
        suggestedPrompts: [
          'Which exporter pays fastest for a new request?',
          'How is my on-time score protected during power cuts?',
          'Which unsold lot is cheapest right now?',
        ],
      };
    }

    const safeCandidates = [...order.candidates]
      .filter((c) => !c.riskAlarm && c.status !== 'declined')
      .sort((a, b) => b.onTimeRatePct - a.onTimeRatePct);
    const best = safeCandidates[0] || order.candidates[0];
    const econ = calculateOfferEconomics(
      best.offeredPriceBdt,
      best.capacityPcs,
      order.targetCmPriceBdt,
      best.offeredDeliveryDate,
      order.buyerDeadlineIso
    );

    return {
      text: `For ${order.shortName} (#${order.orderCode}), ${best.name} is the safest choice (${best.onTimeRatePct}% on-time, ${best.qcPassRatePct}% QC pass, ${econ.deadlineBufferDays}-day deadline buffer at ${formatUnitPrice(best.offeredPriceBdt)}/pc).\n\nSuggested Banglish Counter:\n“Vai, apnader quality & on-time track record dekhei direct kotha bolchi. Amader target budget ৳${order.targetCmPriceBdt}/pc—jodi ${formatUnitPrice(Math.max(order.targetCmPriceBdt, best.offeredPriceBdt - 1.5))}/pc e agree koren, aajkei pura ${order.subcontractNeed.toLocaleString('en-US')} pcs lock kore dibo.”`,
      suggestedPrompts: [
        'Why does Narayanganj have a red risk alarm?',
        'Explain the current delay risk & rescue window',
        'Check live QC pass status & payable CM',
      ],
    };
  }

  // 6) Power outage / rescue / Stage 3 / fault attribution
  if (/(power|outage|delay|rescue|grid|diesel|fault|unfair|penal)/i.test(q)) {
    return {
      text: `${order.shortName} Floor Status: ${
        order.rescueSent
          ? `Rescue dispatch has been APPROVED & SENT (${order.rescueBannerMitigatedTitle}).`
          : `RED RISK ALARM is currently active (${order.rescueBannerTitle}). Act before ${order.rescueWindowLabel} to protect ${order.atRiskVolumeLabel}.`
      }\n\nFault Protection Rule: Because the floor supervisor logged the external disruption proactively instead of hiding it, Bunon logs it as an External Utility Event—protecting ${ctx.subcontractorRecord.factoryName}'s verified ${ctx.subcontractorRecord.onTimeDeliveryPct}% on-time score from unfair penalty.`,
      suggestedPrompts: [
        'Check live QC pass status & payable CM',
        'Have both sides submitted verified ratings?',
        'Summarize all 3 active orders',
      ],
    };
  }

  // 7) QC / Settlement / Payout / Ratings
  if (/(qc|aql|defect|payout|settlement|payment|rating|rate|review|star)/i.test(q)) {
    const expRated = Boolean(ctx.subcontractorRecord.latestExporterRating);
    const facRated = Boolean(ctx.exporterRecord.latestFactoryRating);
    return {
      text: `Live QC & Settlement for ${order.shortName} (#${order.orderCode}):\n• Gate Receiving: ${qcEval.acceptedPieces.toLocaleString('en-US')} accepted / ${order.qc.totalDelivered.toLocaleString('en-US')} delivered (${qcEval.acceptanceRatePct.toFixed(1)}% pass, ${qcEval.defectRatePct.toFixed(1)}% defects vs AQL ${order.aqlMaxDefectPct}%).\n• Compliance Verdict: ${qcEval.statusLabel}.\n• Payable CM Settlement: ${formatBdt(payable)} (${qcEval.acceptedPieces.toLocaleString('en-US')} pcs × ${formatUnitPrice(agreedPrice)}/pc).\n• Two-Way Ratings: Exporter → Factory ${expRated ? `Logged (${ctx.subcontractorRecord.latestExporterRating?.overallStars.toFixed(1)}★)` : 'Pending on Stage 6'} · Factory → Exporter ${facRated ? `Logged (${ctx.exporterRecord.latestFactoryRating?.overallStars.toFixed(1)}★)` : 'Pending on Factory View'}.`,
      suggestedPrompts: [
        'Which partners have red risk alarms?',
        'Show promising new factories',
        'Summarize all 3 active orders',
      ],
    };
  }

  // 8) Factory outgoing requests
  if (/(request exporter|capacity request|pitch|sent request|idle line)/i.test(q)) {
    return {
      text: `Meghna Stitch Works has sent ${ctx.factoryRequests.length} proactive capacity request(s) to verified exporters${
        ctx.factoryRequests.length > 0
          ? ` (latest: ${ctx.factoryRequests[0].exporterName} for ${ctx.factoryRequests[0].capacityPcs.toLocaleString('en-US')} pcs at ${formatUnitPrice(ctx.factoryRequests[0].proposedCmBdt)}/pc)`
          : ''
      }.\n\nTip: Top verified payers in Bangladesh on Bunon right now are Uttara Cotton House Ltd. (98% on-time, 6-day payout) and Gazipur Knit Exports Ltd. (95% on-time, 8-day payout). Avoid Mirpur Direct Buying House (Red Payment Risk Alarm: 24-day avg delay).`,
      suggestedPrompts: [
        'Who is the highest-paid reliable exporter?',
        'Which unsold lot is cheapest right now?',
        'Should Meghna accept or counter Gazipur Knit?',
      ],
    };
  }

  // Default comprehensive context-grounded summary
  return {
    text: `Here is your live Bunon snapshot:\n• Active Order: ${order.shortName} (#${order.orderCode}) — ${order.subcontractNeed.toLocaleString('en-US')} pcs subcontract gap at target ${formatUnitPrice(order.targetCmPriceBdt)}/pc (Due ${order.buyerDeadlineDisplay}), currently on Stage ${order.currentStage}/6.\n• Partner & Fabric: ${locked ? `${locked.name} locked at ${formatUnitPrice(locked.offeredPriceBdt)}/pc` : `Negotiating across ${order.candidates.length} candidate factories`} · Fabric: ${order.fabricHandover.dispatchedKg.toLocaleString('en-US')} kg (${order.fabricHandover.dispatched ? 'Dispatched' : 'Draft'}).\n• Rescue & QC: ${order.rescueSent ? 'Rescue approved' : 'Stage 4 Red Risk Alarm pending'} · Gate QC ${qcEval.statusLabel} (${formatBdt(payable)}).\n• Marketplace & Factory: ${ctx.unsoldLots.length} unsold export lots listed · ${ctx.factoryRequests.length} factory capacity request(s) sent.\n\nAsk me about fabric amounts, factory risks, Banglish counter-offers, QC payout math, unsold lots, or any of your ${ctx.allOrders.length} active orders!`,
    suggestedPrompts: getContextualQuickPrompts(ctx),
  };
}
