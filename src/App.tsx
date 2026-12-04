import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  Gavel,
  Lock,
  Plus,
  RotateCcw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Unlock,
  Users,
  Wallet,
} from 'lucide-react';
import {
  CHOICE_CLAIMANT,
  CHOICE_RESPONDENT,
  CourtState,
  DEMO_ADDRESSES,
  MIN_JUROR_FEE_UGNOT,
  MIN_JUROR_STAKE_UGNOT,
  SLASH_BOND_UGNOT,
  advanceBlocks,
  appealCase,
  choiceLabel,
  claim,
  commitVote,
  computeVoteCommit,
  createSeededCourtState,
  finalizeCase,
  formatNum,
  formatUgnot,
  getCasePhase,
  getClaimable,
  getClaimed,
  getCourtStats,
  getStatsJSON,
  openCase,
  registerJuror,
  renderRealm,
  revealVote,
  runAdversarialSafetySuite,
  shortAddr,
  shortDigest,
  unstakeJuror,
} from './engine/disputeJuryEngine';
import { CliPanel } from './components/CliPanel';
import { SchellingPanelDiagram } from './components/SchellingPanelDiagram';

type InspectorTab = 'jurors' | 'render' | 'safety' | 'audit' | 'cli';
type FilingTab = 'open' | 'register';

interface FeedbackBanner {
  kind: 'ok' | 'error';
  text: string;
}

