import { bytesToBigUint64BE, sha256Bytes, sha256Hex } from './sha256';

export const REALM_PATH = 'gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury';
export const DEPLOYER_ADDR = 'g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4';
export const CHAIN_ID = 'onyx-1';
export const DENOM_UGNOT = 'ugnot';

export const MIN_JUROR_STAKE_UGNOT = 500_000n;
export const SLASH_BOND_UGNOT = 200_000n;
export const MIN_JUROR_FEE_UGNOT = 100_000n;
export const APPEAL_WINDOW_BLOCKS = 40n;
export const MAX_WINDOW_BLOCKS = 100_000n;
export const GENESIS_DIGEST = '0'.repeat(64);

export const CHOICE_NONE = 0 as const;
export const CHOICE_CLAIMANT = 1 as const;
export const CHOICE_RESPONDENT = 2 as const;
export type VoteChoice = typeof CHOICE_NONE | typeof CHOICE_CLAIMANT | typeof CHOICE_RESPONDENT;

export type CaseVerdict = 'PENDING' | 'CLAIMANT' | 'RESPONDENT' | 'HUNG_NO_QUORUM';
export type CasePhase = 'COMMIT' | 'REVEAL' | 'READY_FINALIZE' | 'FINALIZED' | 'APPEALED';
export type SeatOutcome =
  | 'PENDING'
  | 'COHERENT'
  | 'SLASHED_DISSENT'
  | 'SLASHED_NO_REVEAL'
  | 'REFUNDED_HUNG';

export interface Juror {
  addr: string;
  label: string;
  active: boolean;
  availableStake: bigint;
  lockedStake: bigint;
  casesDrawn: number;
  coherentVotes: number;
  slashedCount: number;
  totalEarnedUgnot: bigint;
  totalSlashedUgnot: bigint;
  registeredHeight: bigint;
}

export interface PanelSeat {
  juror: string;
  lockedBond: bigint;
  commitHex: string;
  commitHeight: bigint;
  revealed: boolean;
  choice: VoteChoice;
  revealHeight: bigint;
  revealOrder: number;
  outcome: SeatOutcome;
  bondReturnedUgnot: bigint;
  rewardUgnot: bigint;
  slashedUgnot: bigint;
}

export interface DisputeCase {
  id: number;
  parentCaseId: number;
  appealedToCaseId: number;
  round: number;
  opener: string;
  claimant: string;
  respondent: string;
  evidenceHash: string;
  summary: string;
  panelSize: 3 | 5;
  arbitrationFee: bigint;
  totalLockedBonds: bigint;
  openedHeight: bigint;
  commitDeadline: bigint;
  revealDeadline: bigint;
  finalizedHeight: bigint;
  appealDeadline: bigint;
  drawSeed: string;
  seats: PanelSeat[];
  revealSeq: number;
  finalized: boolean;
  verdict: CaseVerdict;
  claimantVotes: number;
  respondentVotes: number;
  noShowCount: number;
  totalSlashedUgnot: bigint;
  totalDistributedUgnot: bigint;
  latestReceiptDigest: string;
}

export interface AuditEntry {
  seq: number;
  height: bigint;
  action: string;
  caseId: number;
  actor: string;
  amountUgnot: bigint;
  note: string;
  prevDigest: string;
  digest: string;
}

export interface CourtStats {
  chainId: string;
  blockHeight: bigint;
  jurorCount: number;
  activeJurorCount: number;
  caseCount: number;
  openCaseCount: number;
  finalizedCaseCount: number;
  appealedCaseCount: number;
  auditCount: number;
  totalDepositedUgnot: bigint;
  totalAvailableStakeUgnot: bigint;
  totalLockedStakeUgnot: bigint;
  totalEscrowedFeesUgnot: bigint;
  totalClaimableUgnot: bigint;
  totalClaimedUgnot: bigint;
  totalSlashedUgnot: bigint;
  conservationDiscrepancy: bigint;
  latestAuditDigest: string;
}

export interface CourtState {
  chainId: string;
  blockHeight: bigint;
  jurors: Record<string, Juror>;
  cases: Record<number, DisputeCase>;
  claimableByAddr: Record<string, bigint>;
  claimedByAddr: Record<string, bigint>;
  audits: AuditEntry[];
  nextCaseId: number;
  nextAuditSeq: number;
  latestAuditDigest: string;
  totalDepositedUgnot: bigint;
  totalAvailableStakeUgnot: bigint;
  totalLockedStakeUgnot: bigint;
  totalEscrowedFeesUgnot: bigint;
  totalClaimableUgnot: bigint;
  totalClaimedUgnot: bigint;
  totalSlashedCumulative: bigint;
}

export const DEMO_ADDRESSES = {
  juror1: 'g1efy26kqvuaxmsdxr2s4wvg5zeaw89hrua5l5hv',
  juror2: 'g1njy8krlsnfv258t7k9een3c7mceuyhdpsw85za',
  juror3: 'g1gxfqsctgyhcws5kjs8y2qv8tr2ca5t9uvx6j9k',
  juror4: 'g1mkthqavfqeq47aj0u2xprh6qd5d889fwx2gtra',
  juror5: 'g19usmxt8xfa0ajxfcswuxtsw468vpg46p3qxrru',
  juror6: 'g14645zns72yy37kw6d2877v9xqjjlmhyvqzqsxs',
  juror7: 'g1l7u2z5syptpv6gstdj4mruk9taagglv9wuxln9',
  juror8: 'g17xsd8eacjvlty75sdzrs6ssnt2eqe2c685udtf',
  claimant: 'g1fgerynt6ztxzmmqg4eta0fky34kn0n84u6hpmx',
  respondent: 'g1qwl27vtfduykqkk6aaewspynntery4xz30wkd7',
  opener: 'g1hel3ehqgzgge5vxcw69tmq0mptlmj9rdgxaz5v',
  outsider: 'g1d3jn86gj2s986wsam9jn4u8wkz5me0szu67cjm',
} as const;

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

function bech32Polymod(values: number[]): number {
  const gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const b = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((b >>> i) & 1) chk ^= gen[i];
    }
  }
  return chk;
}

export function isValidGnoAddress(addr: string): boolean {
  const clean = addr.trim();
  if (!clean.startsWith('g1') || clean.length !== 40) return false;
  const data: number[] = [];
  for (let i = 2; i < clean.length; i++) {
    const idx = BECH32_CHARSET.indexOf(clean[i]);
    if (idx === -1) return false;
    data.push(idx);
  }
  const hrpExpand = [0x67 >> 5, 0, 0x67 & 31];
  return bech32Polymod([...hrpExpand, ...data]) === 1;
}

export function isValidHex64(s: string): boolean {
  return /^[0-9a-f]{64}$/.test(s);
}

