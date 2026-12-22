// The only way the front end gets data: the Bunon API (FastAPI, ../api). Types come from api/openapi.json
// (`npm run gen:api`), so a changed API breaks `tsc --noEmit` here. No numbers are computed in the front end.
import type {components} from '../api/schema';

export type S = components['schemas'];

export const API_URL: string = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api';
export const STREAMLIT_BACKUP = 'https://buunon.streamlit.app/';
const SESSION_KEY = 'bunon.session';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// HTTP 202 (D41): the engine is still computing this answer in the background; ask again. Carries its progress.
export class ComputingError extends ApiError {
  constructor(public progress: S['Computing']) {
    super(202, `${progress.what}: ${progress.stage}`);
  }
}

let session: string | null = null;
let role: string | null = null;
let workspace: string | null = null;   // D47: a factory-owner account's open request (the exporter's workspace)

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function setRole(r: string | null) {
  role = r;
}

export function setWorkspace(w: string | null) {
  workspace = w;
}

export function currentSession(): string | null {
  if (session === null) session = store()?.getItem(SESSION_KEY) ?? null;
  return session;
}

export async function newSession(): Promise<S['SessionOut']> {
  const out = await call<S['SessionOut']>('POST', '/session', undefined, false);
  session = out.session_id;
  store()?.setItem(SESSION_KEY, session);
  return out;
}

export function forgetSession() {
  session = null;
  store()?.removeItem(SESSION_KEY);
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown, auth = true): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const sid = currentSession();
    if (sid) headers['X-Bunon-Session'] = sid;
    if (role) headers['X-Bunon-Role'] = role;
    if (workspace) headers['X-Bunon-Workspace'] = workspace;
  }
  let r: Response;
  try {
    // credentials: the sign-in cookie (HttpOnly; the page never reads it) goes with every call
    r = await fetch(API_URL + path, {method, headers, credentials: 'include', body: body === undefined ? undefined : JSON.stringify(body)});
  } catch {
    throw new ApiError(0, 'The engine cannot be reached.');
  }
  if (r.status === 202) throw new ComputingError((await r.json()) as S['Computing']);
  if (!r.ok) {
    let msg = r.statusText;
    try {
      const j = await r.json();
      msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail);
    } catch {
      /* not JSON */
    }
    throw new ApiError(r.status, msg);
  }
  return (await r.json()) as T;
}

const enc = encodeURIComponent;
const o = (id: string) => `/orders/${enc(id)}`;

