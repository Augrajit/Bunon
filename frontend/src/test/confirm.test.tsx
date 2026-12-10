// D49: after the split, each factory confirms its order in its app before production. The exporter's fabric step shows
// who is still waiting and holds "Next: day 12"; the factory's app shows "Order to confirm"; the role picker moves
// between the two sides. API answers are the fixtures (real responses), "@waiting" ones from before the confirmations.
import {beforeEach, describe, expect, it} from 'vitest';
import {fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import App from '../app/App';
import {Ctx, type AppState} from '../app/ui';
import {Fabric} from '../app/screens/Fabric';
import {forgetSession, type S} from '../app/api';
import {mock} from './setup';
import fixtures from './api_fixtures.json';

const F = fixtures as unknown as Record<string, unknown>;
const order = {...(F['POST /orders'] as S['OrderOut']), order_id: 'ORD-C-1', step: 'fabric_handover' as const, day: 2};
const ctx: AppState = {role: 'Merchandiser', setRole: () => {}, version: 0, refresh: () => {},
  exporterRoles: ['Merchandiser'], factoryRoles: ['Factory owner'], floorRole: 'Floor representative'};

beforeEach(() => { forgetSession(); localStorage.clear(); localStorage.setItem('bunon.session', '0'.repeat(32)); });

describe('order confirmations', () => {
  it('the fabric step lists the waiting factories and holds day 12 until they confirm', async () => {
    mock.overrides.push({match: /\/confirmations$/, status: 200, times: Infinity, body: F['GET /orders/{id}/confirmations@waiting']});
    render(<Ctx.Provider value={ctx}><Fabric order={order} /></Ctx.Provider>);
    const card = await screen.findByRole('region', {name: 'Orders sent to the factories'});
    expect(within(card).getAllByText('Waiting for the factory').length).toBe(2);
    expect(within(card).getByText(/S01, S02, S04, S05, S08, S10/)).toBeTruthy();
    expect(screen.getByText('Waiting for F0288 and F1558 to confirm the order.')).toBeTruthy();
    expect((screen.getByRole('button', {name: 'Next: day 12, the daily updates arrive'}) as HTMLButtonElement).disabled).toBe(true);
  });

  it('once both have confirmed, day 12 opens', async () => {
    render(<Ctx.Provider value={ctx}><Fabric order={order} /></Ctx.Provider>);
    const card = await screen.findByRole('region', {name: 'Orders sent to the factories'});
    expect(within(card).getAllByText(/Confirmed on day 2/).length).toBe(2);
    await waitFor(() => expect((screen.getByRole('button', {name: 'Next: day 12, the daily updates arrive'}) as HTMLButtonElement).disabled).toBe(false));
  });

  it('choosing Factory owner opens the factory app on the order to confirm, and confirming posts it', async () => {
    mock.stage = 'follow_up';
    mock.overrides.push(
      {match: /\/factory\/F\d{4}\/order\?/, method: 'GET', status: 200, times: Infinity, body: F['GET /factory/F1558/order@waiting']},
      {match: /\/confirmations$/, status: 200, times: Infinity, body: F['GET /orders/{id}/confirmations@waiting']});
    render(<App />);
    expect(await screen.findByRole('navigation', {name: 'Order steps'})).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Demo role'), {target: {value: 'Factory owner'}});
    expect(await screen.findByText("The factory's app")).toBeTruthy();
    const card = await screen.findByRole('region', {name: 'Order to confirm'});
    fireEvent.click(within(card).getByRole('button', {name: 'Confirm the order'}));
    await waitFor(() => {
      const c = mock.calls.find((x) => x.method === 'POST' && /\/factory\/F\d{4}\/order$/.test(x.path));
      expect(c?.body).toMatchObject({decision: 'confirm'});
      expect(c?.headers['X-Bunon-Role']).toBe('Factory owner');
    });
    // back to an exporter role: the exporter's screens again
    fireEvent.change(screen.getByLabelText('Demo role'), {target: {value: 'Merchandiser'}});
    expect(await screen.findByRole('navigation', {name: 'Order steps'})).toBeTruthy();
  });
});
