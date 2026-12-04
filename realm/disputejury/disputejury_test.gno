package disputejury

import (
	"chain"
	"chain/banker"
	"chain/runtime"
	"strconv"
	"strings"
	"testing"

	"gno.land/p/nt/avl/v0"
	"gno.land/p/nt/seqid/v0"
)

const (
	juror1Addr     = address("g1efy26kqvuaxmsdxr2s4wvg5zeaw89hrua5l5hv")
	juror2Addr     = address("g1njy8krlsnfv258t7k9een3c7mceuyhdpsw85za")
	juror3Addr     = address("g1gxfqsctgyhcws5kjs8y2qv8tr2ca5t9uvx6j9k")
	juror4Addr     = address("g1mkthqavfqeq47aj0u2xprh6qd5d889fwx2gtra")
	juror5Addr     = address("g19usmxt8xfa0ajxfcswuxtsw468vpg46p3qxrru")
	juror6Addr     = address("g14645zns72yy37kw6d2877v9xqjjlmhyvqzqsxs")
	juror7Addr     = address("g1l7u2z5syptpv6gstdj4mruk9taagglv9wuxln9")
	juror8Addr     = address("g17xsd8eacjvlty75sdzrs6ssnt2eqe2c685udtf")
	claimantAddr   = address("g1fgerynt6ztxzmmqg4eta0fky34kn0n84u6hpmx")
	respondentAddr = address("g1qwl27vtfduykqkk6aaewspynntery4xz30wkd7")
	openerAddr     = address("g1hel3ehqgzgge5vxcw69tmq0mptlmj9rdgxaz5v")
	outsiderAddr   = address("g1d3jn86gj2s986wsam9jn4u8wkz5me0szu67cjm")
)

func realmAddr() address {
	return chain.PackageAddress("gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury")
}

func resetForTest() {
	jurorsByAddr = avl.NewTree()
	casesByID = avl.NewTree()
	claimableByAddr = avl.NewTree()
	claimedByAddr = avl.NewTree()
	auditsBySeq = avl.NewTree()
	nextCaseSeq = seqid.ID(0)
	nextAuditSeq = seqid.ID(0)
	latestAuditDigest = genesisDigest
	totalDepositedUgnot = 0
	totalAvailableStakeUgnot = 0
	totalLockedStakeUgnot = 0
	totalEscrowedFeesUgnot = 0
	totalClaimableUgnot = 0
	totalClaimedUgnot = 0
	totalSlashedCumulative = 0
}

func assertPanics(t *testing.T, label string, fn func()) {
	t.Helper()
	if rec := revive(fn); rec == nil {
		t.Fatalf("expected panic for %s, but succeeded", label)
	}
}

func fundSend(addr address, ugnot int64) {
	testing.SetOriginCaller(addr)
	if ugnot > 0 {
		coins := chain.NewCoins(chain.NewCoin("ugnot", ugnot))
		testing.SetOriginSend(coins)
		testing.IssueCoins(realmAddr(), coins)
	} else {
		testing.SetOriginSend(chain.Coins{})
	}
}