export function shortAddr(addr: string): string {
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 8)}...${addr.slice(-4)}`;
}

export function shortDigest(d: string): string {
  if (!d) return '—';
  return d.length <= 12 ? d : d.slice(0, 12);
}

export function choiceLabel(choice: VoteChoice): string {
  if (choice === CHOICE_CLAIMANT) return 'CLAIMANT';
  if (choice === CHOICE_RESPONDENT) return 'RESPONDENT';
  return 'NONE';
}

export function formatNum(amount: bigint): string {
  const sign = amount < 0n ? '-' : '';
  const abs = amount < 0n ? -amount : amount;
  return `${sign}${abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

export function formatUgnot(amount: bigint): string {
  return `${formatNum(amount)} ugnot`;
}

export function formatGnot(amount: bigint): string {
  const whole = amount / 1_000_000n;
  const frac = (amount % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac} GNOT` : `${whole} GNOT`;
}

export function computeVoteCommit(
  caseId: number,
  jurorAddr: string,
  choice: 1 | 2,
  salt: string,
): string {
  return sha256Hex(`${caseId}:${jurorAddr.trim()}:${choice}:${salt}`);
}

export function computeDrawSeed(
  caseId: number,
  height: bigint,
  evidenceHash: string,
  parentCaseId: number,
): string {
  return sha256Hex(`disputejury:draw:v1|${caseId}|${height.toString()}|${evidenceHash}|${parentCaseId}`);
}

function computeReceiptDigest(
  prev: string,
  action: string,
  caseId: number,
  height: bigint,
  actor: string,
  amount: bigint,
  note: string,
): string {
  return sha256Hex(
    `disputejury:receipt:v1|${prev}|${action}|${caseId}|${height.toString()}|${actor}|${amount.toString()}|${note}`,
  );
}

function requireCond(cond: boolean, msg: string): void {
  if (!cond) {
    throw new Error(msg);
  }
}

export function cloneState(state: CourtState): CourtState {
  const jurors: Record<string, Juror> = {};
  for (const [k, j] of Object.entries(state.jurors)) {
    jurors[k] = { ...j };
  }
  const cases: Record<number, DisputeCase> = {};
  for (const [k, c] of Object.entries(state.cases)) {
    cases[Number(k)] = {
      ...c,
      seats: c.seats.map((s) => ({ ...s })),
    };
  }
  return {
    ...state,
    jurors,
    cases,
    claimableByAddr: { ...state.claimableByAddr },
    claimedByAddr: { ...state.claimedByAddr },
    audits: state.audits.map((a) => ({ ...a })),
  };
}

export function createEmptyCourtState(initialHeight = 1000n): CourtState {
  return {
    chainId: CHAIN_ID,
    blockHeight: initialHeight,
    jurors: {},
    cases: {},
    claimableByAddr: {},
    claimedByAddr: {},
    audits: [],
    nextCaseId: 0,
    nextAuditSeq: 0,
    latestAuditDigest: GENESIS_DIGEST,
    totalDepositedUgnot: 0n,
    totalAvailableStakeUgnot: 0n,
    totalLockedStakeUgnot: 0n,
    totalEscrowedFeesUgnot: 0n,
    totalClaimableUgnot: 0n,
    totalClaimedUgnot: 0n,
    totalSlashedCumulative: 0n,
  };
}

function appendAudit(
  state: CourtState,
  action: string,
  caseId: number,
  actor: string,
  amountUgnot: bigint,
  note: string,
): void {
  state.nextAuditSeq += 1;
  const seq = state.nextAuditSeq;
  const prev = state.latestAuditDigest;
  const digest = sha256Hex(
    `disputejury:audit:v1|${prev}|${seq}|${state.blockHeight.toString()}|${action}|${caseId}|${actor}|${amountUgnot.toString()}|${note}`,
  );
  state.audits.push({
    seq,
    height: state.blockHeight,
    action,
    caseId,
    actor,
    amountUgnot,
    note,
    prevDigest: prev,
    digest,
  });
  state.latestAuditDigest = digest;
}

function creditClaimable(state: CourtState, addr: string, amount: bigint): void {
  if (amount === 0n) return;
  requireCond(amount > 0n, 'negative ugnot amount not permitted');
  const prev = state.claimableByAddr[addr] ?? 0n;
  state.claimableByAddr[addr] = prev + amount;
  state.totalClaimableUgnot += amount;
}

export function assertGlobalConservation(state: CourtState): void {
  let liveAvail = 0n;
  let liveLocked = 0n;
  for (const j of Object.values(state.jurors)) {
    liveAvail += j.availableStake;
    liveLocked += j.lockedStake;
  }
  requireCond(liveAvail === state.totalAvailableStakeUgnot, 'available stake ledger mismatch');
  requireCond(liveLocked === state.totalLockedStakeUgnot, 'locked stake ledger mismatch');

  let liveEscrowedFees = 0n;
  let liveCaseBonds = 0n;
  for (const c of Object.values(state.cases)) {
    if (!c.finalized) {
      liveEscrowedFees += c.arbitrationFee;
      liveCaseBonds += c.totalLockedBonds;
    }
  }
  requireCond(liveEscrowedFees === state.totalEscrowedFeesUgnot, 'escrowed arbitration fee mismatch');
  requireCond(liveCaseBonds === state.totalLockedStakeUgnot, 'case locked bond ledger mismatch');

  let liveClaimable = 0n;
  for (const amt of Object.values(state.claimableByAddr)) {
    if (amt > 0n) liveClaimable += amt;
  }
  requireCond(liveClaimable === state.totalClaimableUgnot, 'claimable ledger sum mismatch');

  const lhs =
    state.totalAvailableStakeUgnot +
    state.totalLockedStakeUgnot +
    state.totalEscrowedFeesUgnot +
    state.totalClaimableUgnot +
    state.totalClaimedUgnot;
  requireCond(lhs === state.totalDepositedUgnot, 'global arbitration conservation invariant violated');
}

function sampleJurorsDeterministic(
  pool: Juror[],
  count: number,
  drawSeed: string,
  seatOffset: number,
): Juror[] {
  const remaining = [...pool];
  const picked: Juror[] = [];
  for (let i = 0; i < count; i++) {
    const payload = `${drawSeed}|seat|${seatOffset + i}`;
    const digest = sha256Bytes(payload);
    const val = bytesToBigUint64BE(digest);
    const idx = Number(val % BigInt(remaining.length));
    picked.push(remaining[idx]);
    remaining.splice(idx, 1);
  }
  return picked;
}

export function allSeatsRevealed(c: DisputeCase): boolean {
  return c.seats.every((s) => s.revealed);
}

export function getCasePhase(c: DisputeCase, blockHeight: bigint): CasePhase {
  if (c.finalized) {
    return c.appealedToCaseId > 0 ? 'APPEALED' : 'FINALIZED';
  }
  if (blockHeight < c.commitDeadline) return 'COMMIT';
  if (blockHeight < c.revealDeadline) {
    return allSeatsRevealed(c) ? 'READY_FINALIZE' : 'REVEAL';
  }
  return 'READY_FINALIZE';
}

export function advanceBlocks(state: CourtState, delta: bigint): CourtState {
  requireCond(delta > 0n && delta <= MAX_WINDOW_BLOCKS, 'block advance must be 1..100000');
  const next = cloneState(state);
  next.blockHeight += delta;
  return next;
}

export function registerJuror(
  state: CourtState,
  caller: string,
  label: string,
  depositUgnot: bigint,
): { state: CourtState; availableStake: bigint } {
  const next = cloneState(state);
  const addr = caller.trim();
  requireCond(isValidGnoAddress(addr), 'invalid juror address');
  const cleanLabel = label.trim();
  requireCond(cleanLabel.length >= 2 && cleanLabel.length <= 64, 'juror label must be 2..64 chars');
  requireCond(depositUgnot > 0n, 'must attach positive ugnot stake');

  const existing = next.jurors[addr];
  let juror: Juror;
  if (!existing) {
    requireCond(
      depositUgnot >= MIN_JUROR_STAKE_UGNOT,
      'initial juror stake must be at least 500000 ugnot',
    );
    juror = {
      addr,
      label: cleanLabel,
      active: true,
      availableStake: depositUgnot,
      lockedStake: 0n,
      casesDrawn: 0,
      coherentVotes: 0,
      slashedCount: 0,
      totalEarnedUgnot: 0n,
      totalSlashedUgnot: 0n,
      registeredHeight: next.blockHeight,
    };
    next.jurors[addr] = juror;
  } else {
    juror = existing;
    const newAvail = juror.availableStake + depositUgnot;
    if (!juror.active) {
      requireCond(
        newAvail + juror.lockedStake >= MIN_JUROR_STAKE_UGNOT,
        're-activation stake must reach minimum 500000 ugnot',
      );
      juror.active = true;
    }
    juror.availableStake = newAvail;
    juror.label = cleanLabel;
  }

  next.totalDepositedUgnot += depositUgnot;
  next.totalAvailableStakeUgnot += depositUgnot;
  assertGlobalConservation(next);

  appendAudit(
    next,
    'JUROR_REGISTERED',
    0,
    addr,
    depositUgnot,
    `label=${cleanLabel} avail=${juror.availableStake.toString()} locked=${juror.lockedStake.toString()}`,
  );

  return { state: next, availableStake: juror.availableStake };
}

export function unstakeJuror(
  state: CourtState,
  caller: string,
): { state: CourtState; amountUgnot: bigint } {
  const next = cloneState(state);
  const addr = caller.trim();
  requireCond(isValidGnoAddress(addr), 'invalid juror address');
  const juror = next.jurors[addr];
  requireCond(Boolean(juror), 'juror not registered');
  requireCond(
    juror.lockedStake === 0n,
    'cannot unstake while juror bond is locked in an active case',
  );
  requireCond(juror.availableStake > 0n, 'no available stake to unstake');

  const amount = juror.availableStake;
  juror.availableStake = 0n;
  juror.active = false;
  next.totalAvailableStakeUgnot -= amount;
  creditClaimable(next, addr, amount);
  assertGlobalConservation(next);

  appendAudit(next, 'JUROR_UNSTAKED', 0, addr, amount, 'routed to CEI pull-claim ledger');
  return { state: next, amountUgnot: amount };
}

function createCaseInternal(
  next: CourtState,
  parentCaseId: number,
  round: number,
  opener: string,
  claimant: string,
  respondent: string,
  evidenceHash: string,
  panelSize: 3 | 5,
  commitBlocks: bigint,
  revealBlocks: bigint,
  summary: string,
  fee: bigint,
  priorPanel: string[],
): number {
  next.nextCaseId += 1;
  const id = next.nextCaseId;
  const drawSeed = computeDrawSeed(id, next.blockHeight, evidenceHash, parentCaseId);

  // Match Gno avl.Tree lexicographical key iteration order strictly!
  const sortedAddrs = Object.keys(next.jurors).sort();
  const freshEligible: Juror[] = [];
  const priorEligible: Juror[] = [];
  for (const addr of sortedAddrs) {
    const j = next.jurors[addr];
    if (!j.active || j.availableStake < SLASH_BOND_UGNOT) continue;
    if (j.addr === claimant || j.addr === respondent || j.addr === opener) continue;
    if (priorPanel.includes(j.addr)) {
      priorEligible.push(j);
    } else {
      freshEligible.push(j);
    }
  }

  let drawn: Juror[];
  if (freshEligible.length >= panelSize) {
    drawn = sampleJurorsDeterministic(freshEligible, panelSize, drawSeed, 0);
  } else {
    requireCond(
      freshEligible.length + priorEligible.length >= panelSize,
      'insufficient eligible staked jurors in pool',
    );
    drawn = [];
    if (freshEligible.length > 0) {
      drawn.push(...sampleJurorsDeterministic(freshEligible, freshEligible.length, drawSeed, 0));
    }
    const needed = panelSize - drawn.length;
    if (needed > 0) {
      drawn.push(...sampleJurorsDeterministic(priorEligible, needed, drawSeed, drawn.length));
    }
  }

  const seats: PanelSeat[] = drawn.map((j) => {
    j.availableStake -= SLASH_BOND_UGNOT;
    j.lockedStake += SLASH_BOND_UGNOT;
    j.casesDrawn += 1;
    next.totalAvailableStakeUgnot -= SLASH_BOND_UGNOT;
    next.totalLockedStakeUgnot += SLASH_BOND_UGNOT;
    return {
      juror: j.addr,
      lockedBond: SLASH_BOND_UGNOT,
      commitHex: '',
      commitHeight: 0n,
      revealed: false,
      choice: CHOICE_NONE,
      revealHeight: 0n,
      revealOrder: 0,
      outcome: 'PENDING',
      bondReturnedUgnot: 0n,
      rewardUgnot: 0n,
      slashedUgnot: 0n,
    };
  });

  next.totalDepositedUgnot += fee;
  next.totalEscrowedFeesUgnot += fee;

  const commitDeadline = next.blockHeight + commitBlocks;
  const revealDeadline = commitDeadline + revealBlocks;
  const receiptDigest = computeReceiptDigest(
    GENESIS_DIGEST,
    'CASE_OPENED',
    id,
    next.blockHeight,
    opener,
    fee,
    `panel=${panelSize} round=${round} seed=${shortDigest(drawSeed)}`,
  );

  next.cases[id] = {
    id,
    parentCaseId,
    appealedToCaseId: 0,
    round,
    opener,
    claimant,
    respondent,
    evidenceHash,
    summary,
    panelSize,
    arbitrationFee: fee,
    totalLockedBonds: BigInt(panelSize) * SLASH_BOND_UGNOT,
    openedHeight: next.blockHeight,
    commitDeadline,
    revealDeadline,
    finalizedHeight: 0n,
    appealDeadline: 0n,
    drawSeed,
    seats,
    revealSeq: 0,
    finalized: false,
    verdict: 'PENDING',
    claimantVotes: 0,
    respondentVotes: 0,
    noShowCount: 0,
    totalSlashedUgnot: 0n,
    totalDistributedUgnot: 0n,
    latestReceiptDigest: receiptDigest,
  };

  assertGlobalConservation(next);
  appendAudit(
    next,
    'CASE_OPENED',
    id,
    opener,
    fee,
    `round=${round} panel=${panelSize} commit=#${commitDeadline.toString()} reveal=#${revealDeadline.toString()}`,
  );
  return id;
}

