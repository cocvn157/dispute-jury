import { describe, expect, it } from 'vitest';
import { sha256Hex } from './sha256';
import {
  APPEAL_WINDOW_BLOCKS,
  CHOICE_CLAIMANT,
  CHOICE_RESPONDENT,
  DEMO_ADDRESSES,
  MIN_JUROR_FEE_UGNOT,
  MIN_JUROR_STAKE_UGNOT,
  SLASH_BOND_UGNOT,
  advanceBlocks,
  appealCase,
  assertGlobalConservation,
  claim,
  commitVote,
  computeDrawSeed,
  computeVoteCommit,
  createEmptyCourtState,
  createSeededCourtState,
  finalizeCase,
  formatGnot,
  formatUgnot,
  getCasePhase,
  getClaimable,
  getClaimed,
  getCourtStats,
  getStatsJSON,
  isValidGnoAddress,
  isValidHex64,
  openCase,
  registerJuror,
  renderRealm,
  revealVote,
  runAdversarialSafetySuite,
  unstakeJuror,
} from './disputeJuryEngine';

function poolOf(count: number, stake = 600_000n) {
  const addrs = [
    DEMO_ADDRESSES.juror1,
    DEMO_ADDRESSES.juror2,
    DEMO_ADDRESSES.juror3,
    DEMO_ADDRESSES.juror4,
    DEMO_ADDRESSES.juror5,
    DEMO_ADDRESSES.juror6,
    DEMO_ADDRESSES.juror7,
    DEMO_ADDRESSES.juror8,
  ].slice(0, count);
  let s = createEmptyCourtState(1000n);
  addrs.forEach((addr, idx) => {
    s = registerJuror(s, addr, `Juror #${idx + 1}`, stake).state;
  });
  return s;
}