func TestJurorRegistrationUnstakeLockAndCEIClaim(cur realm, t *testing.T) {
	resetForTest()

	// Below minimum stake must panic
	testing.SetRealm(testing.NewUserRealm(juror1Addr))
	fundSend(juror1Addr, 499999)
	assertPanics(t, "stake below minimum", func() {
		RegisterJuror(cross(cur), "Judge Alpha")
	})

	// Register 3 jurors with 600,000 ugnot each
	testing.SetRealm(testing.NewUserRealm(juror1Addr))
	fundSend(juror1Addr, 600000)
	if avail := RegisterJuror(cross(cur), "Judge Alpha"); avail != 600000 {
		t.Fatalf("expected 600000 available stake, got %d", avail)
	}
	// Top-up juror1 by 100,000 ugnot -> 700,000
	testing.SetRealm(testing.NewUserRealm(juror1Addr))
	fundSend(juror1Addr, 100000)
	if avail := RegisterJuror(cross(cur), "Judge Alpha"); avail != 700000 {
		t.Fatalf("expected 700000 after top-up, got %d", avail)
	}

	testing.SetRealm(testing.NewUserRealm(juror2Addr))
	fundSend(juror2Addr, 600000)
	RegisterJuror(cross(cur), "Judge Beta")

	testing.SetRealm(testing.NewUserRealm(juror3Addr))
	fundSend(juror3Addr, 600000)
	RegisterJuror(cross(cur), "Judge Gamma")

	// Open a 3-juror case -> locks 200,000 on each of the 3 jurors
	testing.SetRealm(testing.NewUserRealm(openerAddr))
	fundSend(openerAddr, 300000)
	caseID := OpenCase(cross(cur), claimantAddr.String(), respondentAddr.String(), "sha256:ev-001-escrow", 3, 10, 10, "Escrow milestone quality dispute")
	if caseID != 1 {
		t.Fatalf("expected caseID 1, got %d", caseID)
	}

	// Juror1 cannot unstake while 200,000 bond is locked
	testing.SetRealm(testing.NewUserRealm(juror1Addr))
	fundSend(juror1Addr, 0)
	assertPanics(t, "unstake while bond locked", func() {
		UnstakeJuror(cross(cur))
	})

	// All 3 commit & reveal CLAIMANT
	c := mustGetCase(caseID)
	for i, seat := range c.Seats {
		salt := "salt-happy-" + strconv.Itoa(i)
		commitHex := ComputeVoteCommit(caseID, seat.Juror.String(), ChoiceClaimant, salt)
		testing.SetRealm(testing.NewUserRealm(seat.Juror))
		fundSend(seat.Juror, 0)
		CommitVote(cross(cur), caseID, commitHex)
	}
	testing.SkipHeights(10)
	for i, seat := range c.Seats {
		salt := "salt-happy-" + strconv.Itoa(i)
		testing.SetRealm(testing.NewUserRealm(seat.Juror))
		fundSend(seat.Juror, 0)
		RevealVote(cross(cur), caseID, ChoiceClaimant, salt)
	}

	testing.SetRealm(testing.NewUserRealm(openerAddr))
	fundSend(openerAddr, 0)
	if verdict := FinalizeCase(cross(cur), caseID); verdict != VerdictClaimant {
		t.Fatalf("expected CLAIMANT verdict, got %s", verdict)
	}

	// Now juror1 has 0 locked stake, 700,000 available stake + 100,000 reward claimable
	testing.SetRealm(testing.NewUserRealm(juror1Addr))
	fundSend(juror1Addr, 0)
	unstaked := UnstakeJuror(cross(cur))
	if unstaked != 700000 {
		t.Fatalf("expected unstaked 700000, got %d", unstaked)
	}
	if GetClaimable(juror1Addr.String()) != 800000 {
		t.Fatalf("expected claimable 800000 (700k stake + 100k fee), got %d", GetClaimable(juror1Addr.String()))
	}

	// CEI Claim transfers exact 800,000 via banker
	balBefore := banker.NewReadonlyBanker().GetCoin(juror1Addr, "ugnot")
	testing.SetRealm(testing.NewUserRealm(juror1Addr))
	fundSend(juror1Addr, 0)
	claimed := Claim(cross(cur))
	if claimed != 800000 {
		t.Fatalf("expected claimed 800000, got %d", claimed)
	}
	balAfter := banker.NewReadonlyBanker().GetCoin(juror1Addr, "ugnot")
	if balAfter-balBefore != 800000 {
		t.Fatalf("expected banker delta 800000, got %d", balAfter-balBefore)
	}

	// Double claim must panic
	testing.SetRealm(testing.NewUserRealm(juror1Addr))
	fundSend(juror1Addr, 0)
	assertPanics(t, "double claim", func() {
		Claim(cross(cur))
	})

	stats := GetStats()
	if stats.ConservationDiscrepancy != 0 {
		t.Fatalf("expected 0 conservation discrepancy, got %d", stats.ConservationDiscrepancy)
	}
}