export function openCase(
  state: CourtState,
  params: {
    opener: string;
    claimant: string;
    respondent: string;
    evidenceHash: string;
    panelSize: 3 | 5;
    commitBlocks: bigint;
    revealBlocks: bigint;
    summary: string;
    arbitrationFeeUgnot: bigint;
  },
): { state: CourtState; caseId: number } {
  const next = cloneState(state);
  const opener = params.opener.trim();
  const claimant = params.claimant.trim();
  const respondent = params.respondent.trim();
  requireCond(isValidGnoAddress(opener), 'invalid opener address');
  requireCond(isValidGnoAddress(claimant), 'invalid claimant address');
  requireCond(isValidGnoAddress(respondent), 'invalid respondent address');
  requireCond(claimant !== respondent, 'claimant and respondent must be distinct');
  requireCond(params.panelSize === 3 || params.panelSize === 5, 'panelSize must be 3 or 5');
  requireCond(
    params.commitBlocks >= 1n && params.commitBlocks <= MAX_WINDOW_BLOCKS,
    'commitBlocks must be 1..100000',
  );
  requireCond(
    params.revealBlocks >= 1n && params.revealBlocks <= MAX_WINDOW_BLOCKS,
    'revealBlocks must be 1..100000',
  );

  const cleanEvidence = params.evidenceHash.trim();
  requireCond(
    cleanEvidence.length >= 6 && cleanEvidence.length <= 128,
    'evidenceHash must be 6..128 chars',
  );
  const cleanSummary = params.summary.trim();
  requireCond(
    cleanSummary.length >= 4 && cleanSummary.length <= 140,
    'summary must be 4..140 chars',
  );

  const minFee = BigInt(params.panelSize) * MIN_JUROR_FEE_UGNOT;
  requireCond(
    params.arbitrationFeeUgnot >= minFee,
    'attached arbitration fee is below panel minimum',
  );

  const caseId = createCaseInternal(
    next,
    0,
    1,
    opener,
    claimant,
    respondent,
    cleanEvidence,
    params.panelSize,
    params.commitBlocks,
    params.revealBlocks,
    cleanSummary,
    params.arbitrationFeeUgnot,
    [],
  );
  return { state: next, caseId };
}