describe('FIPS 180-4 SHA-256 & Primitive Validation', () => {
  it('matches NIST empty-string SHA-256 test vector', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('matches NIST "abc" SHA-256 test vector', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('matches multi-block >64 byte NIST SHA-256 test vector', () => {
    expect(
      sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    ).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  });

  it('computes canonical commit digest sha256(caseId:jurorAddr:choice:salt)', () => {
    const d1 = computeVoteCommit(1, DEMO_ADDRESSES.juror1, CHOICE_CLAIMANT, 'salt-x');
    const d2 = sha256Hex(`1:${DEMO_ADDRESSES.juror1}:1:salt-x`);
    expect(d1).toBe(d2);
    expect(isValidHex64(d1)).toBe(true);
  });

  it('validates Bech32 g1 addresses strictly and rejects corrupted checksums', () => {
    expect(isValidGnoAddress(DEMO_ADDRESSES.juror1)).toBe(true);
    expect(isValidGnoAddress('g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4')).toBe(true);
    expect(isValidGnoAddress('g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf5')).toBe(false);
    expect(isValidGnoAddress('cosmos1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4')).toBe(false);
    expect(isValidGnoAddress('short')).toBe(false);
  });

  it('validates 64-char lowercase hex digests strictly', () => {
    expect(isValidHex64('a'.repeat(64))).toBe(true);
    expect(isValidHex64('A'.repeat(64))).toBe(false);
    expect(isValidHex64('a'.repeat(63))).toBe(false);
    expect(isValidHex64('g'.repeat(64))).toBe(false);
  });

  it('formats ugnot and GNOT deterministically', () => {
    expect(formatUgnot(1_234_567n)).toBe('1,234,567 ugnot');
    expect(formatGnot(1_500_000n)).toBe('1.5 GNOT');
    expect(formatGnot(2_000_000n)).toBe('2 GNOT');
  });
});

describe('Juror Pool Registration, Top-Up, Stake Lock & CEI Unstake', () => {
  it('rejects initial juror stake below MIN_JUROR_STAKE_UGNOT (500,000 ugnot)', () => {
    const s = createEmptyCourtState();
    expect(() =>
      registerJuror(s, DEMO_ADDRESSES.juror1, 'Judge Low', MIN_JUROR_STAKE_UGNOT - 1n),
    ).toThrow(/500000/);
  });

  it('rejects invalid juror label length or invalid address', () => {
    const s = createEmptyCourtState();
    expect(() => registerJuror(s, 'badaddr', 'Judge A', 500_000n)).toThrow(/invalid juror/);
    expect(() => registerJuror(s, DEMO_ADDRESSES.juror1, 'A', 500_000n)).toThrow(/2\.\.64/);
  });

  it('registers juror and allows stake top-ups while conserving funds', () => {
    let s = createEmptyCourtState();
    const r1 = registerJuror(s, DEMO_ADDRESSES.juror1, 'Justice Sato', 500_000n);
    s = r1.state;
    expect(r1.availableStake).toBe(500_000n);
    const r2 = registerJuror(s, DEMO_ADDRESSES.juror1, 'Justice Sato Sr', 250_000n);
    s = r2.state;
    expect(r2.availableStake).toBe(750_000n);
    expect(s.jurors[DEMO_ADDRESSES.juror1].label).toBe('Justice Sato Sr');
    expect(getCourtStats(s).conservationDiscrepancy).toBe(0n);
  });

  it('blocks UnstakeJuror while any slash bond is locked in an active case', () => {
    const s0 = poolOf(3);
    const opened = openCase(s0, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-lock-check',
      panelSize: 3,
      commitBlocks: 10n,
      revealBlocks: 10n,
      summary: 'Stake lock guard check',
      arbitrationFeeUgnot: 300_000n,
    });
    const drawnJuror = opened.state.cases[opened.caseId].seats[0].juror;
    expect(() => unstakeJuror(opened.state, drawnJuror)).toThrow(/locked in an active case/);
  });

  it('routes unstaked principal into CEI pull-claim ledger and transfers cleanly once', () => {
    let s = registerJuror(createEmptyCourtState(), DEMO_ADDRESSES.juror1, 'Judge Exit', 650_000n)
      .state;
    const u = unstakeJuror(s, DEMO_ADDRESSES.juror1);
    s = u.state;
    expect(u.amountUgnot).toBe(650_000n);
    expect(s.jurors[DEMO_ADDRESSES.juror1].active).toBe(false);
    expect(getClaimable(s, DEMO_ADDRESSES.juror1)).toBe(650_000n);

    const c = claim(s, DEMO_ADDRESSES.juror1);
    s = c.state;
    expect(c.amountUgnot).toBe(650_000n);
    expect(getClaimable(s, DEMO_ADDRESSES.juror1)).toBe(0n);
    expect(getClaimed(s, DEMO_ADDRESSES.juror1)).toBe(650_000n);
    expect(() => claim(s, DEMO_ADDRESSES.juror1)).toThrow(/no claimable/);
    assertGlobalConservation(s);
  });

  it('allows an unstaked juror to re-activate by depositing at least 500,000 ugnot', () => {
    let s = registerJuror(createEmptyCourtState(), DEMO_ADDRESSES.juror1, 'Judge Re', 600_000n)
      .state;
    s = unstakeJuror(s, DEMO_ADDRESSES.juror1).state;
    expect(() => registerJuror(s, DEMO_ADDRESSES.juror1, 'Judge Re', 300_000n)).toThrow(/500000/);
    s = registerJuror(s, DEMO_ADDRESSES.juror1, 'Judge Re', 500_000n).state;
    expect(s.jurors[DEMO_ADDRESSES.juror1].active).toBe(true);
    expect(s.jurors[DEMO_ADDRESSES.juror1].availableStake).toBe(500_000n);
    assertGlobalConservation(s);
  });
});

describe('Deterministic Panel Draw & Conflict-of-Interest Guards', () => {
  it('excludes claimant, respondent, and opener even if they are staked jurors', () => {
    let s = poolOf(3);
    s = registerJuror(s, DEMO_ADDRESSES.claimant, 'Claimant Juror', 700_000n).state;
    s = registerJuror(s, DEMO_ADDRESSES.respondent, 'Respondent Juror', 700_000n).state;
    s = registerJuror(s, DEMO_ADDRESSES.opener, 'Opener Juror', 700_000n).state;

    const opened = openCase(s, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-conflict-free',
      panelSize: 3,
      commitBlocks: 10n,
      revealBlocks: 10n,
      summary: 'Conflict exclusion test',
      arbitrationFeeUgnot: 300_000n,
    });
    const seats = opened.state.cases[opened.caseId].seats.map((seat) => seat.juror);
    expect(seats).not.toContain(DEMO_ADDRESSES.claimant);
    expect(seats).not.toContain(DEMO_ADDRESSES.respondent);
    expect(seats).not.toContain(DEMO_ADDRESSES.opener);
    expect(new Set(seats).size).toBe(3);
  });

  it('draws identical panels deterministically for identical state and inputs', () => {
    const sA = poolOf(8);
    const sB = poolOf(8);
    const params = {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-deterministic-draw',
      panelSize: 5 as const,
      commitBlocks: 10n,
      revealBlocks: 10n,
      summary: 'Deterministic draw check',
      arbitrationFeeUgnot: 500_000n,
    };
    const rA = openCase(sA, params);
    const rB = openCase(sB, params);
    expect(rA.state.cases[1].drawSeed).toBe(
      computeDrawSeed(1, 1000n, 'sha256:ev-deterministic-draw', 0),
    );
    expect(rA.state.cases[1].seats.map((x) => x.juror)).toEqual(
      rB.state.cases[1].seats.map((x) => x.juror),
    );
  });

  it('rejects insufficient arbitration fee, identical parties, or insufficient juror pool', () => {
    const s = poolOf(3);
    expect(() =>
      openCase(s, {
        opener: DEMO_ADDRESSES.opener,
        claimant: DEMO_ADDRESSES.claimant,
        respondent: DEMO_ADDRESSES.respondent,
        evidenceHash: 'sha256:ev-low-fee',
        panelSize: 3,
        commitBlocks: 10n,
        revealBlocks: 10n,
        summary: 'Underfunded fee',
        arbitrationFeeUgnot: 3n * MIN_JUROR_FEE_UGNOT - 1n,
      }),
    ).toThrow(/below panel minimum/);

    expect(() =>
      openCase(s, {
        opener: DEMO_ADDRESSES.opener,
        claimant: DEMO_ADDRESSES.claimant,
        respondent: DEMO_ADDRESSES.claimant,
        evidenceHash: 'sha256:ev-same-party',
        panelSize: 3,
        commitBlocks: 10n,
        revealBlocks: 10n,
        summary: 'Same parties',
        arbitrationFeeUgnot: 300_000n,
      }),
    ).toThrow(/distinct/);

    expect(() =>
      openCase(s, {
        opener: DEMO_ADDRESSES.opener,
        claimant: DEMO_ADDRESSES.claimant,
        respondent: DEMO_ADDRESSES.respondent,
        evidenceHash: 'sha256:ev-short-pool',
        panelSize: 5,
        commitBlocks: 10n,
        revealBlocks: 10n,
        summary: 'Not enough jurors for 5',
        arbitrationFeeUgnot: 500_000n,
      }),
    ).toThrow(/insufficient eligible/);
  });

  it('locks exact SLASH_BOND_UGNOT per drawn juror and updates escrowed fees', () => {
    const s0 = poolOf(5);
    const opened = openCase(s0, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-bond-lock',
      panelSize: 5,
      commitBlocks: 8n,
      revealBlocks: 8n,
      summary: '5-seat lock audit',
      arbitrationFeeUgnot: 550_000n,
    });
    const st = getCourtStats(opened.state);
    expect(st.totalLockedStakeUgnot).toBe(5n * SLASH_BOND_UGNOT);
    expect(st.totalEscrowedFeesUgnot).toBe(550_000n);
    expect(st.conservationDiscrepancy).toBe(0n);
  });
});