func TestCommitRevealZeroDustRemainderAndWrongSaltRejection(cur realm, t *testing.T) {
	resetForTest()

	// Register 5 jurors + also register claimant as a juror to prove conflict-of-interest exclusion!
	pool := []address{juror1Addr, juror2Addr, juror3Addr, juror4Addr, juror5Addr, claimantAddr}
	for i, addr := range pool {
		testing.SetRealm(testing.NewUserRealm(addr))
		fundSend(addr, 500000)
		RegisterJuror(cross(cur), "Juror "+strconv.Itoa(i+1))
	}

	// Odd prime fee 300,002 ugnot (not divisible by 3 -> base 100,000 + remainder 2 to earliest revealer)
	testing.SetRealm(testing.NewUserRealm(openerAddr))
	fundSend(openerAddr, 300002)
	caseID := OpenCase(cross(cur), claimantAddr.String(), respondentAddr.String(), "sha256:ev-prime-fee-002", 3, 12, 12, "Odd prime fee zero-dust split")

	c := mustGetCase(caseID)
	if len(c.Seats) != 3 {
		t.Fatalf("expected 3 seats, got %d", len(c.Seats))
	}
	seen := make(map[string]bool)
	for _, seat := range c.Seats {
		if seat.Juror == claimantAddr || seat.Juror == respondentAddr || seat.Juror == openerAddr {
			t.Fatalf("conflict-of-interest party %s was drawn onto panel", seat.Juror.String())
		}
		if seen[seat.Juror.String()] {
			t.Fatalf("duplicate juror drawn: %s", seat.Juror.String())
		}
		seen[seat.Juror.String()] = true
	}

	// Commit all 3 seats
	salts := []string{"secret-0", "secret-1", "secret-2"}
	for i, seat := range c.Seats {
		h := ComputeVoteCommit(caseID, seat.Juror.String(), ChoiceClaimant, salts[i])
		testing.SetRealm(testing.NewUserRealm(seat.Juror))
		fundSend(seat.Juror, 0)
		CommitVote(cross(cur), caseID, h)
	}

	// Duplicate commit must panic
	testing.SetRealm(testing.NewUserRealm(c.Seats[0].Juror))
	fundSend(c.Seats[0].Juror, 0)
	assertPanics(t, "duplicate commit", func() {
		CommitVote(cross(cur), caseID, ComputeVoteCommit(caseID, c.Seats[0].Juror.String(), ChoiceRespondent, "other"))
	})

	// Early reveal during COMMIT window must panic
	testing.SetRealm(testing.NewUserRealm(c.Seats[0].Juror))
	fundSend(c.Seats[0].Juror, 0)
	assertPanics(t, "early reveal before commit deadline", func() {
		RevealVote(cross(cur), caseID, ChoiceClaimant, salts[0])
	})

	// Move to REVEAL phase
	testing.SkipHeights(12)

	// Wrong salt must panic
	testing.SetRealm(testing.NewUserRealm(c.Seats[1].Juror))
	fundSend(c.Seats[1].Juror, 0)
	assertPanics(t, "wrong salt reveal", func() {
		RevealVote(cross(cur), caseID, ChoiceClaimant, "tampered-salt")
	})

	// Wrong choice must panic
	testing.SetRealm(testing.NewUserRealm(c.Seats[1].Juror))
	fundSend(c.Seats[1].Juror, 0)
	assertPanics(t, "wrong choice reveal", func() {
		RevealVote(cross(cur), caseID, ChoiceRespondent, salts[1])
	})

	// Reveal seat[2] FIRST so seat[2] is earliest coherent revealer and must get the +2 remainder dust!
	testing.SetRealm(testing.NewUserRealm(c.Seats[2].Juror))
	fundSend(c.Seats[2].Juror, 0)
	RevealVote(cross(cur), caseID, ChoiceClaimant, salts[2])

	testing.SetRealm(testing.NewUserRealm(c.Seats[0].Juror))
	fundSend(c.Seats[0].Juror, 0)
	RevealVote(cross(cur), caseID, ChoiceClaimant, salts[0])

	// Cannot finalize before all reveal if still inside reveal window
	testing.SetRealm(testing.NewUserRealm(outsiderAddr))
	fundSend(outsiderAddr, 0)
	assertPanics(t, "premature finalize with 1 seat unrevealed", func() {
		FinalizeCase(cross(cur), caseID)
	})

	testing.SetRealm(testing.NewUserRealm(c.Seats[1].Juror))
	fundSend(c.Seats[1].Juror, 0)
	RevealVote(cross(cur), caseID, ChoiceClaimant, salts[1])

	// Now all 3 revealed -> can finalize immediately inside reveal window
	testing.SetRealm(testing.NewUserRealm(outsiderAddr))
	fundSend(outsiderAddr, 0)
	verdict := FinalizeCase(cross(cur), caseID)
	if verdict != VerdictClaimant {
		t.Fatalf("expected CLAIMANT, got %s", verdict)
	}

	if c.Seats[2].RewardUgnot != 100002 {
		t.Fatalf("expected earliest revealer seat[2] reward 100002, got %d", c.Seats[2].RewardUgnot)
	}
	if c.Seats[0].RewardUgnot != 100000 || c.Seats[1].RewardUgnot != 100000 {
		t.Fatalf("expected seat[0]=100000 seat[1]=100000, got %d %d", c.Seats[0].RewardUgnot, c.Seats[1].RewardUgnot)
	}
	if c.Seats[0].RewardUgnot+c.Seats[1].RewardUgnot+c.Seats[2].RewardUgnot != 300002 {
		t.Fatalf("zero-dust sum mismatch")
	}

	stats := GetStats()
	if stats.ConservationDiscrepancy != 0 {
		t.Fatalf("conservation discrepancy=%d", stats.ConservationDiscrepancy)
	}
}

