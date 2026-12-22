// Test setup: a mocked API that replays real API responses (src/test/api_fixtures.json, written by
// tools/export_api_fixtures.py), so the front-end tests use the API's own output and never a hand-made number.
import {afterEach, beforeEach, vi} from 'vitest';
import {cleanup} from '@testing-library/react';
import fixtures from './api_fixtures.json';
import {forgetKept} from '../app/ui';

type Stage = 'intake' | 'negotiation' | 'follow_up' | 'gate_qc' | 'track_record';
export const mock: {stage: Stage; calls: {method: string; path: string; headers: Record<string, string>; body?: unknown}[];
  // answers that win over the fixtures, in order; `times` counts down (Infinity = always)
  overrides: {match: RegExp; method?: string; status: number; body: unknown; times: number}[]} = {stage: 'intake', calls: [], overrides: []};
const F = fixtures as unknown as Record<string, unknown>;

function ordersFor(stage: Stage): unknown {
  if (stage === 'intake') return [];
  if (stage === 'negotiation') return [F['POST /orders']];
  return F[`GET /orders@${stage}`];
}

export function respond(method: string, url: string): unknown {
  // the fixtures cover one factory's phone view (F1558); any factory id reads those
  const path = url.replace(/^\/api/, '').replace(/ORD-[^/?&]+/g, '{id}').replace(/\/factory\/F\d{4}\//, '/factory/F1558/');
  if (method === 'GET' && path === '/orders') return ordersFor(mock.stage);
  if (method === 'GET' && path === '/orders/{id}/rescue' && mock.stage !== 'follow_up') return F['GET /orders/{id}/rescue@chosen'];
  const key = `${method} ${path}`;
  if (key in F) return F[key];
  if (method === 'POST') return {ok: true, detail: 'done'};
  throw new Error(`no fixture for ${key}`);
}

beforeEach(() => {
  forgetKept();
  mock.stage = 'intake';
  mock.calls = [];
  mock.overrides = [];
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    mock.calls.push({method, path: url, headers: (init?.headers ?? {}) as Record<string, string>,
                     body: init?.body ? JSON.parse(String(init.body)) : undefined});
    const o = mock.overrides.find((x) => x.times > 0 && x.match.test(url) && (!x.method || x.method === method));
    if (o) {
      o.times -= 1;
      return new Response(JSON.stringify(o.body), {status: o.status, headers: {'Content-Type': 'application/json'}});
    }
    try {
      return new Response(JSON.stringify(respond(method, url)), {status: 200, headers: {'Content-Type': 'application/json'}});
    } catch (e) {
      return new Response(JSON.stringify({detail: String(e)}), {status: 409});
    }
  }));
  vi.stubGlobal('matchMedia', (q: string) => ({matches: false, media: q, addEventListener() {}, removeEventListener() {}}));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
