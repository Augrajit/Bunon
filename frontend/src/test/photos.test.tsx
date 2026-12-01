// D43: photo reading. Without a paid AI key the server says so and the same form is typed by hand; with a reading, the
// photo sits beside every field, the AI's own estimate and the code's checks are shown, unsure or flagged fields are
// highlighted, and nothing is saved until the person confirms.
import type {ReactElement} from 'react';
import {beforeEach, describe, expect, it} from 'vitest';
import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {Ctx, type AppState} from '../app/ui';
import {PhotoReader} from '../app/screens/PhotoReader';
import {Fabric} from '../app/screens/Fabric';
import {forgetSession, type S} from '../app/api';
import {mock} from './setup';
import fixtures from './api_fixtures.json';

const order = {...(fixtures as unknown as Record<string, S['OrderOut']>)['POST /orders'], order_id: 'ORD-P-1', step: 'fabric_handover' as const};
const ctx: AppState = {role: 'Merchandiser', setRole: () => {}, version: 0, refresh: () => {},
  exporterRoles: ['Merchandiser'], factoryRoles: ['Factory owner'], floorRole: 'Floor representative'};
const wrap = (el: ReactElement) => <Ctx.Provider value={ctx}>{el}</Ctx.Provider>;
const pf = (name: string, label: string, kind: S['PhotoField']['kind'], value: S['PhotoField']['value'], written: string,
  est: 'low' | 'medium' | 'high', checks: string[] = []): S['PhotoField'] =>
  ({name, label, kind, value, as_written: written, ai_estimate: est, checks, blocking: false, attention: est === 'low' || checks.length > 0});

beforeEach(() => {
  forgetSession();
  localStorage.setItem('bunon.session', '0'.repeat(32));
});

describe('without a paid AI key', () => {
  it('says photo reading is not enabled, and the challan is typed and saved', async () => {
    render(wrap(<Fabric order={order} />));
    expect(await screen.findByText(/Photo reading not enabled on this server/)).toBeTruthy();
    expect((screen.getByText(/Upload a photo of a fabric challan/).querySelector('input') as HTMLInputElement).disabled).toBe(true);
    expect(await screen.findByText('S01')).toBeTruthy();  // the booking table, from the API
    fireEvent.click(screen.getByRole('button', {name: 'Type it instead'}));
    fireEvent.change(screen.getByLabelText('Date'), {target: {value: '2027-01-04'}});
    fireEvent.change(screen.getByLabelText('Line 1 style'), {target: {value: 'S03'}});
    fireEvent.change(screen.getByLabelText('Line 1 kg'), {target: {value: '150.5'}});
    fireEvent.click(screen.getByRole('button', {name: 'Confirm and save'}));
    await waitFor(() => {
      const c = mock.calls.find((x) => x.method === 'POST' && x.path.endsWith('/fabric-receipts'));
      expect(c?.body).toMatchObject({date: '2027-01-04', rows: [{style: 'S03', kg: 150.5}], photo_sha256: null});
    });
  });
});

describe('with a reading', () => {
  it('shows the photo beside the fields, the AI\'s own estimate and the checks, and saves only on confirm', async () => {
    const job: S['PhotoJobOut'] = {job_id: 'p1', status: 'done', kind: 'register', sha256: 'ab'.repeat(32), elapsed_s: 4,
      limit_s: 60, source: 'cache', message: null, rows: [], fields: [
        pf('date', 'Date', 'date', '2027-01-15', '15/01/27', 'high'),
        pf('factory_name', 'Factory (as written)', 'text', 'Rupali Knit', 'Rupali Knit', 'high'),
        pf('line', 'Line', 'text', 'L-3', 'L-3', 'high'),
        pf('workers_present', 'Workers present', 'int', 42, '42 jon', 'medium'),
        pf('workers_planned', 'Workers planned', 'int', 60, '60', 'high'),
        pf('pieces_done', 'Pieces done so far', 'int', 1800, '১৮০০', 'low', ['the rows add up to 1,750, not 1,800']),
        pf('notes', 'Notes', 'text', 'operator kom', 'operator kom', 'high')]};
    mock.overrides.push({match: /\/photos$/, method: 'POST', status: 200, body: job, times: 1},
                        {match: /\/demo\/photos$/, status: 200, times: 1,
                         body: [{name: 'reg1.jpg', kind: 'register', factory_id: 'F1558', label: 'F1558 register, 15 Jan', simulated: true}]});
    render(wrap(<PhotoReader orderId="ORD-P-1" kind="register" factories={['F0288', 'F1558']} readingEnabled />));
    fireEvent.change(await screen.findByLabelText('Demo photo'), {target: {value: 'reg1.jpg'}});
    expect(await screen.findByAltText(/Photo of a production register page/)).toBeTruthy();
    expect((screen.getByLabelText('Pieces done so far') as HTMLInputElement).value).toBe('1800');
    expect(screen.getByText("AI's own estimate: low")).toBeTruthy();
    expect(screen.getByText(/Check: the rows add up to 1,750/)).toBeTruthy();
    expect(screen.getByLabelText('Pieces done so far').closest('.attention')).toBeTruthy();
    expect(screen.getByLabelText('Workers planned').closest('.attention')).toBeNull();
    expect(mock.calls.some((c) => c.path.endsWith('/register-update'))).toBe(false);  // nothing saved yet
    fireEvent.change(screen.getByLabelText('Pieces done so far'), {target: {value: '1750'}});  // the person corrects
    fireEvent.click(screen.getByRole('button', {name: 'Confirm and save'}));
    await waitFor(() => {
      const c = mock.calls.find((x) => x.method === 'POST' && x.path.endsWith('/register-update'));
      expect(c?.body).toMatchObject({factory_id: 'F1558', date: '2027-01-15', pieces_done: 1750, workers_present: 42,
                                     photo_sha256: 'ab'.repeat(32)});
    });
  });
});