func TestIncoherentDissentAndNoShowSlashing5JurorPanel(cur realm, t *testing.T) {
	resetForTest()

	pool := []address{juror1Addr, juror2Addr, juror3Addr, juror4Addr, juror5Addr}
	for i, addr := range pool {
		testing.SetRealm(testing.NewUserRealm(addr))
		fundSend(addr, 500000)
		RegisterJuror(cross(cur), "Panel5 J"+strconv.Itoa(i+1))
	}

	// Open 5-juror case with prime fee 500,005 ugnot
	testing.SetRealm(testing.NewUserRealm(openerAddr))
	fundSend(openerAddr, 500005)
	caseID := OpenCase(cross(cur), claimantAddr.String(), respondentAddr.String(), "sha256:ev-5panel-slash", 5, 10, 10, "5-juror slashing & Schelling reward")

	c := mustGetCase(caseID)
	// Seats 0,1,2 -> RESPONDENT (coherent majority 3/5)
	// Seat 3 -> CLAIMANT (dissent -> slashed 200k)
	// Seat 4 -> commits but NEVER reveals (no-show -> slashed 200k)
	choices := []int{ChoiceRespondent, ChoiceRespondent, ChoiceRespondent, ChoiceClaimant, ChoiceClaimant}
	for i, seat := range c.Seats {
		h := ComputeVoteCommit(caseID, seat.Juror.String(), choices[i], "salt5-"+strconv.Itoa(i))
		testing.SetRealm(testing.NewUserRealm(seat.Juror))
		fundSend(seat.Juror, 0)
		CommitVote(cross(cur), caseID, h)
	}

	testing.SkipHeights(10)
	// Reveal seats 0, 1, 2, 3 (seat 4 skips reveal)
	for i := 0; i < 4; i++ {
		seat := c.Seats[i]
		testing.SetRealm(testing.NewUserRealm(seat.Juror))
		fundSend(seat.Juror, 0)
		RevealVote(cross(cur), caseID, choices[i], "salt5-"+strconv.Itoa(i))
	}

	// Advance past reveal deadline and finalize
	testing.SkipHeights(10)
	testing.SetRealm(testing.NewUserRealm(openerAddr))
	fundSend(openerAddr, 0)
	verdict := FinalizeCase(cross(cur), caseID)
	if verdict != VerdictRespondent {
		t.Fatalf("expected RESPONDENT verdict, got %s", verdict)
	}

	// Total reward pool = 500,005 fee + 400,000 slashed (2 * 200,000) = 900,005
	// Divided across 3 coherent jurors: base = 300,001, remainder = 2 -> seat[0] gets 300,003; seat[1]=300,001; seat[2]=300,001
	if c.TotalSlashedUgnot != 400000 || c.TotalDistributedUgnot != 900005 {
		t.Fatalf("unexpected totals: slashed=%d dist=%d", c.TotalSlashedUgnot, c.TotalDistributedUgnot)
	}
	if c.Seats[0].RewardUgnot != 300003 || c.Seats[1].RewardUgnot != 300001 || c.Seats[2].RewardUgnot != 300001 {
		t.Fatalf("unexpected coherent rewards: %d, %d, %d", c.Seats[0].RewardUgnot, c.Seats[1].RewardUgnot, c.Seats[2].RewardUgnot)
	}
	if c.Seats[3].Outcome != OutcomeSlashedDissent || c.Seats[3].SlashedUgnot != 200000 {
		t.Fatalf("expected seat[3] SLASHED_DISSENT 200000, got %s %d", c.Seats[3].Outcome, c.Seats[3].SlashedUgnot)
	}
	if c.Seats[4].Outcome != OutcomeSlashedNoReveal || c.Seats[4].SlashedUgnot != 200000 {
		t.Fatalf("expected seat[4] SLASHED_NO_REVEAL 200000, got %s %d", c.Seats[4].Outcome, c.Seats[4].SlashedUgnot)
	}

	// Verify slashed jurors lost 200k stake (500k -> 300k available) and coherent jurors kept 500k available + claimable reward
	jDissent := mustGetJuror(c.Seats[3].Juror)
	if jDissent.AvailableStake != 300000 || jDissent.SlashedCount != 1 || jDissent.TotalSlashedUgnot != 200000 {
		t.Fatalf("unexpected dissenter juror state: avail=%d slashed=%d", jDissent.AvailableStake, jDissent.SlashedCount)
	}
	jCoherent0 := mustGetJuror(c.Seats[0].Juror)
	if jCoherent0.AvailableStake != 500000 || jCoherent0.LockedStake != 0 || GetClaimable(jCoherent0.Addr.String()) != 300003 {
		t.Fatalf("unexpected coherent juror0 state: avail=%d locked=%d claimable=%d", jCoherent0.AvailableStake, jCoherent0.LockedStake, GetClaimable(jCoherent0.Addr.String()))
	}

	// Claim coherent rewards and confirm conservation == 0
	for i := 0; i < 3; i++ {
		addr := c.Seats[i].Juror
		testing.SetRealm(testing.NewUserRealm(addr))
		fundSend(addr, 0)
		Claim(cross(cur))
	}
	if GetStats().ConservationDiscrepancy != 0 {
		t.Fatalf("expected 0 conservation discrepancy")
	}
}

