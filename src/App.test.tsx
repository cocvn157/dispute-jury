import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App';

describe('DisputeJury Archival Court Workbench UI', () => {
  it('renders initial seeded court with SVG Schelling diagram and 0 ugnot discrepancy', () => {
    render(<App />);
    expect(screen.getByText('DisputeJury')).toBeInTheDocument();
    expect(screen.getByTestId('schelling-diagram')).toBeInTheDocument();
    expect(screen.getByTestId('conservation-discrepancy')).toHaveTextContent(
      '0 ugnot discrepancy',
    );
    expect(screen.getByTestId('active-docket-stamp')).toHaveTextContent('Docket #2');
    expect(screen.getByTestId('active-docket-stamp')).toHaveTextContent('COMMIT');
  });

  it('executes complete SHA-256 Commit -> Advance -> Wrong-Salt Guard -> Reveal -> Finalize -> CEI Claim flow', () => {
    render(<App />);

    // Case #2 starts with Seat #1 pre-sealed, Seat #2 selected. Seal Seat #2 (CLAIMANT)
    fireEvent.click(screen.getByTestId('seal-commit-btn'));
    expect(screen.getByTestId('feedback-banner')).toHaveTextContent('Sealed SHA-256 commit');

    // Auto-advanced to Seat #3 -> seal Seat #3 (RESPONDENT dissent!)
    fireEvent.click(screen.getByTestId('seal-commit-btn'));
    expect(screen.getByTestId('feedback-banner')).toHaveTextContent('Sealed SHA-256 commit');

    // Advance into REVEAL window
    fireEvent.click(screen.getByTestId('jump-reveal-btn'));
    expect(screen.getByTestId('active-docket-stamp')).toHaveTextContent('REVEAL');

    // Select Seat #1 and test wrong-salt tampering rejection first!
    fireEvent.click(screen.getByTestId('seat-row-0'));
    fireEvent.click(screen.getByTestId('tamper-salt-btn'));
    fireEvent.click(screen.getByTestId('reveal-ballot-btn'));
    expect(screen.getByTestId('feedback-banner')).toHaveTextContent(
      'reveal preimage does not match sealed commit hash',
    );

    // Re-select Seat #1 to restore stored secret salt and reveal honestly
    fireEvent.click(screen.getByTestId('seat-row-1'));
    fireEvent.click(screen.getByTestId('seat-row-0'));
    fireEvent.click(screen.getByTestId('reveal-ballot-btn'));
    expect(screen.getByTestId('feedback-banner')).toHaveTextContent('Revealed CLAIMANT');

    // Reveal Seat #2 (CLAIMANT)
    fireEvent.click(screen.getByTestId('reveal-ballot-btn'));
    expect(screen.getByTestId('feedback-banner')).toHaveTextContent('Revealed CLAIMANT');

    // Reveal Seat #3 (RESPONDENT dissent)
    fireEvent.click(screen.getByTestId('reveal-ballot-btn'));
    expect(screen.getByTestId('active-docket-stamp')).toHaveTextContent('READY_FINALIZE');

    // Finalize Case #2 -> 2-1 CLAIMANT verdict, 200,000 ugnot slashed from dissenter
    fireEvent.click(screen.getByTestId('finalize-case-btn'));
    expect(screen.getByTestId('settlement-summary')).toHaveTextContent('CLAIMANT');
    expect(screen.getByTestId('settlement-summary')).toHaveTextContent('200,000 ugnot');
    expect(screen.getByTestId('conservation-discrepancy')).toHaveTextContent(
      '0 ugnot discrepancy',
    );

    // Execute CEI Claim() on first quick-claim button
    const claimButtons = within(screen.getByTestId('settlement-summary')).getAllByRole('button');
    fireEvent.click(claimButtons[0]);
    expect(screen.getByTestId('feedback-banner')).toHaveTextContent('CEI Claim() transferred');
    expect(screen.getByTestId('conservation-discrepancy')).toHaveTextContent(
      '0 ugnot discrepancy',
    );
  });

  it('escalates finalized Case #1 from 3-juror panel to fresh 5-juror appeal court', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('docket-card-1'));
    expect(screen.getByTestId('active-docket-stamp')).toHaveTextContent('Docket #1');
    fireEvent.click(screen.getByTestId('appeal-case-btn'));
    expect(screen.getByTestId('active-docket-stamp')).toHaveTextContent('Docket #3');
    expect(screen.getByTestId('active-docket-stamp')).toHaveTextContent('Round 2');
    expect(screen.getByTestId('svg-seat-4')).toBeInTheDocument();
  });

  it('switches cleanly across all 5 bottom inspector tabs (Jurors, Gnoweb Render, Safety 6/6, Audit, CLI)', () => {
    render(<App />);
    expect(screen.getByTestId('jurors-table')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('tab-render'));
    expect(screen.getByTestId('gnoweb-render-view')).toHaveTextContent(
      'DisputeJury — Schelling-Point Commit-Reveal Arbitration Court',
    );

    fireEvent.click(screen.getByTestId('tab-safety'));
    const safetyLab = screen.getByTestId('safety-lab');
    expect(within(safetyLab).getAllByText('Blocked')).toHaveLength(6);

    fireEvent.click(screen.getByTestId('tab-audit'));
    expect(screen.getByTestId('audit-table')).toHaveTextContent('CASE_FINALIZED');

    fireEvent.click(screen.getByTestId('tab-cli'));
    expect(screen.getByTestId('cli-panel')).toHaveTextContent('gnokey maketx addpkg');
  });

  it('opens a new 5-juror arbitration docket from the Filing Desk', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('open-case-submit-btn'));
    expect(screen.getByTestId('active-docket-stamp')).toHaveTextContent('Docket #3');
    expect(screen.getByTestId('svg-seat-4')).toBeInTheDocument();
    expect(screen.getByTestId('conservation-discrepancy')).toHaveTextContent(
      '0 ugnot discrepancy',
    );
  });
});

