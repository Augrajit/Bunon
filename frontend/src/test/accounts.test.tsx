// D47: accounts, the demo plans and the Marketplace page. Log in fills from the published demo logins; a factory-owner
// account sees only its own factory's side; the plans page is labelled demo with no payment and has no card fields;
// the Marketplace is one full page with filters. API answers are the fixtures (real responses) or account shapes.
import {beforeEach, describe, expect, it} from 'vitest';
import {fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import App from '../app/App';
import {Ctx, type AppState} from '../app/ui';
import {Pricing} from '../app/screens/Pricing';
import {forgetSession, type S} from '../app/api';
import {mock} from './setup';
import fixtures from './api_fixtures.json';

const F = fixtures as unknown as Record<string, unknown>;
const ctx = (over: Partial<AppState> = {}): AppState => ({role: 'Merchandiser', setRole: () => {}, version: 0, refresh: () => {},
  exporterRoles: ['Merchandiser'], factoryRoles: [], floorRole: 'Floor representative', account: null, workspace: null,
  reloadMe: () => {}, ...over});
const factoryMe: S['MeOut'] = {storage: 'local', workspace: null,
  account: {email: 'factory@demo.bunon.app', kind: 'factory_owner', factory_id: 'F1558', is_demo: true, roles: ['Factory owner']}};

beforeEach(() => { forgetSession(); localStorage.clear(); });

describe('log in', () => {
  it('lists the demo logins, fills the form and logs in with the cookie (no visitor id)', async () => {
    mock.overrides.push({match: /\/me$/, method: 'GET', status: 200, times: 1, body: {account: null, workspace: null, storage: 'local'}},
                        {match: /\/auth\/login$/, method: 'POST', status: 200, times: 1, body: factoryMe},
                        {match: /\/me\/factory-requests$/, status: 200, times: Infinity, body: []});
    render(<App />);
    fireEvent.click(await screen.findByRole('tab', {name: 'Log in'}));
    expect(await screen.findByText('factory@demo.bunon.app')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', {name: 'Use'})[2]);
    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('factory@demo.bunon.app');
    fireEvent.click(screen.getByRole('button', {name: 'Log in'}));
    expect(await screen.findByText('F1558: requests from exporters')).toBeTruthy();
    expect(await screen.findByText('No exporter has sent your factory a request yet.')).toBeTruthy();
    const login = mock.calls.find((c) => c.path.endsWith('/auth/login'))!;
    expect(login.body).toEqual({email: 'factory@demo.bunon.app', password: 'bunon-demo-2026'});
    expect(login.headers['X-Bunon-Session']).toBeUndefined();
    // a factory account: only the Factory view and only its own role
    const nav = screen.getByRole('navigation', {name: ''});
    expect(within(nav).getAllByRole('button').map((b) => b.textContent)).toEqual(['Factory']);
    expect([...(screen.getByLabelText('Demo role') as HTMLSelectElement).options].map((o) => o.value)).toEqual(['Factory owner']);
    expect(screen.getByRole('button', {name: 'Log out'})).toBeTruthy();
    expect(screen.queryByRole('button', {name: 'Reset demo'})).toBeNull();
  });
});

describe('plans (demo only)', () => {
  it('shows proposed prices, says no payment is taken, asks for no card, and starts a trial', async () => {
    let reloaded = false;
    render(<Ctx.Provider value={ctx({reloadMe: () => { reloaded = true; }})}><Pricing /></Ctx.Provider>);
    expect(await screen.findByText('Demo, no payment taken')).toBeTruthy();
    expect(screen.getAllByText(/a month, proposed/).length).toBe(3);
    expect(document.querySelectorAll('input').length).toBe(0);   // never a card field
    fireEvent.click(screen.getAllByRole('button', {name: /Start 14-day free trial/})[1]);
    await waitFor(() => expect(mock.calls.find((c) => c.path.endsWith('/account/trial'))?.body).toEqual({plan_id: 'growth'}));
    await waitFor(() => expect(reloaded).toBe(true));
  });
});

describe('the Marketplace page', () => {
  it('is one full page with the ranked table and filters', async () => {
    localStorage.setItem('bunon.session', '0'.repeat(32));
    localStorage.setItem('bunon.view', 'marketplace');
    mock.stage = 'negotiation';
    render(<App />);
    expect(await screen.findByRole('heading', {name: 'Marketplace'})).toBeTruthy();
    const table = await screen.findByRole('region', {name: 'Ranked factories'});
    const all = within(table).getAllByRole('row').length;
    expect(all).toBeGreaterThan(10);
    expect(table.closest('.grid2')).toBeNull();
    fireEvent.click(screen.getByLabelText(/New entrants only/));
    await waitFor(() => expect(within(table).getAllByRole('row').length).toBeLessThan(all));
  });
});