func TestHungNoQuorumSlashesNoShowAndRefundsOpener(cur realm, t *testing.T) {
	resetForTest()

	pool := []address{juror1Addr, juror2Addr, juror3Addr}
	for i, addr := range pool {
		testing.SetRealm(testing.NewUserRealm(addr))
		fundSend(addr, 500000)
		RegisterJuror(cross(cur), "Hung J"+strconv.Itoa(i+1))
	}

	testing.SetRealm(testing.NewUserRealm(openerAddr))
	fundSend(openerAddr, 300000)
	caseID := OpenCase(cross(cur), claimantAddr.String(), respondentAddr.String(), "sha256:ev-hung-tie", 3, 8, 8, "1-1 tie with 1 no-show")

	c := mustGetCase(caseID)
	// Seat 0 -> CLAIMANT, Seat 1 -> RESPONDENT, Seat 2 -> never commits
	testing.SetRealm(testing.NewUserRealm(c.Seats[0].Juror))
	fundSend(c.Seats[0].Juror, 0)
	CommitVote(cross(cur), caseID, ComputeVoteCommit(caseID, c.Seats[0].Juror.String(), ChoiceClaimant, "s0"))

	testing.SetRealm(testing.NewUserRealm(c.Seats[1].Juror))
	fundSend(c.Seats[1].Juror, 0)
	CommitVote(cross(cur), caseID, ComputeVoteCommit(caseID, c.Seats[1].Juror.String(), ChoiceRespondent, "s1"))

	testing.SkipHeights(8)
	testing.SetRealm(testing.NewUserRealm(c.Seats[0].Juror))
	fundSend(c.Seats[0].Juror, 0)
	RevealVote(cross(cur), caseID, ChoiceClaimant, "s0")

	testing.SetRealm(testing.NewUserRealm(c.Seats[1].Juror))
	fundSend(c.Seats[1].Juror, 0)
	RevealVote(cross(cur), caseID, ChoiceRespondent, "s1")

	testing.SkipHeights(8)
	testing.SetRealm(testing.NewUserRealm(openerAddr))
	fundSend(openerAddr, 0)
	verdict := FinalizeCase(cross(cur), caseID)
	if verdict != VerdictHung {
		t.Fatalf("expected HUNG_NO_QUORUM, got %s", verdict)
	}

	// Opener receives full 300,000 fee refund; seats 0 & 1 split seat 2's 200,000 slashed bond (100,000 each)
	if GetClaimable(openerAddr.String()) != 300000 {
		t.Fatalf("expected opener fee refund 300000, got %d", GetClaimable(openerAddr.String()))
	}
	if c.Seats[0].Outcome != OutcomeRefundedHung || c.Seats[0].RewardUgnot != 100000 {
		t.Fatalf("expected seat[0] REFUNDED_HUNG +100000, got %s %d", c.Seats[0].Outcome, c.Seats[0].RewardUgnot)
	}
	if c.Seats[1].Outcome != OutcomeRefundedHung || c.Seats[1].RewardUgnot != 100000 {
		t.Fatalf("expected seat[1] REFUNDED_HUNG +100000, got %s %d", c.Seats[1].Outcome, c.Seats[1].RewardUgnot)
	}
	if c.Seats[2].Outcome != OutcomeSlashedNoReveal || c.Seats[2].SlashedUgnot != 200000 {
		t.Fatalf("expected seat[2] SLASHED_NO_REVEAL 200000, got %s %d", c.Seats[2].Outcome, c.Seats[2].SlashedUgnot)
	}

	// Opener claims full refund
	balBefore := banker.NewReadonlyBanker().GetCoin(openerAddr, "ugnot")
	testing.SetRealm(testing.NewUserRealm(openerAddr))
	fundSend(openerAddr, 0)
	if got := Claim(cross(cur)); got != 300000 {
		t.Fatalf("expected opener claim 300000, got %d", got)
	}
	if banker.NewReadonlyBanker().GetCoin(openerAddr, "ugnot")-balBefore != 300000 {
		t.Fatalf("unexpected opener banker delta")
	}
	if GetStats().ConservationDiscrepancy != 0 {
		t.Fatalf("conservation discrepancy must be 0")
	}
}