describe('DisputeJury Workbench Controls & Guard Feedback', () => {
  it('advances block height via +5 and +10 header controls and resets cleanly', () => {
    render(<App />);
    expect(screen.getByTestId('block-height-pill')).toHaveTextContent('Block #1012');
    fireEvent.click(screen.getByTestId('advance-5-btn'));
    expect(screen.getByTestId('block-height-pill')).toHaveTextContent('Block #1017');
    fireEvent.click(screen.getByTestId('advance-10-btn'));
    expect(screen.getByTestId('block-height-pill')).toHaveTextContent('Block #1027');
    fireEvent.click(screen.getByRole('button', { name: /Reset/i }));
    expect(screen.getByTestId('block-height-pill')).toHaveTextContent('Block #1012');
  });

  it('updates live SHA-256 commit digest preview as choice or salt changes', () => {
    render(<App />);
    const before = screen.getByTestId('commit-hash-preview').textContent;
    fireEvent.change(screen.getByTestId('commit-salt-input'), {
      target: { value: 'custom-jury-salt-99' },
    });
    const after = screen.getByTestId('commit-hash-preview').textContent;
    expect(after).not.toBe(before);
    expect(after).toMatch(/^[0-9a-f]{64}$/);
  });

  it('allows switching between Gnoweb Render routes and GetStatsJSON view', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('tab-render'));
    fireEvent.click(screen.getByRole('button', { name: 'Render("safety")' }));
    expect(screen.getByTestId('gnoweb-render-view')).toHaveTextContent(
      'Strict 5-Bucket Conservation',
    );
    fireEvent.click(screen.getByRole('button', { name: 'GetStatsJSON()' }));
    expect(screen.getByTestId('gnoweb-render-view')).toHaveTextContent(
      '"conservationDiscrepancy": 0',
    );
  });

  it('allows clicking SVG juror nodes directly to select seats', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('svg-seat-2'));
    expect(screen.getByTestId('seat-action-panel')).toHaveTextContent('Seat #3');
  });

  it('blocks unstaking a juror whose bond is locked in active Case #2 and surfaces clear error', () => {
    render(<App />);
    const jurorsTable = screen.getByTestId('jurors-table');
    const lockedRow = within(jurorsTable)
      .getAllByRole('row')
      .find((r) => r.textContent?.includes('200,000'));
    expect(lockedRow).toBeDefined();
    const unstakeBtn = within(lockedRow!).getByRole('button', { name: 'Unstake' });
    fireEvent.click(unstakeBtn);
    expect(screen.getByTestId('feedback-banner')).toHaveTextContent(
      'cannot unstake while juror bond is locked in an active case',
    );
  });

  it('supports staking / topping up a juror from the Stake juror tab', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: /Stake juror/i }));
    fireEvent.click(screen.getByRole('button', { name: /Stake & activate juror/i }));
    expect(screen.getByTestId('feedback-banner')).toHaveTextContent('Staked 500,000 ugnot');
    expect(screen.getByTestId('conservation-discrepancy')).toHaveTextContent(
      '0 ugnot discrepancy',
    );
  });
});