describe('SHA-256 Commit-Reveal Secret Voting Guards', () => {
  function openSimple3(fee = 300_000n) {
    const s = poolOf(4);
    return openCase(s, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-commit-reveal',
      panelSize: 3,
      commitBlocks: 10n,
      revealBlocks: 10n,
      summary: 'Commit reveal guard test',
      arbitrationFeeUgnot: fee,
    });
  }

  it('blocks non-panel outsider from committing', () => {
    const { state, caseId } = openSimple3();
    const h = computeVoteCommit(caseId, DEMO_ADDRESSES.outsider, CHOICE_CLAIMANT, 'x');
    expect(() => commitVote(state, DEMO_ADDRESSES.outsider, caseId, h)).toThrow(/not a drawn juror/);
  });

  it('rejects malformed non-64-hex commit digest', () => {
    const { state, caseId } = openSimple3();
    const j0 = state.cases[caseId].seats[0].juror;
    expect(() => commitVote(state, j0, caseId, 'deadbeef')).toThrow(/64-character/);
  });

  it('rejects duplicate commit by same juror', () => {
    const { state, caseId } = openSimple3();
    const j0 = state.cases[caseId].seats[0].juror;
    const h = computeVoteCommit(caseId, j0, CHOICE_CLAIMANT, 's1');
    const s1 = commitVote(state, j0, caseId, h);
    expect(() => commitVote(s1, j0, caseId, h)).toThrow(/already committed/);
  });

  it('rejects late commit once COMMIT deadline is reached', () => {
    const { state, caseId } = openSimple3();
    const j0 = state.cases[caseId].seats[0].juror;
    const sLate = advanceBlocks(state, 10n);
    const h = computeVoteCommit(caseId, j0, CHOICE_CLAIMANT, 'late');
    expect(() => commitVote(sLate, j0, caseId, h)).toThrow(/commit window has closed/);
  });

  it('rejects early reveal during COMMIT window', () => {
    const { state, caseId } = openSimple3();
    const j0 = state.cases[caseId].seats[0].juror;
    const h = computeVoteCommit(caseId, j0, CHOICE_CLAIMANT, 'early');
    const s1 = commitVote(state, j0, caseId, h);
    expect(() => revealVote(s1, j0, caseId, CHOICE_CLAIMANT, 'early')).toThrow(
      /reveal window has not opened/,
    );
  });

  it('rejects wrong salt or flipped choice during REVEAL window', () => {
    const { state, caseId } = openSimple3();
    const j0 = state.cases[caseId].seats[0].juror;
    const h = computeVoteCommit(caseId, j0, CHOICE_CLAIMANT, 'true-salt');
    let s = commitVote(state, j0, caseId, h);
    s = advanceBlocks(s, 10n);
    expect(() => revealVote(s, j0, caseId, CHOICE_CLAIMANT, 'wrong-salt')).toThrow(
      /does not match sealed commit/,
    );
    expect(() => revealVote(s, j0, caseId, CHOICE_RESPONDENT, 'true-salt')).toThrow(
      /does not match sealed commit/,
    );
  });

  it('rejects reveal by juror who skipped commit, double reveal, and post-deadline reveal', () => {
    const { state, caseId } = openSimple3();
    const [j0, j1] = state.cases[caseId].seats.map((seat) => seat.juror);
    let s = commitVote(
      state,
      j0,
      caseId,
      computeVoteCommit(caseId, j0, CHOICE_CLAIMANT, 'ok-salt'),
    );
    s = advanceBlocks(s, 10n);
    expect(() => revealVote(s, j1, caseId, CHOICE_CLAIMANT, 'never-committed')).toThrow(
      /did not commit/,
    );
    s = revealVote(s, j0, caseId, CHOICE_CLAIMANT, 'ok-salt');
    expect(() => revealVote(s, j0, caseId, CHOICE_CLAIMANT, 'ok-salt')).toThrow(
      /already revealed/,
    );
    const expired = advanceBlocks(s, 10n);
    expect(() => revealVote(expired, j1, caseId, CHOICE_CLAIMANT, 'late')).toThrow(
      /reveal window has closed/,
    );
  });
});

describe('Zero-Dust Coherent Rewards, Dissent/No-Show Slashing & Hung Court', () => {
  it('routes integer remainder dust deterministically to the earliest coherent revealer (3-juror unanimous)', () => {
    const s0 = poolOf(4);
    const { state: s1, caseId } = openCase(s0, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-zero-dust-3',
      panelSize: 3,
      commitBlocks: 10n,
      revealBlocks: 10n,
      summary: 'Prime fee zero-dust 3-way split',
      arbitrationFeeUgnot: 300_002n,
    });
    const seats = s1.cases[caseId].seats.map((seat) => seat.juror);
    let s = s1;
    seats.forEach((j, idx) => {
      s = commitVote(s, j, caseId, computeVoteCommit(caseId, j, CHOICE_CLAIMANT, `u-${idx}`));
    });
    s = advanceBlocks(s, 10n);
    // Reveal seat[2] FIRST so seat[2] must receive base 100,000 + remainder 2 = 100,002
    s = revealVote(s, seats[2], caseId, CHOICE_CLAIMANT, 'u-2');
    s = revealVote(s, seats[0], caseId, CHOICE_CLAIMANT, 'u-0');
    // Still 1 seat unrevealed before deadline -> finalize must block
    expect(() => finalizeCase(s, DEMO_ADDRESSES.opener, caseId)).toThrow(/reveal window still open/);
    s = revealVote(s, seats[1], caseId, CHOICE_CLAIMANT, 'u-1');
    expect(getCasePhase(s.cases[caseId], s.blockHeight)).toBe('READY_FINALIZE');

    const fin = finalizeCase(s, DEMO_ADDRESSES.opener, caseId);
    s = fin.state;
    expect(fin.verdict).toBe('CLAIMANT');
    expect(s.cases[caseId].seats[2].rewardUgnot).toBe(100_002n);
    expect(s.cases[caseId].seats[0].rewardUgnot).toBe(100_000n);
    expect(s.cases[caseId].seats[1].rewardUgnot).toBe(100_000n);
    expect(s.cases[caseId].totalSlashedUgnot).toBe(0n);
    assertGlobalConservation(s);
  });

  it('slashes both dissenting juror AND non-revealer on 5-juror panel and distributes exact zero-dust pool', () => {
    const s0 = poolOf(5);
    const { state: s1, caseId } = openCase(s0, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-slash-5',
      panelSize: 5,
      commitBlocks: 10n,
      revealBlocks: 10n,
      summary: '5-juror dissent + no-show slashing',
      arbitrationFeeUgnot: 500_005n,
    });
    const seats = s1.cases[caseId].seats.map((seat) => seat.juror);
    const plan: Array<1 | 2> = [
      CHOICE_RESPONDENT,
      CHOICE_RESPONDENT,
      CHOICE_RESPONDENT,
      CHOICE_CLAIMANT,
      CHOICE_CLAIMANT,
    ];
    let s = s1;
    seats.forEach((j, i) => {
      s = commitVote(s, j, caseId, computeVoteCommit(caseId, j, plan[i], `p5-${i}`));
    });
    s = advanceBlocks(s, 10n);
    // Reveal 0,1,2 (RESPONDENT) and 3 (CLAIMANT); seat 4 never reveals
    for (let i = 0; i < 4; i++) {
      s = revealVote(s, seats[i], caseId, plan[i], `p5-${i}`);
    }
    s = advanceBlocks(s, 10n);
    const fin = finalizeCase(s, DEMO_ADDRESSES.outsider, caseId);
    s = fin.state;

    expect(fin.verdict).toBe('RESPONDENT');
    expect(s.cases[caseId].totalSlashedUgnot).toBe(400_000n);
    expect(s.cases[caseId].totalDistributedUgnot).toBe(900_005n);
    // 900,005 / 3 = 300,001 rem 2 -> earliest coherent seat[0] = 300,003; seat[1] & [2] = 300,001
    expect(s.cases[caseId].seats[0].rewardUgnot).toBe(300_003n);
    expect(s.cases[caseId].seats[1].rewardUgnot).toBe(300_001n);
    expect(s.cases[caseId].seats[2].rewardUgnot).toBe(300_001n);
    expect(s.cases[caseId].seats[3].outcome).toBe('SLASHED_DISSENT');
    expect(s.cases[caseId].seats[4].outcome).toBe('SLASHED_NO_REVEAL');
    expect(s.jurors[seats[3]].availableStake).toBe(400_000n);
    expect(s.jurors[seats[4]].availableStake).toBe(400_000n);
    expect(s.jurors[seats[0]].availableStake).toBe(600_000n);
    expect(getClaimable(s, seats[0])).toBe(300_003n);
    assertGlobalConservation(s);
  });

  it('handles 1-1-1 HUNG_NO_QUORUM by slashing no-show to active revealers and refunding opener fee', () => {
    const s0 = poolOf(3);
    const { state: s1, caseId } = openCase(s0, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-hung-111',
      panelSize: 3,
      commitBlocks: 6n,
      revealBlocks: 6n,
      summary: 'Hung tie with 1 no-show',
      arbitrationFeeUgnot: 300_000n,
    });
    const seats = s1.cases[caseId].seats.map((seat) => seat.juror);
    let s = commitVote(
      s1,
      seats[0],
      caseId,
      computeVoteCommit(caseId, seats[0], CHOICE_CLAIMANT, 'h0'),
    );
    s = commitVote(
      s,
      seats[1],
      caseId,
      computeVoteCommit(caseId, seats[1], CHOICE_RESPONDENT, 'h1'),
    );
    s = advanceBlocks(s, 6n);
    s = revealVote(s, seats[0], caseId, CHOICE_CLAIMANT, 'h0');
    s = revealVote(s, seats[1], caseId, CHOICE_RESPONDENT, 'h1');
    s = advanceBlocks(s, 6n);

    const fin = finalizeCase(s, DEMO_ADDRESSES.opener, caseId);
    s = fin.state;
    expect(fin.verdict).toBe('HUNG_NO_QUORUM');
    expect(getClaimable(s, DEMO_ADDRESSES.opener)).toBe(300_000n);
    expect(s.cases[caseId].seats[0].outcome).toBe('REFUNDED_HUNG');
    expect(s.cases[caseId].seats[0].rewardUgnot).toBe(100_000n);
    expect(s.cases[caseId].seats[1].rewardUgnot).toBe(100_000n);
    expect(s.cases[caseId].seats[2].outcome).toBe('SLASHED_NO_REVEAL');
    assertGlobalConservation(s);
  });

  it('compensates opener with full fee + all slashed bonds on total 0-revealer court no-show', () => {
    const s0 = poolOf(3);
    const { state: s1, caseId } = openCase(s0, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-total-noshow',
      panelSize: 3,
      commitBlocks: 5n,
      revealBlocks: 5n,
      summary: 'Total no-show court failure',
      arbitrationFeeUgnot: 300_000n,
    });
    const sExpired = advanceBlocks(s1, 10n);
    const fin = finalizeCase(sExpired, DEMO_ADDRESSES.opener, caseId);
    expect(fin.verdict).toBe('HUNG_NO_QUORUM');
    expect(getClaimable(fin.state, DEMO_ADDRESSES.opener)).toBe(900_000n);
    expect(fin.state.cases[caseId].noShowCount).toBe(3);
    assertGlobalConservation(fin.state);
  });

  it('rejects double finalization', () => {
    const seeded = createSeededCourtState();
    expect(() => finalizeCase(seeded.state, DEMO_ADDRESSES.opener, 1)).toThrow(
      /already finalized/,
    );
  });
});