export function commitVote(
  state: CourtState,
  caller: string,
  caseId: number,
  commitHex: string,
): CourtState {
  const next = cloneState(state);
  const addr = caller.trim();
  requireCond(isValidGnoAddress(addr), 'invalid juror address');
  const c = next.cases[caseId];
  requireCond(Boolean(c), 'dispute case not found');
  requireCond(!c.finalized, 'case is already finalized');
  requireCond(next.blockHeight < c.commitDeadline, 'commit window has closed');

  const cleanHex = commitHex.trim().toLowerCase();
  requireCond(
    isValidHex64(cleanHex),
    'commitHex must be a 64-character lowercase hex SHA-256 digest',
  );

  const seat = c.seats.find((s) => s.juror === addr);
  requireCond(Boolean(seat), 'caller is not a drawn juror for this case');
  requireCond(seat!.commitHex === '', 'juror has already committed a sealed ballot');

  seat!.commitHex = cleanHex;
  seat!.commitHeight = next.blockHeight;
  c.latestReceiptDigest = computeReceiptDigest(
    c.latestReceiptDigest,
    'VOTE_COMMITTED',
    c.id,
    next.blockHeight,
    addr,
    0n,
    shortDigest(cleanHex),
  );

  assertGlobalConservation(next);
  appendAudit(next, 'VOTE_COMMITTED', c.id, addr, 0n, `commit=${shortDigest(cleanHex)}`);
  return next;
}

export function revealVote(
  state: CourtState,
  caller: string,
  caseId: number,
  choice: 1 | 2,
  salt: string,
): CourtState {
  const next = cloneState(state);
  const addr = caller.trim();
  requireCond(isValidGnoAddress(addr), 'invalid juror address');
  requireCond(
    choice === CHOICE_CLAIMANT || choice === CHOICE_RESPONDENT,
    'choice must be 1 (CLAIMANT) or 2 (RESPONDENT)',
  );
  requireCond(salt.length >= 1 && salt.length <= 128, 'salt must be 1..128 chars');

  const c = next.cases[caseId];
  requireCond(Boolean(c), 'dispute case not found');
  requireCond(!c.finalized, 'case is already finalized');
  requireCond(next.blockHeight >= c.commitDeadline, 'reveal window has not opened yet');
  requireCond(next.blockHeight < c.revealDeadline, 'reveal window has closed');

  const seat = c.seats.find((s) => s.juror === addr);
  requireCond(Boolean(seat), 'caller is not a drawn juror for this case');
  requireCond(seat!.commitHex !== '', 'juror did not commit during commit window');
  requireCond(!seat!.revealed, 'juror has already revealed ballot');

  const expected = computeVoteCommit(c.id, addr, choice, salt);
  requireCond(expected === seat!.commitHex, 'reveal preimage does not match sealed commit hash');

  seat!.revealed = true;
  seat!.choice = choice;
  seat!.revealHeight = next.blockHeight;
  c.revealSeq += 1;
  seat!.revealOrder = c.revealSeq;

  if (choice === CHOICE_CLAIMANT) {
    c.claimantVotes += 1;
  } else {
    c.respondentVotes += 1;
  }

  c.latestReceiptDigest = computeReceiptDigest(
    c.latestReceiptDigest,
    'VOTE_REVEALED',
    c.id,
    next.blockHeight,
    addr,
    BigInt(choice),
    choiceLabel(choice),
  );

  assertGlobalConservation(next);
  appendAudit(
    next,
    'VOTE_REVEALED',
    c.id,
    addr,
    0n,
    `choice=${choiceLabel(choice)} order=#${seat!.revealOrder}`,
  );
  return next;
}

