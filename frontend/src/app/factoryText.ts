// D52: the factory page's labels, buttons and form fields in English and Bangla. Written by the developer, not by AI at run
// time; the team checks the Bangla (FACTORY_BANGLA.md lists every pair). Messages keep the language they were written in,
// and figures stay in Western digits, as on the order papers.
import {useState} from 'react';

const en = {
  'title': "The factory's app",
  'lead': 'What a subcontract factory sees on its phone. Pick a factory; switch the demo role to a factory role to answer.',
  'owner.title': '{f}: requests from exporters',
  'owner.lead': "Every request an exporter sent your factory through Bunon. Answer it, post your daily update, and see your record. You see only your own requests, never the exporter's plan or other factories.",
  'owner.none': 'No exporter has sent your factory a request yet.',
  'owner.request': 'Request',
  'owner.exporter': 'Exporter',
  'none.order': 'No order yet. Enter as the exporter and confirm the demo order first.',
  'none.asked': 'No factory has been asked yet: approve the plan and send the sourcing round.',
  'loading': 'Loading…',
  'factory': 'Factory',
  'share.title': 'Your record for new exporters',
  'share.note': 'Exporters you work with always see their own orders with you. Sharing your record with exporters you have not worked with helps them trust you.',
  'share.unset': 'Not chosen yet', 'share.on': 'Shared', 'share.off': 'Not shared',
  'share.stop': 'Stop sharing', 'share.start': 'Share it',
  'order.title': 'Order to confirm',
  'order.done': 'You confirmed this order on day {d}. Production can start.',
  'order.issue': 'You raised an issue: “{t}”. The exporter sees it; confirm when it is settled.',
  'order.confirm': 'Confirm the order', 'order.raise': 'Raise an issue',
  'order.what': 'What is the issue?', 'order.send': 'Send to the exporter', 'cancel': 'Cancel',
  'role.answer': 'Switch to a factory role to answer.',
  'from.exporter': 'From the exporter', 'from.you': 'You', 'day': 'day {d}',
  'answer.title': 'Answer the request',
  'answer.accept': 'accept', 'answer.counter': 'counter', 'answer.reject': 'reject',
  'answer.pieces': 'Pieces you can make', 'late': 'Days late (0 if on time)', 'answer.message': 'Message', 'answer.send': 'Send answer',
  'update.title': 'Daily update for day {d}',
  'update.posted': "Today's update (day {d}) is posted. The next one is due tomorrow.",
  'update.planned': 'Your pieces on this order: {n}.',
  'update.last': 'Your last update (day {d}): {n} finished.', 'update.nolast': 'No update posted yet.',
  'update.done': 'Pieces finished so far', 'update.fewer': 'That is fewer than your last update ({n}). Check the count.',
  'update.present': 'Workers present', 'update.workers': 'Workers planned', 'update.why': 'Why late? (in your own words)', 'update.post': 'Post update',
  'record.title': '{f}: your record', 'record.asked': 'Orders asked on Bunon', 'record.ontime': 'On time (platform)', 'record.qc': 'QC pass (platform)',
  'record.past': 'Past jobs, shipped on time', 'record.estimate': 'Model estimate', 'record.noestimate': 'None before the first job',
  'record.of': '{k} of {n} on time', 'record.none': 'No record yet', 'synthetic': 'synthetic',
  'record.note': 'Record: past jobs shipped on the promised date (synthetic history). Model estimate: the chance of shipping within {d} spare days; it rests on our assumption that a basic plan succeeds {p} of the time. Platform figures are counted from this demo\'s rows (simulated factories). Past jobs are synthetic (seed 42).',
  'rate.title': 'Ratings after delivery (opinions, kept apart from the record)',
  'rate.none': 'No ratings yet.', 'rate.byexporter': 'The exporter rated {f}', 'rate.byfactory': '{f} rated the exporter',
  'rate.do': 'Rate the exporter', 'rate.of5': '{k} of 5', 'rate.comment': 'A comment (optional)', 'rate.save': 'Save rating',
  'rate.reply': 'Reply', 'rate.replyhint': 'Reply once, in your own words',
  'q.communication': 'Communication', 'q.kept_dates': 'Kept its word on dates', 'q.quality_as_promised': 'Quality as promised',
  'q.clear_orders': 'Clear orders', 'q.inputs_on_time': 'Inputs (fabric, trims) on time', 'q.paid_as_agreed': 'Paid as agreed',
};
export type TextKey = keyof typeof en;