describe('3-to-5 Appeal Escalation, Fresh Disjoint Panel & Window Guards', () => {
  it('escalates finalized 3-juror Case #1 to 5 100%-disjoint fresh jurors when >=8 jurors staked', () => {
    const seeded = createSeededCourtState();
    const r1Jurors = new Set(seeded.state.cases[1].seats.map((s) => s.juror));
    const esc = appealCase(seeded.state, DEMO_ADDRESSES.respondent, 1, 500_000n);
    const appeal = esc.state.cases[esc.appealCaseId];

    expect(appeal.round).toBe(2);
    expect(appeal.panelSize).toBe(5);
    expect(appeal.parentCaseId).toBe(1);
    expect(esc.state.cases[1].appealedToCaseId).toBe(esc.appealCaseId);
    expect(getCasePhase(esc.state.cases[1], esc.state.blockHeight)).toBe('APPEALED');

    const r2Jurors = appeal.seats.map((s) => s.juror);
    expect(new Set(r2Jurors).size).toBe(5);
    for (const j of r2Jurors) {
      expect(r1Jurors.has(j)).toBe(false);
    }
    assertGlobalConservation(esc.state);
  });

  it('falls back cleanly to include prior-panel jurors if pool size is 5..7', () => {
    let s = poolOf(5);
    const opened = openCase(s, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-small-pool-appeal',
      panelSize: 3,
      commitBlocks: 5n,
      revealBlocks: 5n,
      summary: '5-juror pool appeal fallback',
      arbitrationFeeUgnot: 300_000n,
    });
    s = opened.state;
    const seats = s.cases[1].seats.map((x) => x.juror);
    seats.forEach((j, i) => {
      s = commitVote(s, j, 1, computeVoteCommit(1, j, CHOICE_CLAIMANT, `sp-${i}`));
    });
    s = advanceBlocks(s, 5n);
    seats.forEach((j, i) => {
      s = revealVote(s, j, 1, CHOICE_CLAIMANT, `sp-${i}`);
    });
    s = finalizeCase(s, DEMO_ADDRESSES.opener, 1).state;

    const esc = appealCase(s, DEMO_ADDRESSES.respondent, 1, 500_000n);
    expect(esc.state.cases[esc.appealCaseId].seats).toHaveLength(5);
    expect(new Set(esc.state.cases[esc.appealCaseId].seats.map((x) => x.juror)).size).toBe(5);
    assertGlobalConservation(esc.state);
  });

  it('blocks outsider appeal, duplicate appeal, underfunded appeal, expired appeal, and round-2 re-appeal', () => {
    const seeded = createSeededCourtState();
    expect(() => appealCase(seeded.state, DEMO_ADDRESSES.outsider, 1, 500_000n)).toThrow(
      /only claimant, respondent, or opener/,
    );
    expect(() => appealCase(seeded.state, DEMO_ADDRESSES.respondent, 1, 499_999n)).toThrow(
      /at least 500000/,
    );
    expect(() => appealCase(seeded.state, DEMO_ADDRESSES.respondent, 2, 500_000n)).toThrow(
      /unfinalized/,
    );

    const expired = advanceBlocks(seeded.state, APPEAL_WINDOW_BLOCKS + 5n);
    expect(() => appealCase(expired, DEMO_ADDRESSES.respondent, 1, 500_000n)).toThrow(
      /appeal window has expired/,
    );

    const esc = appealCase(seeded.state, DEMO_ADDRESSES.respondent, 1, 500_000n);
    expect(() => appealCase(esc.state, DEMO_ADDRESSES.claimant, 1, 500_000n)).toThrow(
      /already been appealed/,
    );

    // Finalize Round-2 appeal and confirm no Round-3 appeal is allowed
    let s = esc.state;
    const c2Id = esc.appealCaseId;
    const c2Seats = s.cases[c2Id].seats.map((x) => x.juror);
    c2Seats.forEach((j, i) => {
      s = commitVote(s, j, c2Id, computeVoteCommit(c2Id, j, CHOICE_RESPONDENT, `r2-${i}`));
    });
    s = advanceBlocks(s, 10n);
    c2Seats.forEach((j, i) => {
      s = revealVote(s, j, c2Id, CHOICE_RESPONDENT, `r2-${i}`);
    });
    s = finalizeCase(s, DEMO_ADDRESSES.respondent, c2Id).state;
    expect(() => appealCase(s, DEMO_ADDRESSES.claimant, c2Id, 500_000n)).toThrow(
      /only round-1 3-juror/,
    );
    assertGlobalConservation(s);
  });
});