export const api = {
  health: () => call<S['Health']>('GET', '/health', undefined, false),
  meta: () => call<S['Meta']>('GET', '/meta', undefined, false),
  demoEmail: () => call<S['Text']>('GET', '/demo/email', undefined, false),
  programme: () => call<S['ProgrammeOut']>('GET', '/programme', undefined, false),
  parseIntake: (text: string) => call<S['IntakeOut']>('POST', '/intake/parse', {text}),
  confirm: (b: S['ConfirmIn']) => call<S['OrderOut']>('POST', '/orders', b),
  // D47: accounts (cookie), the demo logins and reset, and the demo plans (no payment)
  me: () => call<S['MeOut']>('GET', '/me'),
  signUp: (b: S['SignUpIn']) => call<S['MeOut']>('POST', '/auth/signup', b, false),
  logIn: (b: S['LogInIn']) => call<S['MeOut']>('POST', '/auth/login', b, false),
  logOut: () => call<S['Ok']>('POST', '/auth/logout', undefined, false),
  factoryRequests: () => call<S['FactoryRequest'][]>('GET', '/me/factory-requests', undefined, false),
  demoLogins: () => call<S['DemoLogin'][]>('GET', '/demo/logins', undefined, false),
  jumpToDay12: () => call<S['OrderOut']>('POST', '/demo/jump'),
  resetDemo: () => call<S['Ok']>('POST', '/demo/reset'),
  plans: () => call<S['PlansOut']>('GET', '/plans', undefined, false),
  startTrial: (plan_id: string) => call<S['WorkspaceOut']>('POST', '/account/trial', {plan_id}),
  // D44: delivery orders read at intake (quote rule), then the code's cross-checks
  demoDocs: () => call<S['DemoDoc'][]>('GET', '/demo/docs', undefined, false),
  readDoc: (b: S['DocIn']) => call<S['DocJobOut']>('POST', '/intake/documents', b),
  docStatus: (job: string) => call<S['DocJobOut']>('GET', `/intake/documents/${enc(job)}`),
  checkDocs: (b: S['DocCheckIn']) => call<S['DocFinding'][]>('POST', '/intake/documents/check', b),
  orders: () => call<S['OrderOut'][]>('GET', '/orders'),
  order: (id: string) => call<S['OrderOut']>('GET', o(id)),
  timeline: (id: string) => call<S['Event'][]>('GET', `${o(id)}/timeline`),
  advance: (id: string, to: S['AdvanceIn']['to']) => call<S['OrderOut']>('POST', `${o(id)}/advance`, {to}),
  plan: (id: string) => call<S['PlanOut']>('GET', `${o(id)}/plan`),
  memo: (id: string) => call<S['Memo']>('GET', `${o(id)}/memo`),
  newEntrants: (id: string) => call<S['NewEntrant'][]>('GET', `${o(id)}/new-entrants`),
  decide: (id: string, b: S['DecisionIn']) => call<S['Ok']>('POST', `${o(id)}/decisions`, b),
  round: (id: string) => call<S['RoundOut']>('GET', `${o(id)}/round`),
  approveRound: (id: string) => call<S['Ok']>('POST', `${o(id)}/round/approve`),
  offers: (id: string) => call<S['OffersOut']>('GET', `${o(id)}/offers`),
  split: (id: string) => call<S['SplitOut']>('GET', `${o(id)}/split`),
  updates: (id: string) => call<S['UpdatesOut']>('GET', `${o(id)}/updates`),
  floorReport: (id: string, b: S['FloorReportIn']) => call<S['Ok']>('POST', `${o(id)}/floor-report`, b),
  forecast: (id: string) => call<S['ForecastOut']>('GET', `${o(id)}/forecast`),
  warning: (id: string) => call<S['WarningOut']>('GET', `${o(id)}/warning`),
  rescue: (id: string) => call<S['RescueOut']>('GET', `${o(id)}/rescue`),
  chooseRescue: (id: string, kind: string) => call<S['Ok']>('POST', `${o(id)}/rescue/choice`, {kind}),
  rescueMessages: (id: string) => call<S['RescueMsgsOut']>('GET', `${o(id)}/rescue/messages`),
  sendRescue: (id: string) => call<S['Ok']>('POST', `${o(id)}/rescue/messages/send`),
  attribution: (id: string) => call<S['AttributionOut']>('GET', `${o(id)}/attribution`),
  decideCause: (id: string, b: S['AttributionIn']) => call<S['Ok']>('POST', `${o(id)}/attribution`, b),
  qc: (id: string) => call<S['QcOut']>('GET', `${o(id)}/qc`),
  recordQc: (id: string, rows: S['QcRow'][]) => call<S['Ok']>('POST', `${o(id)}/qc`, {rows}),
  record: (id: string) => call<S['RecordOut']>('GET', `${o(id)}/record`),
  pay: (id: string) => call<S['Ok']>('POST', `${o(id)}/payments`),
  ratings: (id: string) => call<S['RatingsOut']>('GET', `${o(id)}/ratings`),
  rate: (id: string, b: S['RatingIn']) => call<S['Ok']>('POST', `${o(id)}/ratings`, b),
  replyRating: (id: string, b: S['RatingReplyIn']) => call<S['Ok']>('POST', `${o(id)}/ratings/reply`, b),
  ask: (id: string, question: string) => call<S['AskJobOut']>('POST', `${o(id)}/ask`, {question}),
  askStatus: (id: string, job: string) => call<S['AskJobOut']>('GET', `${o(id)}/ask/${enc(job)}`),
  maths: (id: string) => call<S['MathsOut']>('GET', `${o(id)}/maths`),
  // D43: photos of a register page or a fabric challan
  demoPhotos: () => call<S['DemoPhoto'][]>('GET', '/demo/photos', undefined, false),
  demoPhotoUrl: (name: string) => `${API_URL}/demo/photos/${enc(name)}`,
  readPhoto: (id: string, b: S['PhotoIn']) => call<S['PhotoJobOut']>('POST', `${o(id)}/photos`, b),
  photoStatus: (id: string, job: string) => call<S['PhotoJobOut']>('GET', `${o(id)}/photos/${enc(job)}`),
  registerUpdate: (id: string, b: S['RegisterIn']) => call<S['Ok']>('POST', `${o(id)}/register-update`, b),
  fabric: (id: string) => call<S['FabricOut']>('GET', `${o(id)}/fabric`),
  fabricReceipt: (id: string, b: S['ChallanIn']) => call<S['Ok']>('POST', `${o(id)}/fabric-receipts`, b),
  factories: (id?: string) => call<S['FactoriesOut']>('GET', `/factories${id ? `?order_id=${enc(id)}` : ''}`),
  profile: (fid: string) => call<S['ProfileOut']>('GET', `/factories/${enc(fid)}/profile`, undefined, false),
  inbox: (fid: string, id?: string) =>
    call<S['InboxMsg'][]>('GET', `/factory/${enc(fid)}/inbox${id ? `?order_id=${enc(id)}` : ''}`),
  factoryReply: (fid: string, b: S['FactoryReplyIn']) => call<S['Ok']>('POST', `/factory/${enc(fid)}/reply`, b),
  factoryUpdate: (fid: string, b: S['FactoryUpdateIn']) => call<S['Ok']>('POST', `/factory/${enc(fid)}/update`, b),
  // D49: after the split, each factory confirms its order (production waits for every confirmation)
  confirmations: (id: string) => call<S['OrderConfirmation'][]>('GET', `${o(id)}/confirmations`),
  factoryOrder: (fid: string, id: string) => call<S['OrderConfirmation'] | null>('GET', `/factory/${enc(fid)}/order?order_id=${enc(id)}`),
  answerOrder: (fid: string, b: S['OrderAnswerIn']) => call<S['Ok']>('POST', `/factory/${enc(fid)}/order`, b),
  factoryForm: (fid: string, id: string) => call<S['FactoryFormOut']>('GET', `/factory/${enc(fid)}/update-form?order_id=${enc(id)}`),
  factoryRecord: (fid: string) => call<S['FactoryRecordOut']>('GET', `/factory/${enc(fid)}/record`),
  sharing: (fid: string, share: boolean) =>
    call<S['Ok']>('POST', `/factory/${enc(fid)}/sharing`, {share_with_new_exporters: share}),
  dispute: (fid: string, b: S['DisputeIn']) => call<S['Ok']>('POST', `/factory/${enc(fid)}/dispute`, b),
};