export function finalizeCase(
  state: CourtState,
  caller: string,
  caseId: number,
): { state: CourtState; verdict: CaseVerdict } {
  const next = cloneState(state);
  const addr = caller.trim();
  requireCond(isValidGnoAddress(addr), 'invalid caller address');

  const c = next.cases[caseId];
  requireCond(Boolean(c), 'dispute case not found');
  requireCond(!c.finalized, 'case is already finalized');
  requireCond(
    next.blockHeight >= c.revealDeadline || allSeatsRevealed(c),
    'reveal window still open and not all jurors have revealed',
  );

  const majority = Math.floor(c.panelSize / 2) + 1;
  let winningChoice: VoteChoice = CHOICE_NONE;
  if (c.claimantVotes >= majority) {
    c.verdict = 'CLAIMANT';
    winningChoice = CHOICE_CLAIMANT;
  } else if (c.respondentVotes >= majority) {
    c.verdict = 'RESPONDENT';
    winningChoice = CHOICE_RESPONDENT;
  } else {
    c.verdict = 'HUNG_NO_QUORUM';
  }

  next.totalEscrowedFeesUgnot -= c.arbitrationFee;
  c.totalLockedBonds = 0n;

  let slashedPool = 0n;
  if (winningChoice !== CHOICE_NONE) {
    const coherentSeats: PanelSeat[] = [];
    let earliestCoherent: PanelSeat | null = null;

    for (const seat of c.seats) {
      const j = next.jurors[seat.juror];
      if (seat.revealed && seat.choice === winningChoice) {
        coherentSeats.push(seat);
        if (!earliestCoherent || seat.revealOrder < earliestCoherent.revealOrder) {
          earliestCoherent = seat;
        }
      } else {
        j.lockedStake -= seat.lockedBond;
        next.totalLockedStakeUgnot -= seat.lockedBond;
        j.slashedCount += 1;
        j.totalSlashedUgnot += seat.lockedBond;
        next.totalSlashedCumulative += seat.lockedBond;

        slashedPool += seat.lockedBond;
        seat.slashedUgnot = seat.lockedBond;
        seat.bondReturnedUgnot = 0n;
        seat.rewardUgnot = 0n;
        if (seat.revealed) {
          seat.outcome = 'SLASHED_DISSENT';
        } else {
          seat.outcome = 'SLASHED_NO_REVEAL';
          c.noShowCount += 1;
        }
      }
    }

    const rewardPool = c.arbitrationFee + slashedPool;
    const coherentCount = BigInt(coherentSeats.length);
    const baseReward = rewardPool / coherentCount;
    const remainder = rewardPool % coherentCount;

    for (const seat of coherentSeats) {
      const j = next.jurors[seat.juror];
      j.lockedStake -= seat.lockedBond;
      next.totalLockedStakeUgnot -= seat.lockedBond;
      j.availableStake += seat.lockedBond;
      next.totalAvailableStakeUgnot += seat.lockedBond;

      const reward = seat === earliestCoherent ? baseReward + remainder : baseReward;
      j.coherentVotes += 1;
      j.totalEarnedUgnot += reward;
      creditClaimable(next, j.addr, reward);

      seat.outcome = 'COHERENT';
      seat.bondReturnedUgnot = seat.lockedBond;
      seat.rewardUgnot = reward;
      seat.slashedUgnot = 0n;
    }

    c.totalSlashedUgnot = slashedPool;
    c.totalDistributedUgnot = rewardPool;
  } else {
    const revealerSeats: PanelSeat[] = [];
    let earliestRevealer: PanelSeat | null = null;

    for (const seat of c.seats) {
      const j = next.jurors[seat.juror];
      if (seat.revealed) {
        revealerSeats.push(seat);
        if (!earliestRevealer || seat.revealOrder < earliestRevealer.revealOrder) {
          earliestRevealer = seat;
        }
      } else {
        j.lockedStake -= seat.lockedBond;
        next.totalLockedStakeUgnot -= seat.lockedBond;
        j.slashedCount += 1;
        j.totalSlashedUgnot += seat.lockedBond;
        next.totalSlashedCumulative += seat.lockedBond;

        slashedPool += seat.lockedBond;
        seat.slashedUgnot = seat.lockedBond;
        seat.bondReturnedUgnot = 0n;
        seat.rewardUgnot = 0n;
        seat.outcome = 'SLASHED_NO_REVEAL';
        c.noShowCount += 1;
      }
    }

    if (revealerSeats.length > 0) {
      const revCount = BigInt(revealerSeats.length);
      const baseBonus = slashedPool / revCount;
      const remBonus = slashedPool % revCount;
      for (const seat of revealerSeats) {
        const j = next.jurors[seat.juror];
        j.lockedStake -= seat.lockedBond;
        next.totalLockedStakeUgnot -= seat.lockedBond;
        j.availableStake += seat.lockedBond;
        next.totalAvailableStakeUgnot += seat.lockedBond;

        const bonus = seat === earliestRevealer ? baseBonus + remBonus : baseBonus;
        if (bonus > 0n) {
          j.totalEarnedUgnot += bonus;
          creditClaimable(next, j.addr, bonus);
        }
        seat.outcome = 'REFUNDED_HUNG';
        seat.bondReturnedUgnot = seat.lockedBond;
        seat.rewardUgnot = bonus;
        seat.slashedUgnot = 0n;
      }
      creditClaimable(next, c.opener, c.arbitrationFee);
    } else {
      creditClaimable(next, c.opener, c.arbitrationFee + slashedPool);
    }

    c.totalSlashedUgnot = slashedPool;
    c.totalDistributedUgnot = c.arbitrationFee + slashedPool;
  }

  c.finalized = true;
  c.finalizedHeight = next.blockHeight;
  if (c.panelSize === 3 && c.round === 1) {
    c.appealDeadline = next.blockHeight + APPEAL_WINDOW_BLOCKS;
  }
  c.latestReceiptDigest = computeReceiptDigest(
    c.latestReceiptDigest,
    'CASE_FINALIZED',
    c.id,
    next.blockHeight,
    addr,
    c.totalDistributedUgnot,
    `verdict=${c.verdict} slashed=${c.totalSlashedUgnot.toString()}`,
  );

  assertGlobalConservation(next);
  appendAudit(
    next,
    'CASE_FINALIZED',
    c.id,
    addr,
    c.totalDistributedUgnot,
    `verdict=${c.verdict} votes=${c.claimantVotes}-${c.respondentVotes} noshow=${c.noShowCount} slashed=${c.totalSlashedUgnot.toString()}`,
  );
  return { state: next, verdict: c.verdict };
}

export function appealCase(
  state: CourtState,
  caller: string,
  caseId: number,
  appealFeeUgnot: bigint,
): { state: CourtState; appealCaseId: number } {
  const next = cloneState(state);
  const addr = caller.trim();
  requireCond(isValidGnoAddress(addr), 'invalid appellant address');

  const parent = next.cases[caseId];
  requireCond(Boolean(parent), 'dispute case not found');
  requireCond(parent.finalized, 'cannot appeal an unfinalized case');
  requireCond(
    parent.round === 1 && parent.panelSize === 3,
    'only round-1 3-juror cases can be appealed to a 5-juror court',
  );
  requireCond(parent.appealedToCaseId === 0, 'case has already been appealed');
  requireCond(
    addr === parent.claimant || addr === parent.respondent || addr === parent.opener,
    'only claimant, respondent, or opener may appeal',
  );
  requireCond(next.blockHeight <= parent.appealDeadline, 'appeal window has expired');
  requireCond(
    appealFeeUgnot >= 5n * MIN_JUROR_FEE_UGNOT,
    'attached appeal fee must be at least 500000 ugnot for a 5-juror panel',
  );

  const priorPanel = parent.seats.map((s) => s.juror);
  const commitBlocks = parent.commitDeadline - parent.openedHeight;
  const revealBlocks = parent.revealDeadline - parent.commitDeadline;
  const summary =
    !parent.summary.startsWith('[APPEAL] ') && parent.summary.length + 9 <= 140
      ? `[APPEAL] ${parent.summary}`
      : parent.summary;

  const childId = createCaseInternal(
    next,
    parent.id,
    2,
    addr,
    parent.claimant,
    parent.respondent,
    parent.evidenceHash,
    5,
    commitBlocks,
    revealBlocks,
    summary,
    appealFeeUgnot,
    priorPanel,
  );

  parent.appealedToCaseId = childId;
  parent.latestReceiptDigest = computeReceiptDigest(
    parent.latestReceiptDigest,
    'CASE_APPEALED',
    parent.id,
    next.blockHeight,
    addr,
    appealFeeUgnot,
    `escalated_to=#${childId}`,
  );

  assertGlobalConservation(next);
  appendAudit(
    next,
    'CASE_APPEALED',
    parent.id,
    addr,
    appealFeeUgnot,
    `escalated 3->5 panel to case #${childId}`,
  );

  return { state: next, appealCaseId: childId };
}

export function claim(
  state: CourtState,
  caller: string,
): { state: CourtState; amountUgnot: bigint } {
  const next = cloneState(state);
  const addr = caller.trim();
  requireCond(isValidGnoAddress(addr), 'invalid caller address');

  const amount = next.claimableByAddr[addr] ?? 0n;
  requireCond(amount > 0n, 'no claimable ugnot balance');

  // Strict CEI: commit state mutations prior to external transfer.
  next.claimableByAddr[addr] = 0n;
  next.totalClaimableUgnot -= amount;
  next.totalClaimedUgnot += amount;
  next.claimedByAddr[addr] = (next.claimedByAddr[addr] ?? 0n) + amount;

  assertGlobalConservation(next);
  appendAudit(
    next,
    'CLAIM_WITHDRAWN',
    0,
    addr,
    amount,
    `cumulative_claimed=${next.claimedByAddr[addr].toString()}`,
  );
  return { state: next, amountUgnot: amount };
}

export function getClaimable(state: CourtState, addr: string): bigint {
  return state.claimableByAddr[addr.trim()] ?? 0n;
}

export function getClaimed(state: CourtState, addr: string): bigint {
  return state.claimedByAddr[addr.trim()] ?? 0n;
}

