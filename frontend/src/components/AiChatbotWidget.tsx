import React, { useEffect, useRef, useState } from 'react';
import { MessageSquareText, X, Send, Sparkles, ShieldCheck } from 'lucide-react';
import {
  generateBunonAiReply,
  getContextualQuickPrompts,
  type BunonChatContext,
} from '../logic/chatbot';

interface ChatMessage {
  id: string;
  sender: 'ai' | 'user';
  text: string;
  timestamp: string;
}

interface AiChatbotWidgetProps {
  context: BunonChatContext;
}

export const AiChatbotWidget: React.FC<AiChatbotWidgetProps> = ({ context }) => {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome-1',
      sender: 'ai',
      text: `Assalamu Alaikum! I’m Bunon AI Coordinator (Demo). I have live context on all ${context.allOrders.length} active orders, red risk alarms, QC math, two-way ratings, Marketplace lots, and factory requests.\n\nAsk me anything in English or Banglish, or tap a live prompt below.`,
      timestamp: 'Live Context Ready',
    },
  ]);
  const [quickPrompts, setQuickPrompts] = useState<string[]>(() =>
    getContextualQuickPrompts(context)
  );
  const endRef = useRef<HTMLDivElement | null>(null);

  // Refresh quick prompts whenever user switches view, order, or stage
  useEffect(() => {
    setQuickPrompts(getContextualQuickPrompts(context));
  }, [context.role, context.activeOrder.id, context.activeOrder.currentStage]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open]);

  const sendMessage = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const userMsg: ChatMessage = {
      id: `usr-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: 'Just now',
    };

    const reply = generateBunonAiReply(trimmed, context);
    const aiMsg: ChatMessage = {
      id: `ai-${Date.now() + 1}`,
      sender: 'ai',
      text: reply.text,
      timestamp: 'Bunon AI · Live State',
    };

    setMessages((prev) => [...prev, userMsg, aiMsg]);
    setQuickPrompts(reply.suggestedPrompts);
    setInput('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const contextSummaryLabel =
    context.role === 'marketplace'
      ? `Marketplace · ${context.unsoldLots.length} lots · ${context.marketplacePartners.length} partners`
      : context.role === 'factory'
        ? `Factory View · ${context.subcontractorRecord.factoryName} · ${context.factoryRequests.length} req`
        : `${context.activeOrder.shortName} · Stage ${context.activeOrder.currentStage}/6`;

  return (
    <div className="fixed right-4 sm:right-6 bottom-6 z-40 flex flex-col items-end">
      {/* Expandable Side/Floating AI Chat Drawer */}
      {open && (
        <section
          aria-label="Bunon AI Coordinator Demo Chatbot"
          className="mb-3 w-[calc(100vw-2rem)] sm:w-[400px] max-h-[74vh] rounded-3xl bg-[#E5D9C3] text-[#242D1C] border-2 border-[#3F4D32] shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="bg-[#3F4D32] text-[#F5EFE4] px-4 py-3.5 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-[#B76E50] flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
                <Sparkles className="w-4 h-4 text-white" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="font-editorial text-base font-semibold text-[#F5EFE4] leading-tight">
                    Bunon AI Assistant
                  </h2>
                  <span className="rounded-md bg-[#E5D9C3] text-[#242D1C] px-1.5 py-0.5 text-[10px] font-bold">
                    Demo
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#F5EFE4]/80 truncate">
                  Live Context: {contextSummaryLabel}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close Bunon AI Assistant"
              className="rounded-lg p-1.5 text-[#F5EFE4]/80 hover:text-white hover:bg-[#2F3A25] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Live Context Strip */}
          <div className="bg-[#EFE6D5] border-b border-[#CBBBA0] px-4 py-2 flex items-center justify-between gap-2 text-[11px] text-[#242D1C]/80">
            <span className="inline-flex items-center gap-1.5 font-medium truncate">
              <ShieldCheck className="w-3.5 h-3.5 text-[#8A4B32] shrink-0" aria-hidden="true" />
              Synced with all {context.allOrders.length} orders, QC, ratings &amp; Marketplace
            </span>
          </div>

          {/* Messages List */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[220px] max-h-[360px]">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.sender === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed whitespace-pre-line font-bangla ${
                    msg.sender === 'user'
                      ? 'bg-[#B76E50] text-white rounded-br-sm'
                      : 'bg-[#EFE6D5] text-[#242D1C] border border-[#CBBBA0] rounded-bl-sm'
                  }`}
                >
                  {msg.text}
                </div>
                <span className="mt-1 px-1 text-[10px] text-[#242D1C]/60">
                  {msg.timestamp}
                </span>
              </div>
            ))}
            <div ref={endRef} />
          </div>

          {/* Quick Prompt Chips */}
          <div className="px-4 py-2.5 bg-[#EFE6D5]/80 border-t border-[#CBBBA0] space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#8A4B32]">
              Suggested Context Prompts
            </p>
            <div className="flex flex-wrap gap-1.5">
              {quickPrompts.slice(0, 3).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => sendMessage(prompt)}
                  className="rounded-lg bg-[#E5D9C3] hover:bg-[#B76E50] hover:text-white text-[#242D1C] border border-[#CBBBA0] px-2.5 py-1 text-[11px] font-medium transition-colors text-left cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          {/* Input Form */}
          <form
            onSubmit={handleSubmit}
            className="p-3 bg-[#E5D9C3] border-t border-[#CBBBA0] flex items-center gap-2"
          >
            <label htmlFor="bunon-ai-chat-input" className="sr-only">
              Ask Bunon AI Assistant
            </label>
            <input
              id="bunon-ai-chat-input"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about risks, counter-offers, lots..."
              className="flex-1 rounded-xl bg-white border border-[#CBBBA0] px-3.5 py-2.5 text-xs text-[#242D1C] placeholder:text-[#242D1C]/45 focus:border-[#B76E50] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!input.trim()}
              aria-label="Send message to Bunon AI"
              className="h-9 w-9 rounded-xl bg-[#B76E50] hover:bg-[#9A573C] disabled:opacity-45 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>
        </section>
      )}

      {/* Floating Side/Bottom-Right Trigger Button */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={open ? 'Close Bunon AI Chatbot' : 'Open Bunon AI Chatbot'}
        className="group inline-flex items-center gap-2.5 rounded-2xl bg-[#B76E50] hover:bg-[#9A573C] text-white border-2 border-[#E5D9C3] px-4 py-3 shadow-2xl transition-all duration-150 cursor-pointer"
      >
        <span className="relative flex h-7 w-7 items-center justify-center rounded-xl bg-[#242D1C]/25">
          {open ? (
            <X className="w-4 h-4 text-white" aria-hidden="true" />
          ) : (
            <MessageSquareText className="w-4 h-4 text-white" aria-hidden="true" />
          )}
        </span>
        <div className="text-left leading-tight">
          <span className="block text-xs font-bold text-white whitespace-nowrap">
            {open ? 'Hide Bunon AI' : 'Bunon AI Chat'}
          </span>
          <span className="block text-[10px] text-white/85 whitespace-nowrap">
            Live Order Context
          </span>
        </div>
      </button>
    </div>
  );
};