describe('Gnoweb Render(path), JSON Telemetry & 6-Vector Safety Suite', () => {
  it('renders /, case/<id>, jurors, audit, safety, and 404 deterministically', () => {
    const { state } = createSeededCourtState();
    expect(renderRealm(state, '')).toContain('DisputeJury');
    expect(renderRealm(state, '/')).toContain('0 discrepancy');
    expect(renderRealm(state, 'case/1')).toContain('Case Docket #1');
    expect(renderRealm(state, 'case/999')).toContain('404');
    expect(renderRealm(state, 'jurors')).toContain('Justice Sato');
    expect(renderRealm(state, 'audit')).toContain('CASE_FINALIZED');
    expect(renderRealm(state, 'safety')).toContain('Strict 5-Bucket Conservation');
    expect(renderRealm(state, 'invalid/route')).toContain('404');
  });

  it('produces valid GetStatsJSON with 0 conservationDiscrepancy', () => {
    const { state } = createSeededCourtState();
    const parsed = JSON.parse(getStatsJSON(state));
    expect(parsed.chainId).toBe('onyx-1');
    expect(parsed.jurorCount).toBe(8);
    expect(parsed.caseCount).toBe(2);
    expect(parsed.conservationDiscrepancy).toBe(0);
  });

  it('blocks all 6 adversarial attack vectors with zero conservation discrepancy', () => {
    const { state } = createSeededCourtState();
    const results = runAdversarialSafetySuite(state);
    expect(results).toHaveLength(6);
    for (const r of results) {
      expect(r.blocked).toBe(true);
      expect(r.conservationIntact).toBe(true);
    }
  });
});