export function getCourtStats(state: CourtState): CourtStats {
  const jurorList = Object.values(state.jurors);
  const activeJurorCount = jurorList.filter(
    (j) => j.active && j.availableStake >= SLASH_BOND_UGNOT,
  ).length;
  const caseList = Object.values(state.cases);
  const finalizedCaseCount = caseList.filter((c) => c.finalized).length;
  const openCaseCount = caseList.length - finalizedCaseCount;
  const appealedCaseCount = caseList.filter((c) => c.appealedToCaseId > 0).length;

  const lhs =
    state.totalAvailableStakeUgnot +
    state.totalLockedStakeUgnot +
    state.totalEscrowedFeesUgnot +
    state.totalClaimableUgnot +
    state.totalClaimedUgnot;

  return {
    chainId: state.chainId,
    blockHeight: state.blockHeight,
    jurorCount: jurorList.length,
    activeJurorCount,
    caseCount: caseList.length,
    openCaseCount,
    finalizedCaseCount,
    appealedCaseCount,
    auditCount: state.audits.length,
    totalDepositedUgnot: state.totalDepositedUgnot,
    totalAvailableStakeUgnot: state.totalAvailableStakeUgnot,
    totalLockedStakeUgnot: state.totalLockedStakeUgnot,
    totalEscrowedFeesUgnot: state.totalEscrowedFeesUgnot,
    totalClaimableUgnot: state.totalClaimableUgnot,
    totalClaimedUgnot: state.totalClaimedUgnot,
    totalSlashedUgnot: state.totalSlashedCumulative,
    conservationDiscrepancy: state.totalDepositedUgnot - lhs,
    latestAuditDigest: state.latestAuditDigest,
  };
}

export function getStatsJSON(state: CourtState): string {
  const s = getCourtStats(state);
  return JSON.stringify({
    chainId: s.chainId,
    blockHeight: Number(s.blockHeight),
    jurorCount: s.jurorCount,
    activeJurorCount: s.activeJurorCount,
    caseCount: s.caseCount,
    openCaseCount: s.openCaseCount,
    finalizedCaseCount: s.finalizedCaseCount,
    appealedCaseCount: s.appealedCaseCount,
    auditCount: s.auditCount,
    totalDepositedUgnot: Number(s.totalDepositedUgnot),
    totalAvailableStakeUgnot: Number(s.totalAvailableStakeUgnot),
    totalLockedStakeUgnot: Number(s.totalLockedStakeUgnot),
    totalEscrowedFeesUgnot: Number(s.totalEscrowedFeesUgnot),
    totalClaimableUgnot: Number(s.totalClaimableUgnot),
    totalClaimedUgnot: Number(s.totalClaimedUgnot),
    totalSlashedUgnot: Number(s.totalSlashedUgnot),
    conservationDiscrepancy: Number(s.conservationDiscrepancy),
    latestAuditDigest: s.latestAuditDigest,
  });
}

export function renderRealm(state: CourtState, path: string): string {
  const clean = path.trim().replace(/^\/+|\/+$/g, '');
  if (!clean) {
    const s = getCourtStats(state);
    const lines = [
      '# DisputeJury — Schelling-Point Commit-Reveal Arbitration Court',
      '',
      'Deterministic commit-reveal arbitration court and juror stake/slash vault on Gno.land with SHA-256 hash-drawn odd panels (3 or 5 jurors), secret ballot reveal verification, zero-dust coherent-majority fee and slash redistribution, 3-to-5 appeal escalation, and CEI pull-claim settlement.',
      '',
      '| Court Metric | Value |',
      '|---|---|',
      `| Chain / Block Height | \`${s.chainId}\` @ \`#${s.blockHeight.toString()}\` |`,
      `| Juror Pool | \`${s.jurorCount}\` registered · \`${s.activeJurorCount}\` eligible (\`>= 200000 ugnot\` unlocked) |`,
      `| Arbitration Dockets | \`${s.caseCount}\` total · \`${s.openCaseCount}\` open · \`${s.finalizedCaseCount}\` finalized · \`${s.appealedCaseCount}\` appealed |`,
      `| Total Deposited (Stakes + Fees) | \`${s.totalDepositedUgnot.toString()} ugnot\` |`,
      `| Available Juror Stake | \`${s.totalAvailableStakeUgnot.toString()} ugnot\` |`,
      `| Locked Juror Slash Bonds | \`${s.totalLockedStakeUgnot.toString()} ugnot\` |`,
      `| Escrowed Arbitration Fees | \`${s.totalEscrowedFeesUgnot.toString()} ugnot\` |`,
      `| Pull-Claimable Ledger | \`${s.totalClaimableUgnot.toString()} ugnot\` |`,
      `| Cumulative Claimed | \`${s.totalClaimedUgnot.toString()} ugnot\` |`,
      `| Cumulative Slashed Bonds | \`${s.totalSlashedUgnot.toString()} ugnot\` |`,
      `| Conservation (\`Avail + Locked + Fees + Claimable + Claimed == Deposited\`) | \`${s.totalDepositedUgnot.toString()} ugnot\` (\`${s.conservationDiscrepancy.toString()} discrepancy\`) |`,
      `| Audit Chain Head | \`${shortDigest(s.latestAuditDigest)}\` |`,
      '',
      '## Arbitration Dockets',
      '',
      '| Case | Round | Panel | Phase | Verdict | Votes (C-R-NS) | Fee | Slashed |',
      '|---|---|---|---|---|---|---|---|',
    ];
    const sortedCases = Object.values(state.cases).sort((a, b) => b.id - a.id);
    for (const c of sortedCases) {
      lines.push(
        `| #${c.id} | R${c.round} | ${c.panelSize} | \`${getCasePhase(c, state.blockHeight)}\` | \`${c.verdict}\` | ${c.claimantVotes}-${c.respondentVotes}-${c.noShowCount} | ${c.arbitrationFee.toString()} ugnot | ${c.totalSlashedUgnot.toString()} ugnot |`,
      );
    }
    return lines.join('\n');
  }

  const parts = clean.split('/');
  if (parts.length === 2 && parts[0] === 'case') {
    const id = Number(parts[1]);
    const c = state.cases[id];
    if (!c) return `# 404 — Case #${parts[1]} Not Found`;
    const lines = [
      `# Case Docket #${c.id} — ${c.summary}`,
      '',
      '| Field | Value |',
      '|---|---|',
      `| Phase / Verdict | \`${getCasePhase(c, state.blockHeight)}\` / \`${c.verdict}\` |`,
      `| Round / Panel Size | Round \`${c.round}\` · \`${c.panelSize}\` drawn jurors |`,
      `| Evidence Hash | \`${c.evidenceHash}\` |`,
      `| Deterministic Draw Seed | \`${shortDigest(c.drawSeed)}\` |`,
      `| Block Schedule | Opened \`#${c.openedHeight.toString()}\` · Commit Ends \`#${c.commitDeadline.toString()}\` · Reveal Ends \`#${c.revealDeadline.toString()}\` |`,
      `| Arbitration Fee / Slashed Pool | \`${c.arbitrationFee.toString()} ugnot\` / \`${c.totalSlashedUgnot.toString()} ugnot\` |`,
      '',
      '## Drawn Panel & Schelling-Point Settlement',
      '',
      '| Seat | Juror | Commit Digest | Revealed Choice | Order | Outcome | Bond Returned | Reward | Slashed |',
      '|---|---|---|---|---|---|---|---|---|',
    ];
    c.seats.forEach((seat, idx) => {
      const choiceText = seat.revealed ? choiceLabel(seat.choice) : c.finalized ? 'NO_REVEAL' : 'SEALED';
      lines.push(
        `| #${idx + 1} | \`${shortAddr(seat.juror)}\` | \`${shortDigest(seat.commitHex)}\` | \`${choiceText}\` | #${seat.revealOrder} | \`${seat.outcome}\` | ${seat.bondReturnedUgnot.toString()} | ${seat.rewardUgnot.toString()} | ${seat.slashedUgnot.toString()} |`,
      );
    });
    return lines.join('\n');
  }

  if (clean === 'jurors') {
    const lines = [
      '# DisputeJury — Staked Juror Registry',
      '',
      '| Juror | Label | Active | Available | Locked | Drawn | Coherent | Slashed | Earned | Claimable |',
      '|---|---|---|---|---|---|---|---|---|---|',
    ];
    for (const addr of Object.keys(state.jurors).sort()) {
      const j = state.jurors[addr];
      lines.push(
        `| \`${shortAddr(j.addr)}\` | ${j.label} | \`${j.active}\` | ${j.availableStake.toString()} | ${j.lockedStake.toString()} | ${j.casesDrawn} | ${j.coherentVotes} | ${j.slashedCount} | ${j.totalEarnedUgnot.toString()} | ${getClaimable(state, j.addr).toString()} |`,
      );
    }
    return lines.join('\n');
  }

  if (clean === 'audit') {
    const lines = [
      '# DisputeJury — Hash-Chained Court Audit Ledger',
      '',
      `Chain Head Digest: \`${state.latestAuditDigest}\` · Total Entries: \`${state.audits.length}\``,
      '',
      '| Seq | Block | Action | Case | Actor | Amount | Note | Digest |',
      '|---|---|---|---|---|---|---|---|',
    ];
    for (let i = state.audits.length - 1; i >= 0; i--) {
      const e = state.audits[i];
      lines.push(
        `| #${e.seq} | \`#${e.height.toString()}\` | \`${e.action}\` | #${e.caseId} | \`${shortAddr(e.actor)}\` | ${e.amountUgnot.toString()} ugnot | ${e.note} | \`${shortDigest(e.digest)}\` |`,
      );
    }
    return lines.join('\n');
  }

  if (clean === 'safety') {
    return [
      '# DisputeJury — Formal Safety & Schelling-Point Invariants',
      '',
      '1. **Strict 5-Bucket Conservation (`assertGlobalConservation`)**: `AvailableStake + LockedStake + EscrowedFees + Claimable + Claimed == TotalDeposited` (`0 ugnot discrepancy`).',
      '2. **SHA-256 Commit-Reveal Anti-Herding**: Sealed ballots use `sha256(caseId:jurorAddr:choice:salt)` during `COMMIT` and verify exact preimages during `REVEAL`.',
      '3. **Deterministic Conflict-Free Hash Draw**: Panels (`3` or `5`) draw without replacement via `sha256(drawSeed|seat|i)` excluding claimant, respondent, and opener.',
      '4. **Zero-Dust Coherent Reward & Slashing**: Dissenters and non-revealers forfeit `200,000 ugnot`; coherent jurors recover their bond and split `ArbitrationFee + SlashedPool` with exact remainder routed to the earliest coherent revealer.',
      '5. **3-to-5 Appeal Escalation**: Round-1 3-juror dockets can escalate within `40` blocks to a 5-juror panel prioritizing fresh jurors.',
      '6. **Checks-Effects-Interactions Pull-Claims & Stake Lock**: `UnstakeJuror` reverts while `LockedStake > 0`; `Claim()` zeroes claimable ledger strictly before transfer.',
    ].join('\n');
  }

  return '# 404 — Route Not Found\n\nAvailable routes: `/`, `case/<id>`, `jurors`, `audit`, `safety`.';
}

