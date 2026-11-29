import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialExporterRecord,
  createInitialFactoryRequests,
  createInitialMarketplacePartners,
  createInitialOrderProjects,
  createInitialSubcontractorRecord,
  createInitialUnsoldLots,
} from '../data/demoData.ts';
import { generateBunonAiReply, getContextualQuickPrompts } from './chatbot.ts';

function buildContext(overrides: Partial<Parameters<typeof generateBunonAiReply>[1]> = {}) {
  const allOrders = createInitialOrderProjects();
  return {
    role: 'exporter' as const,
    activeOrder: allOrders[0],
    allOrders,
    subcontractorRecord: createInitialSubcontractorRecord(),
    exporterRecord: createInitialExporterRecord(),
    marketplacePartners: createInitialMarketplacePartners(),
    unsoldLots: createInitialUnsoldLots(),
    factoryRequests: createInitialFactoryRequests(),
    ...overrides,
  };
}

describe('Bunon context-aware demo chatbot', () => {
  it('summarizes all 3 in-progress orders when asked about active orders', () => {
    const ctx = buildContext();
    const reply = generateBunonAiReply('Summarize all 3 active orders', ctx);
    assert.match(reply.text, /Nordmark Tees/);
    assert.match(reply.text, /Kestrel Hoodies/);
    assert.match(reply.text, /Solis Polos/);
  });

  it('reports live red risk alarms across orders and marketplace', () => {
    const ctx = buildContext();
    const reply = generateBunonAiReply('Which partners have red risk alarms?', ctx);
    assert.match(reply.text, /Narayanganj Fast-Line Knit/);
    assert.match(reply.text, /Mirpur Direct Buying House/);
  });

  it('reflects live QC changes and payable settlement amount accurately', () => {
    const ctx = buildContext();
    ctx.activeOrder = {
      ...ctx.activeOrder,
      qc: {
        ...ctx.activeOrder.qc,
        acceptedPieces: 47000,
        rejectedPieces: 3000,
      },
    };
    const reply = generateBunonAiReply('Check live QC pass status and payout', ctx);
    assert.match(reply.text, /47,000 accepted/);
    assert.match(reply.text, /HOLD/);
  });

  it('returns role-appropriate quick prompts for Marketplace and Factory views', () => {
    const mktPrompts = getContextualQuickPrompts(buildContext({ role: 'marketplace' }));
    assert.ok(mktPrompts.some((p) => /unsold lot/i.test(p)));
    const facPrompts = getContextualQuickPrompts(buildContext({ role: 'factory' }));
    assert.ok(facPrompts.some((p) => /exporter/i.test(p)));
  });
});
