// D44: delivery orders read at intake. Every value shows its quote from the document; the code's cross-checks show both
// values side by side (S01's ".1 KG" against another style's "1 KG"); the confirmed styles go into the order. The API's
// own responses (cached readings of the anonymised demo orders) are replayed from the fixtures.
import {beforeEach, describe, expect, it} from 'vitest';
import {fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {Ctx, type AppState} from '../app/ui';
import {DeliveryOrders} from '../app/screens/DeliveryOrders';
import {forgetSession, type S} from '../app/api';
import {mock} from './setup';
import fixtures from './api_fixtures.json';

const F = fixtures as unknown as Record<string, unknown>;
const ctx: AppState = {role: 'Merchandiser', setRole: () => {}, version: 0, refresh: () => {},
  exporterRoles: ['Merchandiser'], factoryRoles: ['Factory owner'], floorRole: 'Floor representative'};
const NAMES = ['S01', 'S02', 'S06', 'S07'];

beforeEach(() => {
  forgetSession();
  localStorage.setItem('bunon.session', '0'.repeat(32));
});

describe('delivery orders at intake', () => {
  it('shows each value with its quote, flags S01\'s fabric rate with both quotes, and hands the styles over', async () => {
    mock.overrides.push(
      {match: /\/demo\/docs$/, status: 200, times: Infinity,
       body: (F['GET /demo/docs'] as S['DemoDoc'][]).filter((d) => NAMES.includes(d.style))},
      ...NAMES.map((n) => ({match: /\/intake\/documents$/, method: 'POST', status: 200, times: 1, body: F[`POST /intake/documents@${n}`]})),
      {match: /\/intake\/documents\/check$/, method: 'POST', status: 200, times: Infinity, body: F['POST /intake/documents/check']});
    let styles: S['StyleIn'][] | null = null;
    render(<Ctx.Provider value={ctx}><DeliveryOrders readingEnabled={false} canConfirm onStyles={(s) => { styles = s; }} /></Ctx.Provider>);
    expect(await screen.findByText(/Reading uploaded documents is not enabled on this server/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', {name: 'Read all 4 demo delivery orders'}));
    const finding = await screen.findByText(/Fabric rate for the 4\/6X range is far from the other styles/);
    const box = finding.closest('.msg') as HTMLElement;
    expect(within(box).getByText('0.1 kg/dzn')).toBeTruthy();
    expect(within(box).getByText('“.1 KG”')).toBeTruthy();
    expect(within(box).getByText('“1 KG”')).toBeTruthy();
    expect(screen.getAllByText(/Not stated on the delivery order: ship date/).length).toBe(4);
    // the reading's values carry their quotes (S01's quantity "1,920")
    expect(screen.getAllByText('“1,920”').length).toBeGreaterThan(0);
    const posts = mock.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/intake/documents'));
    expect(posts.map((c) => (c.body as S['DocIn']).demo)).toEqual(NAMES.map((n) => `${n}.txt`));
    fireEvent.click(screen.getByRole('button', {name: 'Use these 4 styles for the order'}));
    await waitFor(() => expect(styles?.map((s) => s.style_id)).toEqual(NAMES));
    expect(styles![0]).toMatchObject({style_id: 'S01', qty: 1920});
    expect(styles![0].rows!.reduce((a, r) => a + r.qty, 0)).toBe(1920);
  });
});