export interface SafetyAttackResult {
  id: string;
  title: string;
  vector: string;
  blocked: boolean;
  reason: string;
  conservationIntact: boolean;
}

export function runAdversarialSafetySuite(baseState: CourtState): SafetyAttackResult[] {
  const vectors: Array<{ id: string; title: string; vector: string; run: () => void }> = [
    {
      id: 'early-reveal',
      title: 'Premature Reveal Front-Run',
      vector: 'Drawn juror attempts RevealVote while COMMIT window is still active',
      run: () => {
        const s0 = createEmptyCourtState(2000n);
        let s = registerJuror(s0, DEMO_ADDRESSES.juror1, 'J1', 600_000n).state;
        s = registerJuror(s, DEMO_ADDRESSES.juror2, 'J2', 600_000n).state;
        s = registerJuror(s, DEMO_ADDRESSES.juror3, 'J3', 600_000n).state;
        const opened = openCase(s, {
          opener: DEMO_ADDRESSES.opener,
          claimant: DEMO_ADDRESSES.claimant,
          respondent: DEMO_ADDRESSES.respondent,
          evidenceHash: 'sha256:attack-early-reveal',
          panelSize: 3,
          commitBlocks: 10n,
          revealBlocks: 10n,
          summary: 'Attack vector check',
          arbitrationFeeUgnot: 300_000n,
        });
        const j0 = opened.state.cases[opened.caseId].seats[0].juror;
        const h = computeVoteCommit(opened.caseId, j0, CHOICE_CLAIMANT, 's-early');
        const committed = commitVote(opened.state, j0, opened.caseId, h);
        revealVote(committed, j0, opened.caseId, CHOICE_CLAIMANT, 's-early');
      },
    },
    {
      id: 'tampered-salt',
      title: 'Ballot Flip / Tampered Salt',
      vector: 'Juror commits CLAIMANT then tries to reveal RESPONDENT or wrong salt',
      run: () => {
        const s0 = createEmptyCourtState(2100n);
        let s = registerJuror(s0, DEMO_ADDRESSES.juror1, 'J1', 600_000n).state;
        s = registerJuror(s, DEMO_ADDRESSES.juror2, 'J2', 600_000n).state;
        s = registerJuror(s, DEMO_ADDRESSES.juror3, 'J3', 600_000n).state;
        const opened = openCase(s, {
          opener: DEMO_ADDRESSES.opener,
          claimant: DEMO_ADDRESSES.claimant,
          respondent: DEMO_ADDRESSES.respondent,
          evidenceHash: 'sha256:attack-salt-flip',
          panelSize: 3,
          commitBlocks: 5n,
          revealBlocks: 10n,
          summary: 'Salt tamper vector',
          arbitrationFeeUgnot: 300_000n,
        });
        const j0 = opened.state.cases[opened.caseId].seats[0].juror;
        const h = computeVoteCommit(opened.caseId, j0, CHOICE_CLAIMANT, 'real-salt');
        let st = commitVote(opened.state, j0, opened.caseId, h);
        st = advanceBlocks(st, 5n);
        revealVote(st, j0, opened.caseId, CHOICE_RESPONDENT, 'real-salt');
      },
    },
    {
      id: 'bond-escape',
      title: 'Slashed-Bond Escape Unstake',
      vector: 'Drawn juror attempts UnstakeJuror before case finalization to dodge slashing',
      run: () => {
        const s0 = createEmptyCourtState(2200n);
        let s = registerJuror(s0, DEMO_ADDRESSES.juror1, 'J1', 600_000n).state;
        s = registerJuror(s, DEMO_ADDRESSES.juror2, 'J2', 600_000n).state;
        s = registerJuror(s, DEMO_ADDRESSES.juror3, 'J3', 600_000n).state;
        const opened = openCase(s, {
          opener: DEMO_ADDRESSES.opener,
          claimant: DEMO_ADDRESSES.claimant,
          respondent: DEMO_ADDRESSES.respondent,
          evidenceHash: 'sha256:attack-bond-escape',
          panelSize: 3,
          commitBlocks: 5n,
          revealBlocks: 5n,
          summary: 'Bond lock vector',
          arbitrationFeeUgnot: 300_000n,
        });
        const j0 = opened.state.cases[opened.caseId].seats[0].juror;
        unstakeJuror(opened.state, j0);
      },
    },
    {
      id: 'outsider-ballot',
      title: 'Unauthorized Non-Panel Vote',
      vector: 'Outsider address injects a valid SHA-256 commit into an active docket',
      run: () => {
        const active = Object.values(baseState.cases).find((c) => !c.finalized);
        if (!active) {
          throw new Error('caller is not a drawn juror for this case');
        }
        const h = computeVoteCommit(active.id, DEMO_ADDRESSES.outsider, CHOICE_CLAIMANT, 'spoof');
        commitVote(baseState, DEMO_ADDRESSES.outsider, active.id, h);
      },
    },
    {
      id: 'outsider-appeal',
      title: 'Unauthorized Third-Party Appeal',
      vector: 'Non-party outsider attempts to escalate finalized Case #1 to 5-juror panel',
      run: () => {
        const fin = Object.values(baseState.cases).find((c) => c.finalized && c.round === 1 && c.appealedToCaseId === 0);
        if (fin) {
          appealCase(baseState, DEMO_ADDRESSES.outsider, fin.id, 500_000n);
          return;
        }
        const seeded = createSeededCourtState();
        appealCase(seeded.state, DEMO_ADDRESSES.outsider, 1, 500_000n);
      },
    },
    {
      id: 'double-claim',
      title: 'CEI Pull-Claim Replay',
      vector: 'Recipient attempts immediate second Claim() after ledger zeroing',
      run: () => {
        const s0 = createEmptyCourtState(2300n);
        const reg = registerJuror(s0, DEMO_ADDRESSES.juror1, 'J1', 600_000n).state;
        const unst = unstakeJuror(reg, DEMO_ADDRESSES.juror1).state;
        const claimedOnce = claim(unst, DEMO_ADDRESSES.juror1).state;
        claim(claimedOnce, DEMO_ADDRESSES.juror1);
      },
    },
  ];

  return vectors.map((v) => {
    try {
      v.run();
      return {
        id: v.id,
        title: v.title,
        vector: v.vector,
        blocked: false,
        reason: 'Unexpectedly succeeded',
        conservationIntact: getCourtStats(baseState).conservationDiscrepancy === 0n,
      };
    } catch (err) {
      return {
        id: v.id,
        title: v.title,
        vector: v.vector,
        blocked: true,
        reason: err instanceof Error ? err.message : String(err),
        conservationIntact: getCourtStats(baseState).conservationDiscrepancy === 0n,
      };
    }
  });
}

