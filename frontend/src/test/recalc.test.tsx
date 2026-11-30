// D41: never show stale numbers. When the order's inputs change, the screen drops the old numbers at once, shows
// "Recalculating" with the engine's progress while the API answers 202, and shows the new numbers when they are ready;
// past the time limit it shows an error with a Retry button. Also: "Ask Bunon" shows its steps and a clear message
// when a question is too slow for the server.
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {Ctx, timing, type AppState} from '../app/ui';
import {Negotiation} from '../app/screens/Negotiation';
import {Chat, chatTiming} from '../app/screens/Chat';
import {forgetSession, type S} from '../app/api';
import {mock} from './setup';
import fixtures from './api_fixtures.json';

const base = (fixtures as unknown as Record<string, S['OrderOut']>)['POST /orders'];
const orderA = {...base, order_id: 'ORD-A-1'};
const orderB = {...base, order_id: 'ORD-B-2', subcontract_qty: 15_000};
const computing = (fraction: number): S['Computing'] => ({status: 'computing', what: 'Computing the plans',
  stage: 'comparing the naive plan, the naive plan with an over-cut, and Bunon\'s plan', fraction, elapsed_s: 4});
const ctx: AppState = {role: 'Merchandiser', setRole: () => {}, version: 0, refresh: () => {},
  exporterRoles: ['Merchandiser'], factoryRoles: ['Factory owner'], floorRole: 'Floor representative'};
const saved = {...timing};

beforeEach(() => {
  forgetSession();
  localStorage.setItem('bunon.session', '0'.repeat(32));
  timing.POLL_MS = 20;
  chatTiming.POLL_MS = 20;
});
afterEach(() => { Object.assign(timing, saved); });

describe('changed inputs', () => {
  it('drops the old numbers at once, shows recalculating with progress, then the new numbers', async () => {
    const view = render(<Ctx.Provider value={ctx}><Negotiation order={orderA} /></Ctx.Provider>);
    expect(await screen.findByText('92.1%')).toBeTruthy();
    mock.overrides.push({match: /ORD-B-2\/plan$/, status: 202, body: computing(0.05), times: 1},
                        {match: /ORD-B-2\/plan$/, status: 202, body: computing(0.3), times: 1});
    view.rerender(<Ctx.Provider value={ctx}><Negotiation order={orderB} /></Ctx.Provider>);
    expect(screen.queryByText('92.1%')).toBeNull();  // never the previous order's numbers
    expect(await screen.findByText(/Recalculating:/)).toBeTruthy();
    expect(screen.getByText(/comparing the naive plan/)).toBeTruthy();
    expect(await screen.findByText('92.1%')).toBeTruthy();  // the new answer (the fixture), after the 202s
    expect(screen.queryByText(/Recalculating:/)).toBeNull();
  });

  it('gives up with an error and a Retry button, and Retry loads it', async () => {
    timing.LOAD_TIMEOUT_MS = 80;
    const always = {match: /ORD-B-2\/plan$/, status: 202, body: computing(0.1), times: Infinity};
    mock.overrides.push(always);
    render(<Ctx.Provider value={ctx}><Negotiation order={orderB} /></Ctx.Provider>);
    expect(await screen.findByText(/Still not ready after/)).toBeTruthy();
    always.times = 0;
    fireEvent.click(screen.getByRole('button', {name: 'Retry'}));
    expect(await screen.findByText('92.1%')).toBeTruthy();
  });
});

describe('Ask Bunon on a slow server', () => {
  it('shows each step as it runs and a clear message past the time limit', async () => {
    const job = (status: S['AskJobOut']['status'], steps: S['AskStep'][], message: string | null = null): S['AskJobOut'] => ({
      job_id: 'j1', status, question: 'What if F0288 could only make half of its styles?', elapsed_s: 5, limit_s: 60,
      steps, answer: null, message});
    const prep: S['AskStep'] = {kind: 'prepare', name: 'plans', args: {}, ok: true, done: true};
    const solving: S['AskStep'] = {kind: 'tool', name: 'solve_plan', args: {exclude_factories: ['F0288']}, ok: true, done: false};
    mock.overrides.push({match: /\/ask$/, method: 'POST', status: 200, body: job('running', [prep]), times: 1},
                        {match: /\/ask\/j1$/, status: 200, body: job('running', [prep, solving]), times: 1},
                        {match: /\/ask\/j1$/, status: 200, body: job('timeout', [prep, solving],
                          'This question is taking longer than 60 s: too slow on this server\'s small CPU share.'), times: 1});
    render(<Ctx.Provider value={ctx}><Chat orderId="ORD-A-1" /></Ctx.Provider>);
    fireEvent.click(screen.getByRole('button', {name: 'Ask Bunon'}));
    fireEvent.change(screen.getByLabelText('Your question'), {target: {value: 'What if F0288 could only make half of its styles?'}});
    fireEvent.click(screen.getByRole('button', {name: 'Ask'}));
    expect(await screen.findByText(/Solving a new plan/)).toBeTruthy();
    expect(await screen.findByText(/too slow on this server/)).toBeTruthy();
    // after the time limit the visitor can move on: the examples (instant) are clickable again
    await waitFor(() => expect((screen.getByRole('button', {name: /nationwide hartal/}) as HTMLButtonElement).disabled).toBe(false));
  });
});