describe('Deep Economic Edge Cases, Hash-Chain Integrity & Pool Eligibility', () => {
  it('excludes a repeatedly slashed juror whose unlocked stake drops below SLASH_BOND_UGNOT until topped up', () => {
    let s = poolOf(4, 500_000n);
    // Run 2 cases where the same juror is slashed twice -> 500k -> 300k -> 100k (< 200k SlashBond)
    const targetJuror = DEMO_ADDRESSES.juror1;
    // Open Case 1
    let res = openCase(s, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-slash-drop-1',
      panelSize: 3,
      commitBlocks: 5n,
      revealBlocks: 5n,
      summary: 'Slash threshold case 1',
      arbitrationFeeUgnot: 300_000n,
    });
    s = res.state;
    // Force all seats on case 1 to not reveal -> every drawn seat loses 200k (down to 300k)
    s = advanceBlocks(s, 10n);
    s = finalizeCase(s, DEMO_ADDRESSES.opener, res.caseId).state;

    // Open Case 2 with same 4 jurors; repeat total no-show -> drawn jurors drop to 100k
    res = openCase(s, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-slash-drop-2',
      panelSize: 3,
      commitBlocks: 5n,
      revealBlocks: 5n,
      summary: 'Slash threshold case 2',
      arbitrationFeeUgnot: 300_000n,
    });
    s = res.state;
    s = advanceBlocks(s, 10n);
    s = finalizeCase(s, DEMO_ADDRESSES.opener, res.caseId).state;

    // At least 2 jurors were drawn in both cases and dropped to 100,000 ugnot (< 200,000 SlashBondUgnot)
    const ineligible = Object.values(s.jurors).filter((j) => j.availableStake < SLASH_BOND_UGNOT);
    expect(ineligible.length).toBeGreaterThanOrEqual(2);
    expect(getCourtStats(s).activeJurorCount).toBe(4 - ineligible.length);

    // Top up every depleted juror by 200,000 -> all 4 become eligible again
    for (const dep of ineligible) {
      s = registerJuror(s, dep.addr, dep.label, 200_000n).state;
    }
    expect(getCourtStats(s).activeJurorCount).toBe(4);
    expect(s.jurors[targetJuror].availableStake).toBeGreaterThanOrEqual(SLASH_BOND_UGNOT);
    assertGlobalConservation(s);
  });

  it('maintains strict SHA-256 hash-chain continuity across every audit ledger entry', () => {
    const { state } = createSeededCourtState();
    expect(state.audits.length).toBeGreaterThan(15);
    let expectedPrev = '0'.repeat(64);
    for (let i = 0; i < state.audits.length; i++) {
      const entry = state.audits[i];
      expect(entry.seq).toBe(i + 1);
      expect(entry.prevDigest).toBe(expectedPrev);
      expect(isValidHex64(entry.digest)).toBe(true);
      expectedPrev = entry.digest;
    }
    expect(state.latestAuditDigest).toBe(expectedPrev);
  });

  it('conserves exact ugnot across odd/prime fees 300,001..300,007 on 2-1 majority splits', () => {
    const primeFees = [300_001n, 300_003n, 300_005n, 300_007n];
    for (const fee of primeFees) {
      let s = poolOf(3);
      const opened = openCase(s, {
        opener: DEMO_ADDRESSES.opener,
        claimant: DEMO_ADDRESSES.claimant,
        respondent: DEMO_ADDRESSES.respondent,
        evidenceHash: `sha256:ev-prime-${fee.toString()}`,
        panelSize: 3,
        commitBlocks: 5n,
        revealBlocks: 5n,
        summary: `Prime fee ${fee.toString()}`,
        arbitrationFeeUgnot: fee,
      });
      s = opened.state;
      const seats = s.cases[1].seats.map((x) => x.juror);
      const votes: Array<1 | 2> = [CHOICE_CLAIMANT, CHOICE_CLAIMANT, CHOICE_RESPONDENT];
      seats.forEach((j, idx) => {
        s = commitVote(s, j, 1, computeVoteCommit(1, j, votes[idx], `pf-${idx}`));
      });
      s = advanceBlocks(s, 5n);
      seats.forEach((j, idx) => {
        s = revealVote(s, j, 1, votes[idx], `pf-${idx}`);
      });
      s = finalizeCase(s, DEMO_ADDRESSES.opener, 1).state;

      const totalPaid =
        s.cases[1].seats[0].rewardUgnot +
        s.cases[1].seats[1].rewardUgnot +
        s.cases[1].seats[2].rewardUgnot;
      expect(totalPaid).toBe(fee + SLASH_BOND_UGNOT);
      expect(s.cases[1].seats[0].rewardUgnot - s.cases[1].seats[1].rewardUgnot).toBe(1n);
      assertGlobalConservation(s);
    }
  });

  it('handles 5-juror 4-1 split with zero dust and awards remainder to earliest coherent revealer', () => {
    let s = poolOf(5);
    const opened = openCase(s, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-5panel-4-1',
      panelSize: 5,
      commitBlocks: 5n,
      revealBlocks: 5n,
      summary: '5-juror 4-1 split',
      arbitrationFeeUgnot: 500_003n,
    });
    s = opened.state;
    const seats = s.cases[1].seats.map((x) => x.juror);
    const votes: Array<1 | 2> = [
      CHOICE_RESPONDENT,
      CHOICE_CLAIMANT,
      CHOICE_CLAIMANT,
      CHOICE_CLAIMANT,
      CHOICE_CLAIMANT,
    ];
    seats.forEach((j, i) => {
      s = commitVote(s, j, 1, computeVoteCommit(1, j, votes[i], `s41-${i}`));
    });
    s = advanceBlocks(s, 5n);
    // Reveal dissenter seat[0] first, then coherent seat[4] first among coherent -> seat[4] gets remainder!
    s = revealVote(s, seats[0], 1, votes[0], 's41-0');
    s = revealVote(s, seats[4], 1, votes[4], 's41-4');
    s = revealVote(s, seats[1], 1, votes[1], 's41-1');
    s = revealVote(s, seats[2], 1, votes[2], 's41-2');
    s = revealVote(s, seats[3], 1, votes[3], 's41-3');
    s = finalizeCase(s, DEMO_ADDRESSES.opener, 1).state;

    // Pool = 500,003 + 200,000 = 700,003 / 4 = 175,000 rem 3 -> seat[4] gets 175,003!
    expect(s.cases[1].verdict).toBe('CLAIMANT');
    expect(s.cases[1].seats[0].outcome).toBe('SLASHED_DISSENT');
    expect(s.cases[1].seats[4].rewardUgnot).toBe(175_003n);
    expect(s.cases[1].seats[1].rewardUgnot).toBe(175_000n);
    expect(s.cases[1].seats[2].rewardUgnot).toBe(175_000n);
    expect(s.cases[1].seats[3].rewardUgnot).toBe(175_000n);
    assertGlobalConservation(s);
  });

  it('handles 3-juror 2-0-1 majority with 1 no-show cleanly (no-show slashed, 2 coherent split fee+slash)', () => {
    let s = poolOf(3);
    const opened = openCase(s, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-3panel-2-0-1',
      panelSize: 3,
      commitBlocks: 5n,
      revealBlocks: 5n,
      summary: '3-juror 2-0-1 no-show',
      arbitrationFeeUgnot: 300_000n,
    });
    s = opened.state;
    const seats = s.cases[1].seats.map((x) => x.juror);
    s = commitVote(s, seats[0], 1, computeVoteCommit(1, seats[0], CHOICE_RESPONDENT, 'n0'));
    s = commitVote(s, seats[1], 1, computeVoteCommit(1, seats[1], CHOICE_RESPONDENT, 'n1'));
    s = advanceBlocks(s, 5n);
    s = revealVote(s, seats[0], 1, CHOICE_RESPONDENT, 'n0');
    s = revealVote(s, seats[1], 1, CHOICE_RESPONDENT, 'n1');
    s = advanceBlocks(s, 5n);
    s = finalizeCase(s, DEMO_ADDRESSES.opener, 1).state;

    expect(s.cases[1].verdict).toBe('RESPONDENT');
    expect(s.cases[1].noShowCount).toBe(1);
    expect(s.cases[1].seats[0].rewardUgnot).toBe(250_000n);
    expect(s.cases[1].seats[1].rewardUgnot).toBe(250_000n);
    expect(s.cases[1].seats[2].outcome).toBe('SLASHED_NO_REVEAL');
    assertGlobalConservation(s);
  });

  it('handles 5-juror hung 2-2-1 panel by slashing no-show to 4 revealers and refunding opener', () => {
    let s = poolOf(5);
    const opened = openCase(s, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-5panel-hung-221',
      panelSize: 5,
      commitBlocks: 5n,
      revealBlocks: 5n,
      summary: '5-juror 2-2-1 hung',
      arbitrationFeeUgnot: 500_000n,
    });
    s = opened.state;
    const seats = s.cases[1].seats.map((x) => x.juror);
    const votes: Array<1 | 2> = [
      CHOICE_CLAIMANT,
      CHOICE_CLAIMANT,
      CHOICE_RESPONDENT,
      CHOICE_RESPONDENT,
    ];
    for (let i = 0; i < 4; i++) {
      s = commitVote(s, seats[i], 1, computeVoteCommit(1, seats[i], votes[i], `h5-${i}`));
    }
    s = advanceBlocks(s, 5n);
    for (let i = 0; i < 4; i++) {
      s = revealVote(s, seats[i], 1, votes[i], `h5-${i}`);
    }
    s = advanceBlocks(s, 5n);
    s = finalizeCase(s, DEMO_ADDRESSES.opener, 1).state;

    expect(s.cases[1].verdict).toBe('HUNG_NO_QUORUM');
    expect(getClaimable(s, DEMO_ADDRESSES.opener)).toBe(500_000n);
    for (let i = 0; i < 4; i++) {
      expect(s.cases[1].seats[i].outcome).toBe('REFUNDED_HUNG');
      expect(s.cases[1].seats[i].rewardUgnot).toBe(50_000n);
    }
    expect(s.cases[1].seats[4].outcome).toBe('SLASHED_NO_REVEAL');
    assertGlobalConservation(s);
  });

  it('allows one juror to participate concurrently across two open cases if availableStake >= 400k', () => {
    let s = poolOf(3, 600_000n);
    const o1 = openCase(s, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-concurrent-1',
      panelSize: 3,
      commitBlocks: 10n,
      revealBlocks: 10n,
      summary: 'Concurrent case 1',
      arbitrationFeeUgnot: 300_000n,
    });
    s = o1.state;
    const o2 = openCase(s, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-concurrent-2',
      panelSize: 3,
      commitBlocks: 10n,
      revealBlocks: 10n,
      summary: 'Concurrent case 2',
      arbitrationFeeUgnot: 300_000n,
    });
    s = o2.state;
    expect(s.jurors[DEMO_ADDRESSES.juror1].lockedStake).toBe(400_000n);
    expect(s.jurors[DEMO_ADDRESSES.juror1].availableStake).toBe(200_000n);
    expect(getCourtStats(s).totalLockedStakeUgnot).toBe(1_200_000n);
    assertGlobalConservation(s);
  });

  it('rejects invalid window bounds, empty evidence hash, short summary, and invalid block advance', () => {
    const s = poolOf(3);
    expect(() => advanceBlocks(s, 0n)).toThrow(/1\.\.100000/);
    expect(() => advanceBlocks(s, 100_001n)).toThrow(/1\.\.100000/);
    expect(() =>
      openCase(s, {
        opener: DEMO_ADDRESSES.opener,
        claimant: DEMO_ADDRESSES.claimant,
        respondent: DEMO_ADDRESSES.respondent,
        evidenceHash: 'short',
        panelSize: 3,
        commitBlocks: 10n,
        revealBlocks: 10n,
        summary: 'Valid summary',
        arbitrationFeeUgnot: 300_000n,
      }),
    ).toThrow(/6\.\.128/);
    expect(() =>
      openCase(s, {
        opener: DEMO_ADDRESSES.opener,
        claimant: DEMO_ADDRESSES.claimant,
        respondent: DEMO_ADDRESSES.respondent,
        evidenceHash: 'sha256:valid-hash',
        panelSize: 3,
        commitBlocks: 0n,
        revealBlocks: 10n,
        summary: 'Valid summary',
        arbitrationFeeUgnot: 300_000n,
      }),
    ).toThrow(/commitBlocks/);
    expect(() =>
      openCase(s, {
        opener: DEMO_ADDRESSES.opener,
        claimant: DEMO_ADDRESSES.claimant,
        respondent: DEMO_ADDRESSES.respondent,
        evidenceHash: 'sha256:valid-hash',
        panelSize: 3,
        commitBlocks: 10n,
        revealBlocks: 0n,
        summary: 'Valid summary',
        arbitrationFeeUgnot: 300_000n,
      }),
    ).toThrow(/revealBlocks/);
    expect(() =>
      openCase(s, {
        opener: DEMO_ADDRESSES.opener,
        claimant: DEMO_ADDRESSES.claimant,
        respondent: DEMO_ADDRESSES.respondent,
        evidenceHash: 'sha256:valid-hash',
        panelSize: 3,
        commitBlocks: 10n,
        revealBlocks: 10n,
        summary: 'abc',
        arbitrationFeeUgnot: 300_000n,
      }),
    ).toThrow(/4\.\.140/);
  });

  it('rejects commit/reveal/finalize/appeal on nonexistent case IDs and unstake on unknown juror', () => {
    const s = poolOf(3);
    expect(() => commitVote(s, DEMO_ADDRESSES.juror1, 99, 'a'.repeat(64))).toThrow(
      /case not found/,
    );
    expect(() => revealVote(s, DEMO_ADDRESSES.juror1, 99, CHOICE_CLAIMANT, 'x')).toThrow(
      /case not found/,
    );
    expect(() => finalizeCase(s, DEMO_ADDRESSES.opener, 99)).toThrow(/case not found/);
    expect(() => appealCase(s, DEMO_ADDRESSES.claimant, 99, 500_000n)).toThrow(/case not found/);
    expect(() => unstakeJuror(s, DEMO_ADDRESSES.outsider)).toThrow(/not registered/);
  });

  it('allows claimant and opener (not only respondent) to appeal a finalized round-1 3-juror case', () => {
    const sA = createSeededCourtState().state;
    const escClaimant = appealCase(sA, DEMO_ADDRESSES.claimant, 1, 500_000n);
    expect(escClaimant.state.cases[escClaimant.appealCaseId].panelSize).toBe(5);
    assertGlobalConservation(escClaimant.state);

    const sB = createSeededCourtState().state;
    const escOpener = appealCase(sB, DEMO_ADDRESSES.opener, 1, 500_000n);
    expect(escOpener.state.cases[escOpener.appealCaseId].panelSize).toBe(5);
    assertGlobalConservation(escOpener.state);
  });

  it('accumulates claimable rewards across multiple cases before single CEI Claim()', () => {
    let s = poolOf(3, 800_000n);
    for (let round = 1; round <= 2; round++) {
      const opened = openCase(s, {
        opener: DEMO_ADDRESSES.opener,
        claimant: DEMO_ADDRESSES.claimant,
        respondent: DEMO_ADDRESSES.respondent,
        evidenceHash: `sha256:ev-multi-${round}`,
        panelSize: 3,
        commitBlocks: 5n,
        revealBlocks: 5n,
        summary: `Multi case ${round}`,
        arbitrationFeeUgnot: 300_000n,
      });
      s = opened.state;
      const cid = opened.caseId;
      const seats = s.cases[cid].seats.map((x) => x.juror);
      seats.forEach((j, i) => {
        s = commitVote(s, j, cid, computeVoteCommit(cid, j, CHOICE_CLAIMANT, `m-${round}-${i}`));
      });
      s = advanceBlocks(s, 5n);
      seats.forEach((j, i) => {
        s = revealVote(s, j, cid, CHOICE_CLAIMANT, `m-${round}-${i}`);
      });
      s = finalizeCase(s, DEMO_ADDRESSES.opener, cid).state;
    }
    // Each of the 3 jurors earned 100,000 * 2 = 200,000 ugnot across both cases
    expect(getClaimable(s, DEMO_ADDRESSES.juror1)).toBe(200_000n);
    const withdrawn = claim(s, DEMO_ADDRESSES.juror1);
    expect(withdrawn.amountUgnot).toBe(200_000n);
    expect(getClaimed(withdrawn.state, DEMO_ADDRESSES.juror1)).toBe(200_000n);
    assertGlobalConservation(withdrawn.state);
  });

  it('rejects empty salt and overly long salt during RevealVote', () => {
    const s0 = poolOf(3);
    const { state, caseId } = openCase(s0, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-salt-len',
      panelSize: 3,
      commitBlocks: 5n,
      revealBlocks: 5n,
      summary: 'Salt length test',
      arbitrationFeeUgnot: 300_000n,
    });
    const j0 = state.cases[caseId].seats[0].juror;
    let s = commitVote(state, j0, caseId, computeVoteCommit(caseId, j0, CHOICE_CLAIMANT, 'ok'));
    s = advanceBlocks(s, 5n);
    expect(() => revealVote(s, j0, caseId, CHOICE_CLAIMANT, '')).toThrow(/1\.\.128/);
    expect(() => revealVote(s, j0, caseId, CHOICE_CLAIMANT, 'x'.repeat(129))).toThrow(/1\.\.128/);
  });

  it('normalizes uppercase commitHex to lowercase 64-char hex', () => {
    const s0 = poolOf(3);
    const { state, caseId } = openCase(s0, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-upper-hex',
      panelSize: 3,
      commitBlocks: 5n,
      revealBlocks: 5n,
      summary: 'Uppercase hex normalization',
      arbitrationFeeUgnot: 300_000n,
    });
    const j0 = state.cases[caseId].seats[0].juror;
    const h = computeVoteCommit(caseId, j0, CHOICE_CLAIMANT, 'case-hex');
    let s = commitVote(state, j0, caseId, h.toUpperCase());
    expect(s.cases[caseId].seats[0].commitHex).toBe(h);
    s = advanceBlocks(s, 5n);
    s = revealVote(s, j0, caseId, CHOICE_CLAIMANT, 'case-hex');
    expect(s.cases[caseId].seats[0].revealed).toBe(true);
  });

  it('keeps state immutable across failed mutations (no partial state corruption)', () => {
    const { state } = createSeededCourtState();
    const beforeStats = getStatsJSON(state);
    expect(() => appealCase(state, DEMO_ADDRESSES.outsider, 1, 500_000n)).toThrow();
    expect(() => unstakeJuror(state, state.cases[2].seats[0].juror)).toThrow();
    expect(getStatsJSON(state)).toBe(beforeStats);
  });

  it('renders open active case with SEALED and Pending states in Render("case/2")', () => {
    const { state } = createSeededCourtState();
    const md = renderRealm(state, 'case/2');
    expect(md).toContain('Case Docket #2');
    expect(md).toContain('COMMIT');
    expect(md).toContain('SEALED');
  });

  it('verifies deterministic draw seed changes when block height, caseId, or evidenceHash changes', () => {
    const a = computeDrawSeed(1, 1000n, 'sha256:ev-a', 0);
    const b = computeDrawSeed(2, 1000n, 'sha256:ev-a', 0);
    const c = computeDrawSeed(1, 1001n, 'sha256:ev-a', 0);
    const d = computeDrawSeed(1, 1000n, 'sha256:ev-b', 0);
    expect(new Set([a, b, c, d]).size).toBe(4);
  });

  it('tracks exact cumulative slashed across settled + newly finalized cases', () => {
    const seeded = createSeededCourtState();
    let s = seeded.state;
    expect(getCourtStats(s).totalSlashedUgnot).toBe(200_000n);
    // Let Case #2 expire with 3 no-shows -> +600,000 slashed -> total 800,000
    s = advanceBlocks(s, 20n);
    s = finalizeCase(s, DEMO_ADDRESSES.opener, 2).state;
    expect(getCourtStats(s).totalSlashedUgnot).toBe(800_000n);
    assertGlobalConservation(s);
  });

  it('allows zero-balance unstake rejection for already-unstaked juror', () => {
    let s = registerJuror(createEmptyCourtState(), DEMO_ADDRESSES.juror1, 'J1', 500_000n).state;
    s = unstakeJuror(s, DEMO_ADDRESSES.juror1).state;
    expect(() => unstakeJuror(s, DEMO_ADDRESSES.juror1)).toThrow(/no available stake/);
  });

  it('rejects AppealCase when caller is not a valid address or panelSize 5 original case', () => {
    let s = poolOf(5);
    const o = openCase(s, {
      opener: DEMO_ADDRESSES.opener,
      claimant: DEMO_ADDRESSES.claimant,
      respondent: DEMO_ADDRESSES.respondent,
      evidenceHash: 'sha256:ev-direct-5',
      panelSize: 5,
      commitBlocks: 5n,
      revealBlocks: 5n,
      summary: 'Direct 5-juror supreme court',
      arbitrationFeeUgnot: 500_000n,
    });
    s = o.state;
    s = advanceBlocks(s, 10n);
    s = finalizeCase(s, DEMO_ADDRESSES.opener, 1).state;
    expect(() => appealCase(s, DEMO_ADDRESSES.claimant, 1, 500_000n)).toThrow(
      /only round-1 3-juror/,
    );
  });

  it('rejects Claim() for invalid address or zero claimable address', () => {
    const s = createEmptyCourtState();
    expect(() => claim(s, 'bad-addr')).toThrow(/invalid caller/);
    expect(() => claim(s, DEMO_ADDRESSES.outsider)).toThrow(/no claimable/);
  });

  it('advances block height cleanly and transitions case phases COMMIT -> REVEAL -> READY_FINALIZE', () => {
    const { state } = createSeededCourtState();
    expect(getCasePhase(state.cases[2], state.blockHeight)).toBe('COMMIT');
    const inReveal = advanceBlocks(state, 10n);
    expect(getCasePhase(inReveal.cases[2], inReveal.blockHeight)).toBe('REVEAL');
    const ready = advanceBlocks(inReveal, 10n);
    expect(getCasePhase(ready.cases[2], ready.blockHeight)).toBe('READY_FINALIZE');
  });

  it('rejects duplicate commit after case is finalized', () => {
    const { state } = createSeededCourtState();
    const j0 = state.cases[1].seats[0].juror;
    expect(() => commitVote(state, j0, 1, 'a'.repeat(64))).toThrow(/already finalized/);
  });

  it('rejects reveal after case is finalized', () => {
    const { state } = createSeededCourtState();
    const j0 = state.cases[1].seats[0].juror;
    expect(() => revealVote(state, j0, 1, CHOICE_CLAIMANT, 'x')).toThrow(/already finalized/);
  });
});