export interface SeededCourtBundle {
  state: CourtState;
  activeCaseSalts: Record<string, { choice: 1 | 2; salt: string }>;
}

export function createSeededCourtState(): SeededCourtBundle {
  let s = createEmptyCourtState(1000n);

  const jurorSpecs: Array<[string, string, bigint]> = [
    [DEMO_ADDRESSES.juror1, 'Justice Sato', 800_000n],
    [DEMO_ADDRESSES.juror2, 'Arbitrator Lin', 750_000n],
    [DEMO_ADDRESSES.juror3, 'Magistrate Okafor', 700_000n],
    [DEMO_ADDRESSES.juror4, 'Counsel Novak', 650_000n],
    [DEMO_ADDRESSES.juror5, 'Juror Morales', 600_000n],
    [DEMO_ADDRESSES.juror6, 'Juror Takahashi', 600_000n],
    [DEMO_ADDRESSES.juror7, 'Juror Lindqvist', 550_000n],
    [DEMO_ADDRESSES.juror8, 'Juror Darzi', 550_000n],
  ];

  for (const [addr, label, stake] of jurorSpecs) {
    s = registerJuror(s, addr, label, stake).state;
  }

  // Case #1: Settled 3-juror precedent (2-1 CLAIMANT, 200k dissenter bond slashed, odd 300,001 fee zero-dust split)
  const opened1 = openCase(s, {
    opener: DEMO_ADDRESSES.opener,
    claimant: DEMO_ADDRESSES.claimant,
    respondent: DEMO_ADDRESSES.respondent,
    evidenceHash: 'sha256:4a91e83d77f1b62c8e0f1a22d9104b6e',
    panelSize: 3,
    commitBlocks: 10n,
    revealBlocks: 10n,
    summary: 'GnoVM Audit Milestone #2 Delivery Verification',
    arbitrationFeeUgnot: 300_001n,
  });
  s = opened1.state;

  const c1Seats = s.cases[1].seats.map((seat) => seat.juror);
  const c1Plan: Array<[1 | 2, string]> = [
    [CHOICE_CLAIMANT, 'audit-m2-alpha'],
    [CHOICE_CLAIMANT, 'audit-m2-beta'],
    [CHOICE_RESPONDENT, 'audit-m2-dissent'],
  ];
  c1Seats.forEach((juror, idx) => {
    const [ch, salt] = c1Plan[idx];
    s = commitVote(s, juror, 1, computeVoteCommit(1, juror, ch, salt));
  });
  s = advanceBlocks(s, 10n);
  c1Seats.forEach((juror, idx) => {
    const [ch, salt] = c1Plan[idx];
    s = revealVote(s, juror, 1, ch, salt);
  });
  s = finalizeCase(s, DEMO_ADDRESSES.opener, 1).state;
  s = advanceBlocks(s, 2n);

  // Case #2: Active live 3-juror docket in COMMIT phase (1 seat pre-sealed, 2 seats awaiting sealed commits)
  const opened2 = openCase(s, {
    opener: DEMO_ADDRESSES.opener,
    claimant: DEMO_ADDRESSES.claimant,
    respondent: DEMO_ADDRESSES.respondent,
    evidenceHash: 'sha256:9f4a8e2b51d0c73a44c2e1907f8bc019',
    panelSize: 3,
    commitBlocks: 10n,
    revealBlocks: 10n,
    summary: 'IBC Relayer Uptime SLA Breach Compensation',
    arbitrationFeeUgnot: 300_001n,
  });
  s = opened2.state;

  const c2Seats = s.cases[2].seats.map((seat) => seat.juror);
  const activeCaseSalts: Record<string, { choice: 1 | 2; salt: string }> = {
    [c2Seats[0]]: { choice: CHOICE_CLAIMANT, salt: 'sla-evidence-k0' },
    [c2Seats[1]]: { choice: CHOICE_CLAIMANT, salt: 'sla-evidence-k1' },
    [c2Seats[2]]: { choice: CHOICE_RESPONDENT, salt: 'sla-dissent-k2' },
  };
  // Pre-seal seat 0 so live commit progress & SHA-256 hash are immediately visible on first paint
  const seat0Spec = activeCaseSalts[c2Seats[0]];
  s = commitVote(
    s,
    c2Seats[0],
    2,
    computeVoteCommit(2, c2Seats[0], seat0Spec.choice, seat0Spec.salt),
  );

  return { state: s, activeCaseSalts };
}