func TestAppealEscalation3To5FreshDisjointPanelAndGuards(cur realm, t *testing.T) {
	resetForTest()

	// Register 8 jurors so a 3-juror round 1 can escalate to 5 100%-disjoint fresh jurors!
	pool := []address{juror1Addr, juror2Addr, juror3Addr, juror4Addr, juror5Addr, juror6Addr, juror7Addr, juror8Addr}
	for i, addr := range pool {
		testing.SetRealm(testing.NewUserRealm(addr))
		fundSend(addr, 600000)
		RegisterJuror(cross(cur), "Court Juror "+strconv.Itoa(i+1))
	}

	// Open Round-1 3-juror case
	testing.SetRealm(testing.NewUserRealm(openerAddr))
	fundSend(openerAddr, 300000)
	case1ID := OpenCase(cross(cur), claimantAddr.String(), respondentAddr.String(), "sha256:ev-appeal-case", 3, 10, 10, "Cross-realm bridge SLA breach")

	c1 := mustGetCase(case1ID)
	r1Choices := []int{ChoiceClaimant, ChoiceClaimant, ChoiceRespondent}
	for i, seat := range c1.Seats {
		testing.SetRealm(testing.NewUserRealm(seat.Juror))
		fundSend(seat.Juror, 0)
		CommitVote(cross(cur), case1ID, ComputeVoteCommit(case1ID, seat.Juror.String(), r1Choices[i], "r1-"+strconv.Itoa(i)))
	}
	testing.SkipHeights(10)
	for i, seat := range c1.Seats {
		testing.SetRealm(testing.NewUserRealm(seat.Juror))
		fundSend(seat.Juror, 0)
		RevealVote(cross(cur), case1ID, r1Choices[i], "r1-"+strconv.Itoa(i))
	}
	testing.SetRealm(testing.NewUserRealm(openerAddr))
	fundSend(openerAddr, 0)
	if v := FinalizeCase(cross(cur), case1ID); v != VerdictClaimant {
		t.Fatalf("expected round-1 CLAIMANT, got %s", v)
	}

	// Outsider cannot appeal
	testing.SetRealm(testing.NewUserRealm(outsiderAddr))
	fundSend(outsiderAddr, 500000)
	assertPanics(t, "outsider appeal", func() {
		AppealCase(cross(cur), case1ID)
	})

	// Underfunded appeal fee must panic
	testing.SetRealm(testing.NewUserRealm(respondentAddr))
	fundSend(respondentAddr, 499999)
	assertPanics(t, "underfunded appeal", func() {
		AppealCase(cross(cur), case1ID)
	})

	// Respondent appeals within AppealWindowBlocks -> spawns 5-juror Case #2
	testing.SetRealm(testing.NewUserRealm(respondentAddr))
	fundSend(respondentAddr, 500000)
	case2ID := AppealCase(cross(cur), case1ID)
	if case2ID != 2 {
		t.Fatalf("expected appeal case ID 2, got %d", case2ID)
	}
	if c1.AppealedToCaseID != 2 {
		t.Fatalf("expected parent AppealedToCaseID=2, got %d", c1.AppealedToCaseID)
	}

	c2 := mustGetCase(case2ID)
	if c2.Round != 2 || c2.PanelSize != 5 || c2.ParentCaseID != 1 {
		t.Fatalf("unexpected appeal case metadata: round=%d panel=%d parent=%d", c2.Round, c2.PanelSize, c2.ParentCaseID)
	}

	// Verify 0 overlap between Round-1 panel (3) and Round-2 panel (5)
	r1Set := make(map[string]bool)
	for _, s := range c1.Seats {
		r1Set[s.Juror.String()] = true
	}
	for _, s := range c2.Seats {
		if r1Set[s.Juror.String()] {
			t.Fatalf("round-2 appeal drew prior round-1 juror %s despite 5 fresh jurors available", s.Juror.String())
		}
	}

	// Duplicate appeal on Case #1 must panic
	testing.SetRealm(testing.NewUserRealm(claimantAddr))
	fundSend(claimantAddr, 500000)
	assertPanics(t, "duplicate appeal", func() {
		AppealCase(cross(cur), case1ID)
	})

	// Complete Round-2 appeal (4-1 overturn to RESPONDENT)
	r2Choices := []int{ChoiceRespondent, ChoiceRespondent, ChoiceRespondent, ChoiceRespondent, ChoiceClaimant}
	for i, seat := range c2.Seats {
		testing.SetRealm(testing.NewUserRealm(seat.Juror))
		fundSend(seat.Juror, 0)
		CommitVote(cross(cur), case2ID, ComputeVoteCommit(case2ID, seat.Juror.String(), r2Choices[i], "r2-"+strconv.Itoa(i)))
	}
	testing.SkipHeights(10)
	for i, seat := range c2.Seats {
		testing.SetRealm(testing.NewUserRealm(seat.Juror))
		fundSend(seat.Juror, 0)
		RevealVote(cross(cur), case2ID, r2Choices[i], "r2-"+strconv.Itoa(i))
	}
	testing.SetRealm(testing.NewUserRealm(respondentAddr))
	fundSend(respondentAddr, 0)
	if v2 := FinalizeCase(cross(cur), case2ID); v2 != VerdictRespondent {
		t.Fatalf("expected round-2 RESPONDENT overturn, got %s", v2)
	}

	// Round-2 5-juror court is final and cannot be appealed again
	testing.SetRealm(testing.NewUserRealm(claimantAddr))
	fundSend(claimantAddr, 500000)
	assertPanics(t, "appeal round-2 final court", func() {
		AppealCase(cross(cur), case2ID)
	})

	if GetStats().ConservationDiscrepancy != 0 {
		t.Fatalf("conservation discrepancy must be 0 after full appeal cycle")
	}
}

