# DoraHacks Submission — DisputeJury (Gnome Tavern Hackathon | Gno.land)

- **Project Name:** DisputeJury
- **Tagline:** Deterministic Schelling-Point Commit-Reveal Arbitration Court & Juror Stake/Slash Vault on Gno.land (`gno = "0.9"`) with conflict-free SHA-256 hash-drawn odd panels (`3` or `5` jurors), secret SHA-256 ballot reveal verification, zero-dust coherent-majority fee and slash redistribution, `3 -> 5` appeal escalation, strict 5-bucket global conservation, and CEI pull-claim settlement.
- **GitHub Repository:** `https://github.com/cocvn157/dispute-jury`
- **Live Interactive Workbench:** `https://cocvn157.github.io/dispute-jury/`
- **Demo Video (MP4):** `https://cdn.jsdelivr.net/gh/cocvn157/dispute-jury@media/dispute-jury-demo.mp4`
- **Gno.land Realm Path (`onyx-1`):** `gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury`
- **Builder Key:** `g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4` (`tavern-builder` / `@cocvn157`)
- **License:** MIT (`2026 Luu Quoc Trung (@cocvn157)`)

---

## Problem & Architecture

Decentralized grants, escrows, relayer SLAs, and cross-realm service contracts inevitably hit subjective delivery disputes that cannot be resolved by pure price oracles. Naive on-chain voting courts break down quickly: public votes invite herding (late jurors simply copy the visible leader), unstaked voters suffer zero cost for negligent or bribed ballots, non-revealers stall liveness, and integer division leaves unrecoverable dust trapped in contract balances.

**DisputeJury** solves all of these deterministically in pure Gno v0.9 (`realm/disputejury/disputejury.gno`):

1. **Staked Juror Pool with Active-Case Bond Locks (`RegisterJuror`, `UnstakeJuror`)**:
   - Jurors register with `>= 500,000 ugnot` (`0.5 GNOT`).
   - Whenever drawn onto an arbitration panel, `200,000 ugnot` (`SlashBondUgnot`) moves from `AvailableStake` to `LockedStake`. `UnstakeJuror()` reverts while `LockedStake > 0`, preventing jurors from withdrawing stake before slashing settles.
2. **Deterministic Conflict-Free SHA-256 Panel Draw (`OpenCase`)**:
   - Samples `3` or `5` distinct jurors without replacement from lexicographically AVL-sorted eligible jurors via `sha256("disputejury:draw:v1|" + caseId + "|" + height + "|" + evidenceHash + "|" + parentCaseId)`, strictly excluding `claimant`, `respondent`, and `opener`.
3. **SHA-256 Commit-Reveal Secret Voting (`CommitVote`, `RevealVote`, `ComputeVoteCommit`)**:
   - Ballots are sealed during `COMMIT` via `sha256(caseId + ":" + jurorAddr + ":" + choice + ":" + salt)` and verified strictly during `REVEAL`. Early reveals, late commits, wrong salts, flipped choices, and outsider ballots all deterministically panic.
4. **Zero-Dust Coherent Majority Rewards & Incoherent/No-Show Slashing (`FinalizeCase`)**:
   - Dissenting jurors and non-revealers forfeit `200,000 ugnot` into the case slash pool.
   - Coherent jurors recover their locked bond back to `AvailableStake` and split `ArbitrationFee + SlashedPool` equally in pure `int64` arithmetic, assigning any integer remainder (`0..4 ugnot`) deterministically to the earliest coherent revealer (`min RevealOrder`) — guaranteeing **exact `0 ugnot` dust** even on prime fees.
   - On `HUNG_NO_QUORUM`, non-revealers are still slashed to active revealers while the opener receives a full arbitration fee refund via CEI `Claim()`.
5. **3-to-5 Appeal Escalation (`AppealCase`) & Strict 5-Bucket Conservation**:
   - Finalized Round-1 `3`-juror dockets can be escalated within `40` blocks to a `5`-juror Round-2 appeal panel prioritizing fresh jurors not seated in Round 1.
   - Every mutation asserts `AvailableStake + LockedStake + EscrowedFees + Claimable + Claimed == TotalDeposited` (`0 ugnot discrepancy`), cross-checked against live AVL tree sums.
   - Native Gnoweb `Render(path)` (`/`, `case/<id>`, `jurors`, `audit`, `safety`), `GetStatsJSON()`, `GetCaseJSON(id)`, and `GetJurorJSON(addr)`.
