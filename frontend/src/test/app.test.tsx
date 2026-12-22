// Front-end smoke tests per screen, against the mocked API (real API responses, src/test/setup.ts). They check that each
// screen shows the API's numbers formatted, that actions call the API with the role header, and that the prototype's
// invented data and calculation modules are gone.
import {readdirSync, readFileSync, existsSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import App from '../app/App';
import {forgetSession} from '../app/api';
import {mock} from './setup';

function enter(stage: typeof mock.stage) {
  forgetSession();
  localStorage.setItem('bunon.session', '0'.repeat(32));
  mock.stage = stage;
  return render(<App />);
}

describe('login and intake', () => {
  it('enters the demo, reads the email under the quote rule and offers to confirm', async () => {
    forgetSession();
    render(<App />);
    expect(await screen.findByRole('img', {name: /AI-generated/})).toBeTruthy();  // the login photo, labelled
    expect(screen.getAllByLabelText('বুনন Bunon').length).toBeGreaterThan(0);  // the logo slot (text until the file exists)
    fireEvent.click(await screen.findByRole('button', {name: 'Enter as the exporter'}));
    expect(await screen.findByText('A new order from the buyer')).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText('Buyer email') as HTMLTextAreaElement).value).toContain('16,800'));
    fireEvent.click(screen.getByRole('button', {name: 'Read the email'}));
    expect(await screen.findByText('What the email says')).toBeTruthy();
    expect(screen.getAllByText('Found').length).toBeGreaterThan(3);
    expect(await screen.findByText(/Attached delivery orders: 10 styles, 16,800 pieces/)).toBeTruthy();
    expect(screen.getByRole('button', {name: 'Confirm order'})).toBeTruthy();
    expect(mock.calls.some((c) => c.method === 'POST' && c.path.endsWith('/session'))).toBe(true);
  });
});

describe('the exporter steps', () => {
  it('negotiation shows the plan from the engine and approves with the role header', async () => {
    enter('negotiation');
    expect(await screen.findByText('92.1%')).toBeTruthy();
    expect(screen.getByText('৳ 1,765,173')).toBeTruthy();
    expect(screen.getByText('Basic plan: 90.0%')).toBeTruthy();
    expect(screen.getByText('৳ 233,571')).toBeTruthy();
    expect(screen.getByText('Basic plan: ৳ 459,502')).toBeTruthy();
    expect(screen.getByText('Basic plan: ৳ 1,618,480')).toBeTruthy();
    expect(await screen.findByText(/New entrant: F0882/)).toBeTruthy();
    expect(screen.getAllByText(/AI, cached answer|Written by code/).length).toBeGreaterThan(0);  // the memo's source
    fireEvent.click(screen.getByRole('button', {name: 'Approve the plan'}));
    await waitFor(() => {
      const c = mock.calls.find((x) => x.method === 'POST' && x.path.endsWith('/decisions'));
      expect(c?.body).toEqual({step: 'plan', decision: 'approved'});
      expect(c?.headers['X-Bunon-Role']).toBe('Merchandiser');
    });
  });

  it('follow-up shows the forecast, the flagged floor count, the brief without numbers and the rescue costs', async () => {
    enter('follow_up');
    expect(await screen.findByText(/F1558 is heading for 1,920 pieces short/)).toBeTruthy();
    expect(screen.getByText(/1,600 of 6,720 pieces done/)).toBeTruthy();
    expect(await screen.findByText(/Counts differ at F1558 by 11%/)).toBeTruthy();
    const brief = await screen.findByRole('region', {name: 'What it means'});
    const decision = brief.querySelector('.decision')!.textContent!;
    expect(decision.replace(/F\d{4}/g, '')).not.toMatch(/\d/);
    const rescue = await screen.findByRole('region', {name: 'Rescue options'});
    expect(within(rescue).getByText('91.8%')).toBeTruthy();
    expect(within(rescue).getByText('৳ 31,376')).toBeTruthy();
    expect(within(rescue).getByText('S07, S09 to F2829 (+3,300 pcs)')).toBeTruthy();
    expect((within(rescue).getByLabelText('Move part of a running style') as HTMLInputElement).disabled).toBe(true);
  });

  it('gate QC lets only the quality inspector record', async () => {
    enter('gate_qc');
    expect(await screen.findByText('The goods arrive for inspection')).toBeTruthy();
    expect(((await screen.findByRole('button', {name: 'Record QC'})) as HTMLButtonElement).disabled).toBe(true);
    expect(await screen.findByLabelText('Received from F2829')).toBeTruthy();
  });

  it('the record shows the rescue factory, payments, and ratings apart from the record', async () => {
    enter('track_record');
    const rec = await screen.findByRole('region', {name: 'Verified record per factory'});
    expect(within(rec).getByText('F2829')).toBeTruthy();
    expect(within(rec).getByText('took rescue work')).toBeTruthy();
    expect(await screen.findByText('৳ 512,564')).toBeTruthy();
    const ratings = await screen.findByRole('region', {name: 'Ratings after delivery (opinions, kept apart from the record)'});
    expect(within(ratings).getAllByText('simulated · written by the developer').length).toBe(3);
    expect(within(ratings).getByText('Rate F0288')).toBeTruthy();
  });
});

describe('the other views', () => {
  it('factory phone view, marketplace and maths render from the API', async () => {
    enter('track_record');
    await screen.findByText('The record from this order');
    fireEvent.click(screen.getByRole('button', {name: 'Factory'}));
    expect(await screen.findByText("The factory's app")).toBeTruthy();
    expect(await screen.findByText('Your record for new exporters')).toBeTruthy();
    // D46: the daily-update form starts from the factory's own last update (the API's answer)
    expect(await screen.findByText(/Your last update \(day 12\): 1,800 finished/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name: 'Marketplace'}));
    expect(await screen.findByText(/Ranked by capacity/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name: 'Show the maths'}));
    expect(await screen.findByText("Bunon's plan")).toBeTruthy();
    expect(screen.getAllByText('92.1%').length).toBeGreaterThan(0);
  });
});

describe('no invented data', () => {
  const src = join(__dirname, '..');
  const files = (d: string): string[] => readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
  it("the prototype's demo data and calculation modules are gone and nothing imports them", () => {
    expect(existsSync(join(src, 'data', 'demoData.ts'))).toBe(false);
    expect(existsSync(join(src, 'logic'))).toBe(false);
    for (const f of files(join(src, 'app'))) {
      const t = readFileSync(f, 'utf-8');
      expect(t).not.toMatch(/demoData|\/logic\/|Synergy|@google\/genai/);
    }
  });
});