func TestUnauthorizedGuardsRenderRoutesAndJSON(cur realm, t *testing.T) {
	resetForTest()
	_ = runtime.ChainHeight()

	pool := []address{juror1Addr, juror2Addr, juror3Addr}
	for i, addr := range pool {
		testing.SetRealm(testing.NewUserRealm(addr))
		fundSend(addr, 500000)
		RegisterJuror(cross(cur), "Guard J"+strconv.Itoa(i+1))
	}

	testing.SetRealm(testing.NewUserRealm(openerAddr))
	fundSend(openerAddr, 300000)
	caseID := OpenCase(cross(cur), claimantAddr.String(), respondentAddr.String(), "sha256:ev-render-test", 3, 6, 6, "Render & guard verification")

	// Outsider cannot commit
	testing.SetRealm(testing.NewUserRealm(outsiderAddr))
	fundSend(outsiderAddr, 0)
	assertPanics(t, "non-juror commit", func() {
		CommitVote(cross(cur), caseID, ComputeVoteCommit(caseID, outsiderAddr.String(), ChoiceClaimant, "x"))
	})

	// Invalid hex digest rejected
	c := mustGetCase(caseID)
	testing.SetRealm(testing.NewUserRealm(c.Seats[0].Juror))
	fundSend(c.Seats[0].Juror, 0)
	assertPanics(t, "invalid hex digest", func() {
		CommitVote(cross(cur), caseID, "not-a-valid-sha256-hex")
	})

	// Check all Gnoweb Render routes and JSON getters
	home := Render("")
	if !strings.Contains(home, "DisputeJury") || !strings.Contains(home, "0 discrepancy") {
		t.Fatalf("unexpected home render: %s", home)
	}
	caseView := Render("case/1")
	if !strings.Contains(caseView, "Case Docket #1") || !strings.Contains(caseView, "sha256:ev-render-test") {
		t.Fatalf("unexpected case render: %s", caseView)
	}
	jurorsView := Render("jurors")
	if !strings.Contains(jurorsView, "Staked Juror Registry") || !strings.Contains(jurorsView, "Guard J1") {
		t.Fatalf("unexpected jurors render: %s", jurorsView)
	}
	auditView := Render("audit")
	if !strings.Contains(auditView, "CASE_OPENED") {
		t.Fatalf("unexpected audit render: %s", auditView)
	}
	safetyView := Render("safety")
	if !strings.Contains(safetyView, "Strict 5-Bucket Conservation") {
		t.Fatalf("unexpected safety render: %s", safetyView)
	}
	notFound := Render("unknown")
	if !strings.Contains(notFound, "404") {
		t.Fatalf("expected 404 render, got: %s", notFound)
	}

	statsJSON := GetStatsJSON()
	if !strings.Contains(statsJSON, `"conservationDiscrepancy":0`) {
		t.Fatalf("unexpected stats JSON: %s", statsJSON)
	}
	caseJSON := GetCaseJSON(1)
	if !strings.Contains(caseJSON, `"panelSize":3`) {
		t.Fatalf("unexpected case JSON: %s", caseJSON)
	}
	jurorJSON := GetJurorJSON(juror1Addr.String())
	if !strings.Contains(jurorJSON, `"label":"Guard J1"`) {
		t.Fatalf("unexpected juror JSON: %s", jurorJSON)
	}
}