6. **Verification & Archival Court Workbench**:
   - Linux GitHub Actions CI building Gno `v1.8.0` and running `gno test -root-dir /tmp/gno -v .` inside `realm/disputejury`.
   - Archival Court Docket Workbench (`src/`) featuring a 1:1 deterministic TypeScript mirror with synchronous FIPS 180-4 SHA-256, bespoke **SVG Schelling-Point Panel & Stake-Redistribution Diagram**, live `0 ugnot discrepancy` 5-bucket conservation bar, 6-vector Adversarial Safety Lab, live Gnoweb `Render(path)` preview, `69` Vitest tests, `tsc --noEmit` 0 errors, and Playwright Chrome QA (`1280×720` desktop & `390×844` mobile, `0` console errors, `0` horizontal overflow).

---

## Exact `onyx-1` Deployment & Call Commands (`tavern-builder`)

```powershell
# 1. Deploy DisputeJury Gno v0.9 realm to onyx-1
gnokey maketx addpkg `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury" `
  -pkgdir ".\realm\disputejury" `
  -max-deposit "50000000ugnot" `
  -gas-fee 100000ugnot -gas-wanted 9000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

```powershell
# 2. Register a staked juror in the active arbitration pool (0.6 GNOT stake >= 0.5 GNOT minimum)
gnokey maketx call `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury" `
  -func "RegisterJuror" `
  -args "Justice Sato" `
  -send "600000ugnot" `
  -gas-fee 100000ugnot -gas-wanted 5000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

```powershell
# 3. Open a 3-juror arbitration docket with deterministic SHA-256 draw (300,001 ugnot prime fee)
gnokey maketx call `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury" `
  -func "OpenCase" `
  -args "g1fgerynt6ztxzmmqg4eta0fky34kn0n84u6hpmx" `
  -args "g1qwl27vtfduykqkk6aaewspynntery4xz30wkd7" `
  -args "sha256:9f4a8e2b51d0c73a44c2e1907f8bc019" `
  -args "3" `
  -args "10" `
  -args "10" `
  -args "IBC Relayer Uptime SLA Breach Compensation" `
  -send "300001ugnot" `
  -gas-fee 100000ugnot -gas-wanted 6000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

```powershell
# 4. Drawn juror commits sealed SHA-256 ballot digest during COMMIT window
# Digest = ComputeVoteCommit(1, jurorAddr, 1, "juror-secret-salt-01")
gnokey maketx call `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury" `
  -func "CommitVote" `
  -args "1" `
  -args "<64-char-sha256-hex>" `
  -gas-fee 100000ugnot -gas-wanted 5000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

```powershell
# 5. Drawn juror reveals choice (1=CLAIMANT, 2=RESPONDENT) + salt during REVEAL window
gnokey maketx call `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury" `
  -func "RevealVote" `
  -args "1" `
  -args "1" `
  -args "juror-secret-salt-01" `
  -gas-fee 100000ugnot -gas-wanted 5000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

```powershell
# 6. Finalize verdict, slash dissenters/no-shows & distribute zero-dust coherent payouts
gnokey maketx call `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury" `
  -func "FinalizeCase" `
  -args "1" `
  -gas-fee 100000ugnot -gas-wanted 6000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

```powershell
# 7. Optional: Escalate finalized 3-juror Round-1 case to a fresh 5-juror appeal panel (within 40 blocks)
gnokey maketx call `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury" `
  -func "AppealCase" `
  -args "1" `
  -send "500000ugnot" `
  -gas-fee 100000ugnot -gas-wanted 6000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```

```powershell
# 8. Withdraw accrued juror rewards, unstaked stake, or hung-case refunds via CEI Claim()
gnokey maketx call `
  -pkgpath "gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury" `
  -func "Claim" `
  -gas-fee 100000ugnot -gas-wanted 5000000 `
  -chainid "onyx-1" -remote "https://rpc.onyx.testnets.gno.land:443" `
  tavern-builder
```