const bn: Record<TextKey, string> = {
  'title': 'কারখানার অ্যাপ',
  'lead': 'সাব-কন্ট্রাক্ট কারখানা নিজের ফোনে যা দেখে। একটি কারখানা বেছে নিন; উত্তর দিতে ডেমো রোল বদলে কারখানার রোল নিন।',
  'owner.title': '{f}: এক্সপোর্টারদের অনুরোধ',
  'owner.lead': 'বুননের মাধ্যমে এক্সপোর্টাররা আপনার কারখানাকে যত অনুরোধ পাঠিয়েছেন, সব এখানে। উত্তর দিন, প্রতিদিনের আপডেট দিন, নিজের রেকর্ড দেখুন। আপনি শুধু নিজের অনুরোধ দেখেন; এক্সপোর্টারের পরিকল্পনা বা অন্য কারখানার তথ্য দেখেন না।',
  'owner.none': 'এখনও কোনো এক্সপোর্টার আপনার কারখানাকে অনুরোধ পাঠাননি।',
  'owner.request': 'অনুরোধ',
  'owner.exporter': 'এক্সপোর্টার',
  'none.order': 'এখনও কোনো অর্ডার নেই। আগে এক্সপোর্টার হিসেবে ঢুকে ডেমো অর্ডারটি নিশ্চিত করুন।',
  'none.asked': 'এখনও কোনো কারখানাকে অনুরোধ পাঠানো হয়নি: পরিকল্পনা অনুমোদন করে অনুরোধ পাঠান।',
  'loading': 'লোড হচ্ছে…',
  'factory': 'কারখানা',
  'share.title': 'নতুন এক্সপোর্টারদের জন্য আপনার রেকর্ড',
  'share.note': 'যাঁদের সঙ্গে কাজ করেন, তাঁরা আপনার সঙ্গে করা নিজেদের অর্ডার সবসময় দেখেন। যাঁদের সঙ্গে আগে কাজ হয়নি, তাঁদের রেকর্ড দেখালে আপনার ওপর আস্থা বাড়ে।',
  'share.unset': 'এখনও বেছে নেননি', 'share.on': 'শেয়ার করা আছে', 'share.off': 'শেয়ার করা নেই',
  'share.stop': 'শেয়ার বন্ধ করুন', 'share.start': 'শেয়ার করুন',
  'order.title': 'যে অর্ডার নিশ্চিত করতে হবে',
  'order.done': 'আপনি {d} নম্বর দিনে এই অর্ডার নিশ্চিত করেছেন। উৎপাদন শুরু করা যাবে।',
  'order.issue': 'আপনি একটি সমস্যা জানিয়েছেন: “{t}”। এক্সপোর্টার এটি দেখছেন; মিটে গেলে অর্ডার নিশ্চিত করুন।',
  'order.confirm': 'অর্ডার নিশ্চিত করুন', 'order.raise': 'সমস্যা জানান',
  'order.what': 'সমস্যাটি কী?', 'order.send': 'এক্সপোর্টারকে পাঠান', 'cancel': 'বাতিল',
  'role.answer': 'উত্তর দিতে কারখানার রোল বেছে নিন।',
  'from.exporter': 'এক্সপোর্টারের বার্তা', 'from.you': 'আপনি', 'day': 'দিন {d}',
  'answer.title': 'অনুরোধের উত্তর দিন',
  'answer.accept': 'রাজি', 'answer.counter': 'পাল্টা প্রস্তাব', 'answer.reject': 'রাজি নই',
  'answer.pieces': 'কত পিস করতে পারবেন', 'late': 'কত দিন দেরি (সময়মতো হলে 0)', 'answer.message': 'বার্তা', 'answer.send': 'উত্তর পাঠান',
  'update.title': 'দিন {d}-এর আপডেট',
  'update.posted': 'আজকের আপডেট (দিন {d}) দেওয়া হয়েছে। পরেরটি আগামীকাল দিতে হবে।',
  'update.planned': 'এই অর্ডারে আপনার পিস: {n}।',
  'update.last': 'আপনার শেষ আপডেট (দিন {d}): {n} পিস শেষ।', 'update.nolast': 'এখনও কোনো আপডেট দেওয়া হয়নি।',
  'update.done': 'এ পর্যন্ত কত পিস শেষ', 'update.fewer': 'এটি আপনার শেষ আপডেটের ({n}) চেয়ে কম। আবার গুনে দেখুন।',
  'update.present': 'উপস্থিত কর্মী', 'update.workers': 'নির্ধারিত কর্মী', 'update.why': 'দেরি কেন? (নিজের ভাষায় লিখুন)', 'update.post': 'আপডেট দিন',
  'record.title': '{f}: আপনার রেকর্ড', 'record.asked': 'বুননে পাওয়া অর্ডারের অনুরোধ', 'record.ontime': 'সময়মতো (প্ল্যাটফর্ম)', 'record.qc': 'QC পাস (প্ল্যাটফর্ম)',
  'record.past': 'আগের কাজ, সময়মতো পাঠানো', 'record.estimate': 'মডেলের অনুমান', 'record.noestimate': 'প্রথম কাজের আগে নেই',
  'record.of': '{n}টির মধ্যে {k}টি সময়মতো', 'record.none': 'এখনও রেকর্ড নেই', 'synthetic': 'কৃত্রিম তথ্য',
  'record.note': 'রেকর্ড: আগের যত কাজ কথা দেওয়া তারিখে পাঠানো হয়েছে (কৃত্রিম ইতিহাস)। মডেলের অনুমান: বাড়তি {d} দিনের মধ্যে পাঠানোর সম্ভাবনা; আমরা ধরে নিয়েছি সাধারণ পরিকল্পনা {p} ক্ষেত্রে সফল হয়। প্ল্যাটফর্মের সংখ্যা এই ডেমোর তথ্য থেকে গোনা (সিমুলেটেড কারখানা)। আগের কাজের তথ্য কৃত্রিম (seed 42)।',
  'rate.title': 'ডেলিভারির পরে রেটিং (মতামত, রেকর্ড থেকে আলাদা)',
  'rate.none': 'এখনও কোনো রেটিং নেই।', 'rate.byexporter': 'এক্সপোর্টার {f}-কে রেটিং দিয়েছেন', 'rate.byfactory': '{f} এক্সপোর্টারকে রেটিং দিয়েছে',
  'rate.do': 'এক্সপোর্টারকে রেটিং দিন', 'rate.of5': '5-এ {k}', 'rate.comment': 'মন্তব্য (ইচ্ছা হলে)', 'rate.save': 'রেটিং সেভ করুন',
  'rate.reply': 'উত্তর', 'rate.replyhint': 'একবারই উত্তর দেওয়া যাবে, নিজের ভাষায় লিখুন',
  'q.communication': 'যোগাযোগ', 'q.kept_dates': 'তারিখের কথা রেখেছে', 'q.quality_as_promised': 'কথামতো মান',
  'q.clear_orders': 'অর্ডার স্পষ্ট ছিল', 'q.inputs_on_time': 'কাপড় ও ট্রিমস সময়মতো', 'q.paid_as_agreed': 'কথামতো টাকা দিয়েছে',
};

export type Lang = 'en' | 'bn';
export type T = (k: TextKey, v?: Record<string, string | number>) => string;
export const texts = {en, bn};
export const translate = (lang: Lang): T => (k, v = {}) => texts[lang][k].replace(/\{(\w+)\}/g, (m, x: string) => (x in v ? String(v[x]) : m));

const KEY = 'bunon.factoryLang';
export function useLang(): [Lang, (l: Lang) => void, T] {
  const [lang, set] = useState<Lang>(() => { try { return localStorage.getItem(KEY) === 'bn' ? 'bn' : 'en'; } catch { return 'en'; } });
  return [lang, (l) => { set(l); try { localStorage.setItem(KEY, l); } catch { /* storage blocked */ } }, translate(lang)];
}