export function App() {
  const initial = useMemo(() => createSeededCourtState(), []);
  const [state, setState] = useState<CourtState>(initial.state);
  const [selectedCaseId, setSelectedCaseId] = useState<number>(2);
  const [selectedSeatIndex, setSelectedSeatIndex] = useState<number>(1);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('jurors');
  const [filingTab, setFilingTab] = useState<FilingTab>('open');
  const [renderPath, setRenderPath] = useState<string>('');
  const [showStatsJson, setShowStatsJson] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  // Local client-side secret ballot notebook (jurors hold their own secret choice + salt off-chain until REVEAL)
  const [secretNotebook, setSecretNotebook] = useState<
    Record<string, { choice: 1 | 2; salt: string }>
  >(() => {
    const out: Record<string, { choice: 1 | 2; salt: string }> = {};
    for (const [jurorAddr, spec] of Object.entries(initial.activeCaseSalts)) {
      out[`2:${jurorAddr}`] = spec;
    }
    return out;
  });

  // Ballot form state for currently selected seat
  const [draftChoice, setDraftChoice] = useState<1 | 2>(CHOICE_CLAIMANT);
  const [draftSalt, setDraftSalt] = useState<string>('sla-evidence-k1');

  // New case filing form
  const [newSummary, setNewSummary] = useState<string>(
    'Cross-Realm Grant Milestone Delivery Dispute',
  );
  const [newEvidence, setNewEvidence] = useState<string>('sha256:7d3c21a9e04f8b56c120d4a8e93f1b72');
  const [newPanelSize, setNewPanelSize] = useState<3 | 5>(5);
  const [newFeeInput, setNewFeeInput] = useState<string>('500003');
  const [newCommitBlocks, setNewCommitBlocks] = useState<string>('10');
  const [newRevealBlocks, setNewRevealBlocks] = useState<string>('10');

  // Register juror form
  const [newJurorAddr, setNewJurorAddr] = useState<string>(DEMO_ADDRESSES.juror8);
  const [newJurorLabel, setNewJurorLabel] = useState<string>('Juror Darzi');
  const [newJurorStake, setNewJurorStake] = useState<string>('500000');

  const stats = useMemo(() => getCourtStats(state), [state]);
  const safetyResults = useMemo(() => runAdversarialSafetySuite(state), [state]);

  const sortedCases = useMemo(
    () => Object.values(state.cases).sort((a, b) => b.id - a.id),
    [state.cases],
  );
  const sortedJurors = useMemo(
    () => Object.values(state.jurors).sort((a, b) => a.addr.localeCompare(b.addr)),
    [state.jurors],
  );

  const activeCase = state.cases[selectedCaseId] ?? sortedCases[0];
  const activePhase = getCasePhase(activeCase, state.blockHeight);
  const boundedSeatIndex = Math.min(selectedSeatIndex, activeCase.seats.length - 1);
  const activeSeat = activeCase.seats[boundedSeatIndex];

  const selectSeat = (idx: number, caseId = activeCase.id) => {
    setSelectedSeatIndex(idx);
    const targetCase = state.cases[caseId];
    if (!targetCase) return;
    const seat = targetCase.seats[idx];
    if (!seat) return;
    const saved = secretNotebook[`${caseId}:${seat.juror}`];
    if (saved) {
      setDraftChoice(saved.choice);
      setDraftSalt(saved.salt);
    } else {
      setDraftChoice(idx === targetCase.seats.length - 1 ? CHOICE_RESPONDENT : CHOICE_CLAIMANT);
      setDraftSalt(`docket-${caseId}-seat-${idx + 1}`);
    }
  };

  const selectCase = (caseId: number) => {
    setSelectedCaseId(caseId);
    const nextCase = state.cases[caseId];
    if (!nextCase) return;
    const firstPending = nextCase.seats.findIndex((s) => !s.commitHex || !s.revealed);
    const targetSeatIdx = firstPending >= 0 ? firstPending : 0;
    selectSeat(targetSeatIdx, caseId);
  };

  const runAction = (label: string, fn: () => CourtState) => {
    try {
      const next = fn();
      setState(next);
      setFeedback({ kind: 'ok', text: label });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const previewCommitHex = activeSeat
    ? computeVoteCommit(activeCase.id, activeSeat.juror, draftChoice, draftSalt || 'empty')
    : '';

  const handleAdvance = (delta: bigint) => {
    runAction(`Advanced chain height by +${delta.toString()} blocks`, () =>
      advanceBlocks(state, delta),
    );
  };

  const handleJumpToReveal = () => {
    const needed = activeCase.commitDeadline - state.blockHeight;
    if (needed <= 0n) return;
    runAction(
      `Advanced +${needed.toString()} blocks to REVEAL window (#${activeCase.commitDeadline.toString()})`,
      () => advanceBlocks(state, needed),
    );
  };

  const handleJumpPastReveal = () => {
    const needed = activeCase.revealDeadline - state.blockHeight;
    if (needed <= 0n) return;
    runAction(
      `Advanced +${needed.toString()} blocks past reveal deadline (#${activeCase.revealDeadline.toString()})`,
      () => advanceBlocks(state, needed),
    );
  };

  const handleCommit = () => {
    if (!activeSeat) return;
    const cleanSalt = draftSalt.trim();
    if (!cleanSalt) {
      setFeedback({ kind: 'error', text: 'Salt is required to seal SHA-256 ballot' });
      return;
    }
    const digest = computeVoteCommit(activeCase.id, activeSeat.juror, draftChoice, cleanSalt);
    runAction(
      `Sealed SHA-256 commit ${shortDigest(digest)} for Seat #${boundedSeatIndex + 1}`,
      () => {
        const next = commitVote(state, activeSeat.juror, activeCase.id, digest);
        setSecretNotebook((prev) => ({
          ...prev,
          [`${activeCase.id}:${activeSeat.juror}`]: { choice: draftChoice, salt: cleanSalt },
        }));
        const nextUncommitted = next.cases[activeCase.id].seats.findIndex((s) => !s.commitHex);
        if (nextUncommitted >= 0) {
          const nextSeat = next.cases[activeCase.id].seats[nextUncommitted];
          setSelectedSeatIndex(nextUncommitted);
          const saved = secretNotebook[`${activeCase.id}:${nextSeat.juror}`];
          if (saved) {
            setDraftChoice(saved.choice);
            setDraftSalt(saved.salt);
          } else {
            setDraftChoice(
              nextUncommitted === next.cases[activeCase.id].seats.length - 1
                ? CHOICE_RESPONDENT
                : CHOICE_CLAIMANT,
            );
            setDraftSalt(`docket-${activeCase.id}-seat-${nextUncommitted + 1}`);
          }
        }
        return next;
      },
    );
  };

  const handleReveal = () => {
    if (!activeSeat) return;
    runAction(
      `Revealed ${choiceLabel(draftChoice)} ballot for Seat #${boundedSeatIndex + 1} (preimage verified)`,
      () => {
        const next = revealVote(state, activeSeat.juror, activeCase.id, draftChoice, draftSalt);
        const nextUnrevealed = next.cases[activeCase.id].seats.findIndex(
          (s) => s.commitHex !== '' && !s.revealed,
        );
        if (nextUnrevealed >= 0) {
          const nextSeat = next.cases[activeCase.id].seats[nextUnrevealed];
          setSelectedSeatIndex(nextUnrevealed);
          const saved = secretNotebook[`${activeCase.id}:${nextSeat.juror}`];
          if (saved) {
            setDraftChoice(saved.choice);
            setDraftSalt(saved.salt);
          }
        }
        return next;
      },
    );
  };

  const handleFinalize = () => {
    runAction(`Finalized Case #${activeCase.id} with zero-dust bond settlement`, () => {
      const res = finalizeCase(state, DEMO_ADDRESSES.opener, activeCase.id);
      return res.state;
    });
  };

  const handleAppeal = () => {
    try {
      const res = appealCase(state, activeCase.respondent, activeCase.id, 500_000n);
      setState(res.state);
      setSelectedCaseId(res.appealCaseId);
      setSelectedSeatIndex(0);
      setDraftChoice(CHOICE_RESPONDENT);
      setDraftSalt(`docket-${res.appealCaseId}-seat-1`);
      setFeedback({
        kind: 'ok',
        text: `Escalated Case #${activeCase.id} (3 jurors) to Appeal Docket #${res.appealCaseId} (5 fresh jurors)`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleClaim = (addr: string, label: string) => {
    try {
      const res = claim(state, addr);
      setState(res.state);
      setFeedback({
        kind: 'ok',
        text: `CEI Claim() transferred ${formatUgnot(res.amountUgnot)} to ${label}`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleUnstake = (addr: string, label: string) => {
    try {
      const res = unstakeJuror(state, addr);
      setState(res.state);
      setFeedback({
        kind: 'ok',
        text: `Unstaked ${formatUgnot(res.amountUgnot)} for ${label} into CEI pull-claim ledger`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleOpenCaseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const fee = BigInt(newFeeInput.trim() || '0');
      const cBlocks = BigInt(newCommitBlocks.trim() || '10');
      const rBlocks = BigInt(newRevealBlocks.trim() || '10');
      const res = openCase(state, {
        opener: DEMO_ADDRESSES.opener,
        claimant: DEMO_ADDRESSES.claimant,
        respondent: DEMO_ADDRESSES.respondent,
        evidenceHash: newEvidence,
        panelSize: newPanelSize,
        commitBlocks: cBlocks,
        revealBlocks: rBlocks,
        summary: newSummary,
        arbitrationFeeUgnot: fee,
      });
      setState(res.state);
      setSelectedCaseId(res.caseId);
      setSelectedSeatIndex(0);
      setDraftChoice(CHOICE_CLAIMANT);
      setDraftSalt(`docket-${res.caseId}-seat-1`);
      setFeedback({
        kind: 'ok',
        text: `Opened Case #${res.caseId} with deterministic ${newPanelSize}-juror SHA-256 draw`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleRegisterJurorSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const deposit = BigInt(newJurorStake.trim() || '0');
      const res = registerJuror(state, newJurorAddr, newJurorLabel, deposit);
      setState(res.state);
      setFeedback({
        kind: 'ok',
        text: `Staked ${formatUgnot(deposit)} for ${newJurorLabel} (available ${formatUgnot(res.availableStake)})`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleReset = () => {
    const fresh = createSeededCourtState();
    setState(fresh.state);
    setSelectedCaseId(2);
    setSelectedSeatIndex(1);
    const nb: Record<string, { choice: 1 | 2; salt: string }> = {};
    for (const [jurorAddr, spec] of Object.entries(fresh.activeCaseSalts)) {
      nb[`2:${jurorAddr}`] = spec;
    }
    setSecretNotebook(nb);
    setDraftChoice(CHOICE_CLAIMANT);
    setDraftSalt('sla-evidence-k1');
    setFeedback({ kind: 'ok', text: 'Court state reset to initial archival docket snapshot' });
  };

  const canAppeal =
    activeCase.finalized &&
    activeCase.round === 1 &&
    activeCase.panelSize === 3 &&
    activeCase.appealedToCaseId === 0 &&
    state.blockHeight <= activeCase.appealDeadline;

  const claimableAddresses = useMemo(() => {
    const rows: Array<{ addr: string; label: string; amount: bigint }> = [];
    for (const [addr, amt] of Object.entries(state.claimableByAddr)) {
      if (amt > 0n) {
        const j = state.jurors[addr];
        const label = j
          ? j.label
          : addr === DEMO_ADDRESSES.opener
            ? 'Case Opener'
            : shortAddr(addr);
        rows.push({ addr, label, amount: amt });
      }
    }
    return rows.sort((a, b) => (b.amount > a.amount ? 1 : -1));
  }, [state.claimableByAddr, state.jurors]);

  const gnowebMarkdown = useMemo(
    () => renderRealm(state, renderPath),
    [state, renderPath],
  );
  const statsJsonText = useMemo(() => getStatsJSON(state), [state]);

  return (
    <div className="app-shell">
      {/* Top Quiet Archival Court Header */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-block">
            <div className="brand-mark" aria-hidden="true">
              <Scale size={18} strokeWidth={1.5} />
            </div>
            <div>
              <div className="brand-row">
                <h1 className="brand-name">DisputeJury</h1>
                <span className="realm-tag">gno.land/r/.../disputejury</span>
              </div>
              <p className="brand-desc">
                Schelling-point commit-reveal arbitration court &amp; juror stake/slash vault
              </p>
            </div>
          </div>

          <div className="header-controls">
            <div className="block-pill" data-testid="block-height-pill">
              <Clock size={15} strokeWidth={1.5} />
              <span>{state.chainId}</span>
              <strong className="mono-num">Block #{state.blockHeight.toString()}</strong>
            </div>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => handleAdvance(5n)}
              data-testid="advance-5-btn"
            >
              +5 blocks
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => handleAdvance(10n)}
              data-testid="advance-10-btn"
            >
              +10 blocks
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={handleReset}
              title="Reset court snapshot"
            >
              <RotateCcw size={15} strokeWidth={1.5} />
              Reset
            </button>
          </div>
        </div>
      </header>

      <main className="main-wrap">
        {/* Feedback toast inline */}
        {feedback && (
          <div
            className={`feedback-bar ${feedback.kind === 'ok' ? 'feedback-ok' : 'feedback-err'}`}
            role="status"
            data-testid="feedback-banner"
          >
            {feedback.kind === 'ok' ? (
              <CheckCircle2 size={16} strokeWidth={1.5} />
            ) : (
              <AlertCircle size={16} strokeWidth={1.5} />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Compact 4-Metric Court Telemetry Row */}
        <section className="stat-grid" aria-label="Court accounting summary">
          <div className="stat-card">
            <span className="stat-label">Eligible juror pool</span>
            <strong className="stat-value mono-num">
              {stats.activeJurorCount} / {stats.jurorCount}
            </strong>
            <span className="stat-meta">
              {formatNum(stats.totalAvailableStakeUgnot)} ugnot unlocked
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Locked juror bonds</span>
            <strong className="stat-value mono-num">
              {formatNum(stats.totalLockedStakeUgnot)} ugnot
            </strong>
            <span className="stat-meta">
              {formatNum(SLASH_BOND_UGNOT)} ugnot per active panel seat
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Pull-claimable ledger</span>
            <strong className="stat-value mono-num">
              {formatNum(stats.totalClaimableUgnot)} ugnot
            </strong>
            <span className="stat-meta">
              {formatNum(stats.totalClaimedUgnot)} ugnot withdrawn via Claim()
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Slashed &amp; redistributed</span>
            <strong className="stat-value mono-num">
              {formatNum(stats.totalSlashedUgnot)} ugnot
            </strong>
            <span className="stat-meta">
              Conservation delta: {stats.conservationDiscrepancy.toString()} ugnot
            </span>
          </div>
        </section>

        {/* Primary Asymmetric Courtroom Workspace */}
        <section className="workspace-grid">
          {/* Left Primary Courtroom Column */}
          <div className="court-primary">
            {/* Docket Stamp Header */}
            <div className="docket-banner">
              <div className="docket-banner-top">
                <div className="docket-stamp" data-testid="active-docket-stamp">
                  <Gavel size={15} strokeWidth={1.5} />
                  <span>Docket #{activeCase.id}</span>
                  <span className="stamp-sep">·</span>
                  <span>Round {activeCase.round}</span>
                  <span className="stamp-sep">·</span>
                  <span>{activePhase}</span>
                </div>
                <div className="docket-window-meta mono-num">
                  Opened #{activeCase.openedHeight.toString()} · Commit &lt; #
                  {activeCase.commitDeadline.toString()} · Reveal &lt; #
                  {activeCase.revealDeadline.toString()}
                </div>
              </div>
              <h2 className="docket-title">{activeCase.summary}</h2>
              <div className="docket-parties">
                <span>
                  Claimant <code className="mono-inline">{shortAddr(activeCase.claimant)}</code>
                </span>
                <span>
                  Respondent{' '}
                  <code className="mono-inline">{shortAddr(activeCase.respondent)}</code>
                </span>
                <span>
                  Evidence <code className="mono-inline">{activeCase.evidenceHash}</code>
                </span>
                {activeCase.parentCaseId > 0 && (
                  <button
                    type="button"
                    className="link-inline"
                    onClick={() => selectCase(activeCase.parentCaseId)}
                  >
                    Appealed from Case #{activeCase.parentCaseId}
                  </button>
                )}
                {activeCase.appealedToCaseId > 0 && (
                  <button
                    type="button"
                    className="link-inline"
                    onClick={() => selectCase(activeCase.appealedToCaseId)}
                  >
                    Escalated to Appeal Case #{activeCase.appealedToCaseId}
                  </button>
                )}
              </div>
            </div>

            {/* Hero Moment: Bespoke SVG Schelling-Point Panel & Stake-Redistribution Map */}
            <SchellingPanelDiagram
              dispute={activeCase}
              jurors={state.jurors}
              blockHeight={state.blockHeight}
              stats={stats}
              selectedSeatIndex={boundedSeatIndex}
              onSelectSeat={(i) => selectSeat(i)}
            />

            {/* Interactive Panel Seat & Commit-Reveal / Finalize / Appeal / Claim Desk */}
            <div className="card-surface" data-testid="ballot-desk">
              <div className="card-head-row">
                <div>
                  <h3 className="section-title">Panel ballot &amp; settlement desk</h3>
                  <p className="section-subtitle">
                    Click any juror seat below or on the diagram to seal SHA-256 commits, reveal
                    secret ballots, finalize verdicts, or trigger 3-to-5 appeal escalation
                  </p>
                </div>
                <div className="phase-actions">
                  {activePhase === 'COMMIT' && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleJumpToReveal}
                      data-testid="jump-reveal-btn"
                    >
                      <ArrowRight size={15} strokeWidth={1.5} />
                      Advance to reveal
                    </button>
                  )}
                  {activePhase === 'REVEAL' && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleJumpPastReveal}
                      data-testid="jump-deadline-btn"
                    >
                      <Clock size={15} strokeWidth={1.5} />
                      Pass reveal deadline
                    </button>
                  )}
                  {activePhase === 'READY_FINALIZE' && (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={handleFinalize}
                      data-testid="finalize-case-btn"
                    >
                      <Gavel size={15} strokeWidth={1.5} />
                      Finalize verdict &amp; settle bonds
                    </button>
                  )}
                  {canAppeal && (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={handleAppeal}
                      data-testid="appeal-case-btn"
                    >
                      <Scale size={15} strokeWidth={1.5} />
                      Appeal 3 to 5 jurors (500k ugnot)
                    </button>
                  )}
                </div>
              </div>

              {/* Seat Table */}
              <div className="table-wrap">
                <table className="court-table">
                  <thead>
                    <tr>
                      <th>Seat</th>
                      <th>Juror</th>
                      <th>SHA-256 commit</th>
                      <th>Revealed ballot</th>
                      <th>Outcome</th>
                      <th className="num-col">Reward / Slashed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeCase.seats.map((seat, idx) => {
                      const juror = state.jurors[seat.juror];
                      const isSel = idx === boundedSeatIndex;
                      return (
                        <tr
                          key={seat.juror}
                          className={isSel ? 'row-selected' : ''}
                          onClick={() => selectSeat(idx)}
                          data-testid={`seat-row-${idx}`}
                        >
                          <td className="mono-num">#{idx + 1}</td>
                          <td>
                            <div className="juror-cell">
                              <span className="juror-name">
                                {juror ? juror.label : shortAddr(seat.juror)}
                              </span>
                              <span className="juror-addr">{shortAddr(seat.juror)}</span>
                            </div>
                          </td>
                          <td className="mono-cell">
                            {seat.commitHex ? (
                              <span className="hash-text">{shortDigest(seat.commitHex)}</span>
                            ) : (
                              <span className="muted-text">Uncommitted</span>
                            )}
                          </td>
                          <td>
                            {seat.revealed ? (
                              <span className="ballot-tag">
                                {choiceLabel(seat.choice)} (#{seat.revealOrder})
                              </span>
                            ) : seat.commitHex ? (
                              <span className="status-amber">Sealed</span>
                            ) : (
                              <span className="muted-text">Pending</span>
                            )}
                          </td>
                          <td>
                            <span
                              className={`outcome-tag outcome-${seat.outcome.toLowerCase()}`}
                            >
                              {seat.outcome}
                            </span>
                          </td>
                          <td className="num-col mono-num">
                            {seat.rewardUgnot > 0n ? (
                              <span className="text-emerald">
                                +{formatNum(seat.rewardUgnot)} ugnot
                              </span>
                            ) : seat.slashedUgnot > 0n ? (
                              <span className="text-crimson">
                                -{formatNum(seat.slashedUgnot)} ugnot
                              </span>
                            ) : (
                              <span className="muted-text">
                                {formatNum(seat.lockedBond)} locked
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Action Form for Selected Seat (Commit or Reveal) */}
              {!activeCase.finalized && activeSeat && (
                <div className="seat-action-panel" data-testid="seat-action-panel">
                  <div className="seat-action-head">
                    <span className="seat-action-title">
                      {activePhase === 'COMMIT' ? (
                        <Lock size={15} strokeWidth={1.5} />
                      ) : (
                        <Unlock size={15} strokeWidth={1.5} />
                      )}
                      Seat #{boundedSeatIndex + 1} ·{' '}
                      {state.jurors[activeSeat.juror]?.label ?? shortAddr(activeSeat.juror)}
                    </span>
                    <span className="muted-text mono-num">{activeSeat.juror}</span>
                  </div>

                  {activePhase === 'COMMIT' ? (
                    activeSeat.commitHex ? (
                      <div className="seat-done-note">
                        Sealed commitment recorded at block #{activeSeat.commitHeight.toString()}:{' '}
                        <code className="mono-inline">{activeSeat.commitHex}</code>. Select another
                        uncommitted seat or advance to the reveal window.
                      </div>
                    ) : (
                      <div className="ballot-form">
                        <div className="ballot-inputs">
                          <label className="field-group">
                            <span className="field-label">Secret vote choice</span>
                            <select
                              className="field-input"
                              value={draftChoice}
                              onChange={(e) =>
                                setDraftChoice(Number(e.target.value) as 1 | 2)
                              }
                              data-testid="commit-choice-select"
                            >
                              <option value={CHOICE_CLAIMANT}>1 — Rule for Claimant</option>
                              <option value={CHOICE_RESPONDENT}>2 — Rule for Respondent</option>
                            </select>
                          </label>
                          <label className="field-group">
                            <span className="field-label">Secret salt (kept off-chain)</span>
                            <input
                              type="text"
                              className="field-input mono-input"
                              value={draftSalt}
                              onChange={(e) => setDraftSalt(e.target.value)}
                              data-testid="commit-salt-input"
                            />
                          </label>
                        </div>
                        <div className="hash-preview">
                          <span className="field-label">
                            SHA-256 commitment preimage digest{' '}
                            <code className="mono-inline">caseId:juror:choice:salt</code>
                          </span>
                          <code className="hash-full" data-testid="commit-hash-preview">
                            {previewCommitHex}
                          </code>
                        </div>
                        <div className="ballot-submit-row">
                          <button
                            type="button"
                            className="btn-primary"
                            onClick={handleCommit}
                            data-testid="seal-commit-btn"
                          >
                            <Lock size={15} strokeWidth={1.5} />
                            Seal SHA-256 commit
                          </button>
                        </div>
                      </div>
                    )
                  ) : activePhase === 'REVEAL' ? (
                    activeSeat.revealed ? (
                      <div className="seat-done-note">
                        Revealed <strong>{choiceLabel(activeSeat.choice)}</strong> at block #
                        {activeSeat.revealHeight.toString()} (order #{activeSeat.revealOrder}).
                        Select another seat to reveal.
                      </div>
                    ) : !activeSeat.commitHex ? (
                      <div className="seat-warn-note">
                        This juror did not submit a commit during the commit window and will be
                        slashed {formatNum(SLASH_BOND_UGNOT)} ugnot as a no-show at
                        finalization.
                      </div>
                    ) : (
                      <div className="ballot-form">
                        <div className="ballot-inputs">
                          <label className="field-group">
                            <span className="field-label">Revealed choice</span>
                            <select
                              className="field-input"
                              value={draftChoice}
                              onChange={(e) =>
                                setDraftChoice(Number(e.target.value) as 1 | 2)
                              }
                              data-testid="reveal-choice-select"
                            >
                              <option value={CHOICE_CLAIMANT}>1 — Claimant</option>
                              <option value={CHOICE_RESPONDENT}>2 — Respondent</option>
                            </select>
                          </label>
                          <label className="field-group">
                            <span className="field-label">Secret salt for SHA-256 verification</span>
                            <input
                              type="text"
                              className="field-input mono-input"
                              value={draftSalt}
                              onChange={(e) => setDraftSalt(e.target.value)}
                              data-testid="reveal-salt-input"
                            />
                          </label>
                        </div>
                        <div className="ballot-submit-row">
                          <button
                            type="button"
                            className="btn-primary"
                            onClick={handleReveal}
                            data-testid="reveal-ballot-btn"
                          >
                            <Unlock size={15} strokeWidth={1.5} />
                            Verify preimage &amp; reveal ballot
                          </button>
                          <button
                            type="button"
                            className="btn-ghost"
                            onClick={() => setDraftSalt('tampered-wrong-salt')}
                            data-testid="tamper-salt-btn"
                          >
                            Test wrong salt
                          </button>
                        </div>
                      </div>
                    )
                  ) : (
                    <div className="seat-done-note">
                      Reveal conditions met. Finalize Case #{activeCase.id} to unlock coherent
                      bonds, slash dissenters/no-shows, and credit zero-dust rewards.
                    </div>
                  )}
                </div>
              )}

              {/* Post-Finalization Settlement & Direct CEI Pull-Claims */}
              {activeCase.finalized && (
                <div className="settlement-summary" data-testid="settlement-summary">
                  <div className="settlement-metrics">
                    <div>
                      <span className="field-label">Final verdict</span>
                      <strong className="settlement-verdict">{activeCase.verdict}</strong>
                    </div>
                    <div>
                      <span className="field-label">Vote tally (C / R / NS)</span>
                      <strong className="mono-num">
                        {activeCase.claimantVotes} / {activeCase.respondentVotes} /{' '}
                        {activeCase.noShowCount}
                      </strong>
                    </div>
                    <div>
                      <span className="field-label">Slashed pool</span>
                      <strong className="mono-num text-crimson">
                        {formatNum(activeCase.totalSlashedUgnot)} ugnot
                      </strong>
                    </div>
                    <div>
                      <span className="field-label">Zero-dust distributed</span>
                      <strong className="mono-num text-emerald">
                        {formatNum(activeCase.totalDistributedUgnot)} ugnot
                      </strong>
                    </div>
                  </div>
                  {claimableAddresses.length > 0 && (
                    <div className="quick-claim-bar">
                      <span className="field-label">
                        Pending CEI pull-claims ready for immediate withdrawal
                      </span>
                      <div className="quick-claim-list">
                        {claimableAddresses.slice(0, 4).map((item) => (
                          <button
                            key={item.addr}
                            type="button"
                            className="btn-claim"
                            onClick={() => handleClaim(item.addr, item.label)}
                            data-testid={`quick-claim-${item.addr}`}
                          >
                            <Wallet size={14} strokeWidth={1.5} />
                            Claim {formatNum(item.amount)} ugnot ({item.label})
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Secondary Column: Docket Roll & Filing Desk */}
          <aside className="court-sidebar">
            <div className="card-surface">
              <div className="sidebar-head">
                <h3 className="section-title">Court docket roll</h3>
                <span className="count-meta mono-num">{sortedCases.length} cases</span>
              </div>
              <div className="docket-list">
                {sortedCases.map((c) => {
                  const p = getCasePhase(c, state.blockHeight);
                  const isSel = c.id === activeCase.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={`docket-item ${isSel ? 'docket-item-active' : ''}`}
                      onClick={() => selectCase(c.id)}
                      data-testid={`docket-card-${c.id}`}
                    >
                      <div className="docket-item-top">
                        <span className="mono-num docket-id">
                          #{c.id} · R{c.round} · {c.panelSize}J
                        </span>
                        <span className={`phase-tag phase-${p.toLowerCase()}`}>{p}</span>
                      </div>
                      <div className="docket-item-summary">{c.summary}</div>
                      <div className="docket-item-foot mono-num">
                        <span>Fee {formatNum(c.arbitrationFee)}</span>
                        <span>
                          {c.finalized
                            ? `${c.verdict} (${c.claimantVotes}-${c.respondentVotes})`
                            : `${c.seats.filter((s) => s.commitHex).length}/${c.panelSize} sealed`}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Filing Desk: Open New Case / Register Juror */}
            <div className="card-surface">
              <div className="segmented-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={filingTab === 'open'}
                  className={`seg-tab ${filingTab === 'open' ? 'seg-tab-active' : ''}`}
                  onClick={() => setFilingTab('open')}
                >
                  <Plus size={14} strokeWidth={1.5} />
                  Open case
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filingTab === 'register'}
                  className={`seg-tab ${filingTab === 'register' ? 'seg-tab-active' : ''}`}
                  onClick={() => setFilingTab('register')}
                >
                  <Users size={14} strokeWidth={1.5} />
                  Stake juror
                </button>
              </div>

              {filingTab === 'open' ? (
                <form className="filing-form" onSubmit={handleOpenCaseSubmit}>
                  <label className="field-group">
                    <span className="field-label">Dispute summary</span>
                    <input
                      type="text"
                      className="field-input"
                      value={newSummary}
                      onChange={(e) => setNewSummary(e.target.value)}
                      required
                    />
                  </label>
                  <label className="field-group">
                    <span className="field-label">Evidence hash</span>
                    <input
                      type="text"
                      className="field-input mono-input"
                      value={newEvidence}
                      onChange={(e) => setNewEvidence(e.target.value)}
                      required
                    />
                  </label>
                  <div className="two-col-fields">
                    <label className="field-group">
                      <span className="field-label">Odd panel size</span>
                      <select
                        className="field-input"
                        value={newPanelSize}
                        onChange={(e) => {
                          const sz = Number(e.target.value) as 3 | 5;
                          setNewPanelSize(sz);
                          setNewFeeInput(sz === 3 ? '300001' : '500003');
                        }}
                      >
                        <option value={3}>3 jurors (min 300k)</option>
                        <option value={5}>5 jurors (min 500k)</option>
                      </select>
                    </label>
                    <label className="field-group">
                      <span className="field-label">Fee (ugnot)</span>
                      <input
                        type="text"
                        className="field-input mono-input"
                        value={newFeeInput}
                        onChange={(e) => setNewFeeInput(e.target.value)}
                        required
                      />
                    </label>
                  </div>
                  <div className="two-col-fields">
                    <label className="field-group">
                      <span className="field-label">Commit blocks</span>
                      <input
                        type="text"
                        className="field-input mono-input"
                        value={newCommitBlocks}
                        onChange={(e) => setNewCommitBlocks(e.target.value)}
                      />
                    </label>
                    <label className="field-group">
                      <span className="field-label">Reveal blocks</span>
                      <input
                        type="text"
                        className="field-input mono-input"
                        value={newRevealBlocks}
                        onChange={(e) => setNewRevealBlocks(e.target.value)}
                      />
                    </label>
                  </div>
                  <button
                    type="submit"
                    className="btn-primary btn-full"
                    data-testid="open-case-submit-btn"
                  >
                    Open docket &amp; draw panel
                  </button>
                  <p className="field-hint">
                    Minimum fee {formatNum(MIN_JUROR_FEE_UGNOT)} ugnot/seat · locks{' '}
                    {formatNum(SLASH_BOND_UGNOT)} ugnot bond per drawn juror
                  </p>
                </form>
              ) : (
                <form className="filing-form" onSubmit={handleRegisterJurorSubmit}>
                  <label className="field-group">
                    <span className="field-label">
                      Juror Gno address <code className="mono-inline">g1...</code>
                    </span>
                    <input
                      type="text"
                      className="field-input mono-input"
                      value={newJurorAddr}
                      onChange={(e) => setNewJurorAddr(e.target.value)}
                      required
                    />
                  </label>
                  <label className="field-group">
                    <span className="field-label">Juror display label</span>
                    <input
                      type="text"
                      className="field-input"
                      value={newJurorLabel}
                      onChange={(e) => setNewJurorLabel(e.target.value)}
                      required
                    />
                  </label>
                  <label className="field-group">
                    <span className="field-label">Stake deposit (ugnot)</span>
                    <input
                      type="text"
                      className="field-input mono-input"
                      value={newJurorStake}
                      onChange={(e) => setNewJurorStake(e.target.value)}
                      required
                    />
                  </label>
                  <button type="submit" className="btn-primary btn-full">
                    Stake &amp; activate juror
                  </button>
                  <p className="field-hint">
                    Minimum initial stake {formatNum(MIN_JUROR_STAKE_UGNOT)} ugnot · existing
                    jurors top up available stake
                  </p>
                </form>
              )}
            </div>
          </aside>
        </section>

        {/* Bottom Tabbed Inspector */}
        <section className="card-surface inspector-section" aria-label="Court inspection modules">
          <div className="inspector-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === 'jurors'}
              className={`insp-tab ${inspectorTab === 'jurors' ? 'insp-tab-active' : ''}`}
              onClick={() => setInspectorTab('jurors')}
              data-testid="tab-jurors"
            >
              <Users size={15} strokeWidth={1.5} />
              Juror registry &amp; CEI claims
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === 'render'}
              className={`insp-tab ${inspectorTab === 'render' ? 'insp-tab-active' : ''}`}
              onClick={() => setInspectorTab('render')}
              data-testid="tab-render"
            >
              <FileText size={15} strokeWidth={1.5} />
              Gnoweb Render(path)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === 'safety'}
              className={`insp-tab ${inspectorTab === 'safety' ? 'insp-tab-active' : ''}`}
              onClick={() => setInspectorTab('safety')}
              data-testid="tab-safety"
            >
              <ShieldAlert size={15} strokeWidth={1.5} />
              Adversarial safety lab (6/6)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === 'audit'}
              className={`insp-tab ${inspectorTab === 'audit' ? 'insp-tab-active' : ''}`}
              onClick={() => setInspectorTab('audit')}
              data-testid="tab-audit"
            >
              <ShieldCheck size={15} strokeWidth={1.5} />
              Audit chain ({state.audits.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inspectorTab === 'cli'}
              className={`insp-tab ${inspectorTab === 'cli' ? 'insp-tab-active' : ''}`}
              onClick={() => setInspectorTab('cli')}
              data-testid="tab-cli"
            >
              <Terminal size={15} strokeWidth={1.5} />
              gnokey CLI
            </button>
          </div>

          <div className="inspector-body">
            {inspectorTab === 'jurors' && (
              <div className="table-wrap" data-testid="jurors-table">
                <table className="court-table">
                  <thead>
                    <tr>
                      <th>Juror</th>
                      <th>Status</th>
                      <th className="num-col">Available stake</th>
                      <th className="num-col">Locked bond</th>
                      <th className="num-col">Coherent / Slashed</th>
                      <th className="num-col">Earned</th>
                      <th className="num-col">CEI Claimable</th>
                      <th className="num-col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedJurors.map((j) => {
                      const claimable = getClaimable(state, j.addr);
                      const claimed = getClaimed(state, j.addr);
                      return (
                        <tr key={j.addr}>
                          <td>
                            <div className="juror-cell">
                              <span className="juror-name">{j.label}</span>
                              <span className="juror-addr">{shortAddr(j.addr)}</span>
                            </div>
                          </td>
                          <td>
                            <span className={j.active ? 'status-emerald' : 'muted-text'}>
                              {j.active ? 'Active' : 'Unstaked'}
                            </span>
                          </td>
                          <td className="num-col mono-num">
                            {formatNum(j.availableStake)}
                          </td>
                          <td className="num-col mono-num">
                            {j.lockedStake > 0n ? (
                              <span className="status-amber">
                                {formatNum(j.lockedStake)}
                              </span>
                            ) : (
                              '0'
                            )}
                          </td>
                          <td className="num-col mono-num">
                            {j.coherentVotes} /{' '}
                            <span className={j.slashedCount > 0 ? 'text-crimson' : ''}>
                              {j.slashedCount}
                            </span>
                          </td>
                          <td className="num-col mono-num text-emerald">
                            {formatNum(j.totalEarnedUgnot)}
                          </td>
                          <td className="num-col mono-num">
                            <div>{formatNum(claimable)}</div>
                            {claimed > 0n && (
                              <div className="muted-tiny">
                                {formatNum(claimed)} claimed
                              </div>
                            )}
                          </td>
                          <td className="num-col">
                            <div className="row-actions">
                              {claimable > 0n && (
                                <button
                                  type="button"
                                  className="btn-primary-xs"
                                  onClick={() => handleClaim(j.addr, j.label)}
                                >
                                  Claim
                                </button>
                              )}
                              {j.availableStake > 0n && (
                                <button
                                  type="button"
                                  className="btn-ghost-sm"
                                  onClick={() => handleUnstake(j.addr, j.label)}
                                  title={
                                    j.lockedStake > 0n
                                      ? 'Bond locked in active case'
                                      : 'Unstake to CEI pull-claim'
                                  }
                                >
                                  Unstake
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {inspectorTab === 'render' && (
              <div className="render-preview" data-testid="gnoweb-render-view">
                <div className="render-toolbar">
                  <div className="route-pills">
                    {[
                      { label: '/', value: '' },
                      { label: `case/${activeCase.id}`, value: `case/${activeCase.id}` },
                      { label: 'jurors', value: 'jurors' },
                      { label: 'audit', value: 'audit' },
                      { label: 'safety', value: 'safety' },
                    ].map((rt) => (
                      <button
                        key={rt.label}
                        type="button"
                        className={`route-pill ${
                          !showStatsJson && renderPath === rt.value ? 'route-pill-active' : ''
                        }`}
                        onClick={() => {
                          setShowStatsJson(false);
                          setRenderPath(rt.value);
                        }}
                      >
                        Render(&quot;{rt.label}&quot;)
                      </button>
                    ))}
                    <button
                      type="button"
                      className={`route-pill ${showStatsJson ? 'route-pill-active' : ''}`}
                      onClick={() => setShowStatsJson(true)}
                    >
                      GetStatsJSON()
                    </button>
                  </div>
                </div>
                <pre className="gnoweb-pre">
                  {showStatsJson
                    ? JSON.stringify(JSON.parse(statsJsonText), null, 2)
                    : gnowebMarkdown}
                </pre>
              </div>
            )}

            {inspectorTab === 'safety' && (
              <div className="safety-grid" data-testid="safety-lab">
                {safetyResults.map((res) => (
                  <div key={res.id} className="safety-card">
                    <div className="safety-card-head">
                      <strong className="safety-title">{res.title}</strong>
                      <span className={res.blocked ? 'badge-ok' : 'badge-err'}>
                        {res.blocked ? 'Blocked' : 'Exposed'}
                      </span>
                    </div>
                    <p className="safety-vector">{res.vector}</p>
                    <div className="safety-reason mono-inline">Revert: {res.reason}</div>
                  </div>
                ))}
              </div>
            )}

            {inspectorTab === 'audit' && (
              <div className="table-wrap" data-testid="audit-table">
                <div className="audit-head-line">
                  <span>SHA-256 chain head:</span>
                  <code className="mono-inline">{state.latestAuditDigest}</code>
                </div>
                <table className="court-table">
                  <thead>
                    <tr>
                      <th>Seq</th>
                      <th>Block</th>
                      <th>Action</th>
                      <th>Case</th>
                      <th>Actor</th>
                      <th className="num-col">Amount</th>
                      <th>Note</th>
                      <th>Digest</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...state.audits].reverse().map((e) => (
                      <tr key={e.seq}>
                        <td className="mono-num">#{e.seq}</td>
                        <td className="mono-num">#{e.height.toString()}</td>
                        <td>
                          <code className="mono-inline">{e.action}</code>
                        </td>
                        <td className="mono-num">{e.caseId > 0 ? `#${e.caseId}` : '—'}</td>
                        <td className="mono-cell">{shortAddr(e.actor)}</td>
                        <td className="num-col mono-num">{formatNum(e.amountUgnot)}</td>
                        <td>{e.note}</td>
                        <td className="mono-cell">{shortDigest(e.digest)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {inspectorTab === 'cli' && <CliPanel dispute={activeCase} />}
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
