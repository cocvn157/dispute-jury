# DisputeJury — Schelling-Point Commit-Reveal Arbitration Court on Gno.land

Deterministic **Schelling-Point Commit-Reveal Arbitration Court & Juror Stake/Slash Vault** built for **Gno.land (`gno = "0.9"`, `onyx-1`)** with staked juror pool registration, conflict-free SHA-256 hash-drawn odd panels (`3` or `5` jurors), secret SHA-256 commit-reveal voting, coherent-majority reward & incoherent/no-show bond slashing (zero-dust integer accounting), `3 -> 5` appeal escalation, strict 5-bucket global conservation, and Checks-Effects-Interactions (CEI) pull-claim settlement.

- **Live Interactive Court Workbench:** https://cocvn157.github.io/dispute-jury/
- **HD Demo Video (MP4):** https://cdn.jsdelivr.net/gh/cocvn157/dispute-jury@media/dispute-jury-demo.mp4
- **Gno.land Realm Path (`onyx-1`):** `gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury`
- **Builder / Deployer (`tavern-builder`):** `g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4` (`@cocvn157`)

![DisputeJury Archival Court Workbench](demo/screenshot.png)

---

## Core Protocol Mechanisms (`realm/disputejury/disputejury.gno`)

1. **Staked Juror Pool & Bond-Lock Guard (`RegisterJuror`, `UnstakeJuror`)**
   - Jurors stake `>= 500,000 ugnot` (`0.5 GNOT`) into the active pool (and can top up anytime).
   - While any juror seat holds a locked `200,000 ugnot` slash bond in an active case (`LockedStake > 0`), `UnstakeJuror()` deterministically reverts so dissenting or non-revealing jurors cannot escape slashing.
   - Once unlocked, `UnstakeJuror()` moves available principal cleanly into the CEI pull-claim ledger.
2. **Deterministic Conflict-Free SHA-256 Panel Draw (`OpenCase`)**
   - Opening a `3`- or `5`-juror dispute escrows the arbitration fee (`>= panelSize * 100,000 ugnot`).
   - Eligible active jurors are iterated in deterministic AVL address order, strictly excluding `claimant`, `respondent`, and `opener`.
   - Panel seats are sampled without replacement using `sha256("disputejury:draw:v1|" + caseId + "|" + height + "|" + evidenceHash + "|" + parentCaseId)` and `sha256(drawSeed + "|seat|" + i)`, locking `200,000 ugnot` per drawn juror.
3. **SHA-256 Commit-Reveal Secret Voting (`CommitVote`, `RevealVote`, `ComputeVoteCommit`)**
   - During `COMMIT` (`height < CommitDeadline`), drawn jurors submit `sha256(caseId + ":" + jurorAddr + ":" + choice + ":" + salt)` (`choice` in `{1 = CLAIMANT, 2 = RESPONDENT}`).
   - Early reveals, late commits, duplicate commits, tampered salts, and flipped choices all deterministically panic — eliminating herd-voting and pre-reveal vote-buying proofs.
4. **Zero-Dust Coherent Majority Rewards & Incoherent/No-Show Slashing (`FinalizeCase`)**
   - Dissenting jurors and non-revealers forfeit `200,000 ugnot` (`SLASHED_DISSENT` / `SLASHED_NO_REVEAL`) into the case slash pool.
   - Coherent jurors recover their locked bond back to `AvailableStake` and split `ArbitrationFee + SlashedPool` equally via pure integer math, routing any division remainder (`0..4 ugnot`) deterministically to the earliest coherent revealer (`min RevealOrder`) for **exact `0 ugnot` dust**.
   - On `HUNG_NO_QUORUM`, non-revealers are still slashed to participating revealers and the opener receives a full arbitration fee refund (plus slashed bonds on total 0-revealer court failure).
5. **3-to-5 Appeal Escalation (`AppealCase`)**
   - Any party (`claimant`, `respondent`, or `opener`) may escalate a finalized Round-1 `3`-juror verdict within `40` blocks (`AppealWindowBlocks`) by posting the `5`-juror appeal fee (`>= 500,000 ugnot`), drawing a `5`-juror Round-2 appeal panel that prioritizes fresh jurors excluded from Round 1.
6. **Strict 5-Bucket Global Conservation & CEI Pull-Claims (`Claim`)**
   - Every state mutation asserts:
     ```
     AvailableStake + LockedStake + EscrowedFees + Claimable + Claimed == TotalDeposited  (0 ugnot discrepancy)
     ```
   - `Claim()` commits ledger zeroing strictly before invoking `banker.SendCoins`.
   - Native Gnoweb `Render(path)` serves `/`, `case/<id>`, `jurors`, `audit`, and `safety`, alongside `GetStatsJSON()`, `GetCaseJSON(id)`, and `GetJurorJSON(addr)`.

---

## Verification & Local Development

- **Linux Gno `v1.8.0` CI:** `.github/workflows/gno-ci.yml` builds Gno `v1.8.0` and executes `gno test -root-dir /tmp/gno -v .` inside `realm/disputejury` (7 end-to-end Gno test suites).
- **TypeScript 1:1 Mirror & UI Workbench (`src/`):** Pure synchronous FIPS 180-4 SHA-256 + `bigint` exact mirror (`src/engine/disputeJuryEngine.ts`), interactive SVG Schelling-Point Panel & Stake-Redistribution Diagram, live Gnoweb `Render(path)` preview, 6-vector Adversarial Safety Lab, and copyable `gnokey` CLI panel.
- **Automated Tests:** `69` Vitest tests (`58` engine/crypto/invariant tests + `11` React UI workflow tests), `tsc --noEmit` `0` errors, Playwright Chrome QA (`1280×720` desktop & `390×844` mobile, `0` console errors, `0` horizontal overflow).

```powershell
npm.cmd install
npx.cmd tsc --noEmit
npx.cmd vitest run
npm.cmd run build
```

---

## License

MIT — Copyright (c) 2026 Luu Quoc Trung (`@cocvn157`).