func TestExpiredAppealWindowAndTotalNoShowCompensation(cur realm, t *testing.T) {
	resetForTest()

	pool := []address{juror1Addr, juror2Addr, juror3Addr, juror4Addr, juror5Addr}
	for i, addr := range pool {
		testing.SetRealm(testing.NewUserRealm(addr))
		fundSend(addr, 500000)
		RegisterJuror(cross(cur), "NoShow J"+strconv.Itoa(i+1))
	}

	testing.SetRealm(testing.NewUserRealm(openerAddr))
	fundSend(openerAddr, 300000)
	caseID := OpenCase(cross(cur), claimantAddr.String(), respondentAddr.String(), "sha256:ev-total-noshow", 3, 5, 5, "Total court no-show compensation")

	// Nobody commits or reveals -> advance past reveal deadline
	testing.SkipHeights(10)
	testing.SetRealm(testing.NewUserRealm(openerAddr))
	fundSend(openerAddr, 0)
	if v := FinalizeCase(cross(cur), caseID); v != VerdictHung {
		t.Fatalf("expected HUNG_NO_QUORUM on total no-show, got %s", v)
	}

	// Opener gets full 300,000 fee + 600,000 (3 * 200,000 slashed bonds) = 900,000!
	if got := GetClaimable(openerAddr.String()); got != 900000 {
		t.Fatalf("expected opener total no-show compensation 900000, got %d", got)
	}

	// Advance past AppealWindowBlocks (40 + 1 = 41 blocks) -> Appeal must panic
	testing.SkipHeights(41)
	testing.SetRealm(testing.NewUserRealm(claimantAddr))
	fundSend(claimantAddr, 500000)
	assertPanics(t, "appeal after appeal window expired", func() {
		AppealCase(cross(cur), caseID)
	})

	if GetStats().ConservationDiscrepancy != 0 {
		t.Fatalf("conservation discrepancy must be 0")
	}
}
