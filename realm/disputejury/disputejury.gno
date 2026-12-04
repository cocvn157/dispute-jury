package disputejury

import (
	"chain"
	"chain/banker"
	"chain/runtime"
	"chain/runtime/unsafe"
	"crypto/sha256"
	"encoding/hex"
	"strconv"
	"strings"

	"gno.land/p/nt/avl/v0"
	"gno.land/p/nt/seqid/v0"
	"gno.land/p/nt/ufmt/v0"
)

const (
	DenomUgnot                  = "ugnot"
	MinJurorStakeUgnot    int64 = 500000
	SlashBondUgnot        int64 = 200000
	MinJurorFeeUgnot      int64 = 100000
	AppealWindowBlocks    int64 = 40
	MaxLabelLen                 = 64
	MaxEvidenceLen              = 128
	MaxSummaryLen               = 140
	MaxSaltLen                  = 128
	MaxWindowBlocks       int64 = 100000
	MaxInt64              int64 = 1<<63 - 1
	genesisDigest               = "0000000000000000000000000000000000000000000000000000000000000000"

	ChoiceNone       = 0
	ChoiceClaimant   = 1
	ChoiceRespondent = 2

	VerdictPending    = "PENDING"
	VerdictClaimant   = "CLAIMANT"
	VerdictRespondent = "RESPONDENT"
	VerdictHung       = "HUNG_NO_QUORUM"

	OutcomePending         = "PENDING"
	OutcomeCoherent        = "COHERENT"
	OutcomeSlashedDissent  = "SLASHED_DISSENT"
	OutcomeSlashedNoReveal = "SLASHED_NO_REVEAL"
	OutcomeRefundedHung    = "REFUNDED_HUNG"
)

// Juror stores staking, locking, and Schelling-point coherence telemetry for a court juror.
type Juror struct {
	Addr              address
	Label             string
	Active            bool
	AvailableStake    int64
	LockedStake       int64
	CasesDrawn        int
	CoherentVotes     int
	SlashedCount      int
	TotalEarnedUgnot  int64
	TotalSlashedUgnot int64
	RegisteredHeight  int64
}

// PanelSeat records a drawn juror's sealed commitment, revealed ballot, and settlement outcome.
type PanelSeat struct {
	Juror             address
	LockedBond        int64
	CommitHex         string
	CommitHeight      int64
	Revealed          bool
	Choice            int
	RevealHeight      int64
	RevealOrder       int
	Outcome           string
	BondReturnedUgnot int64
	RewardUgnot       int64
	SlashedUgnot      int64
}

// DisputeCase represents a deterministic commit-reveal arbitration docket.
type DisputeCase struct {
	ID                    uint64
	ParentCaseID          uint64
	AppealedToCaseID      uint64
	Round                 int
	Opener                address
	Claimant              address
	Respondent            address
	EvidenceHash          string
	Summary               string
	PanelSize             int
	ArbitrationFee        int64
	TotalLockedBonds      int64
	OpenedHeight          int64
	CommitDeadline        int64
	RevealDeadline        int64
	FinalizedHeight       int64
	AppealDeadline        int64
	DrawSeed              string
	Seats                 []*PanelSeat
	RevealSeq             int
	Finalized             bool
	Verdict               string
	ClaimantVotes         int
	RespondentVotes       int
	NoShowCount           int
	TotalSlashedUgnot     int64
	TotalDistributedUgnot int64
	LatestReceiptDigest   string
}

// AuditEntry stores a SHA-256 hash-chained court ledger event.
type AuditEntry struct {
	Seq         uint64
	Height      int64
	Action      string
	CaseID      uint64
	Actor       address
	AmountUgnot int64
	Note        string
	PrevDigest  string
	Digest      string
}

// CourtStats summarizes live court accounting and conservation buckets.
type CourtStats struct {
	ChainID                  string
	BlockHeight              int64
	JurorCount               int
	ActiveJurorCount         int
	CaseCount                int
	OpenCaseCount            int
	FinalizedCaseCount       int
	AppealedCaseCount        int
	AuditCount               int
	TotalDepositedUgnot      int64
	TotalAvailableStakeUgnot int64
	TotalLockedStakeUgnot    int64
	TotalEscrowedFeesUgnot   int64
	TotalClaimableUgnot      int64
	TotalClaimedUgnot        int64
	TotalSlashedUgnot        int64
	ConservationDiscrepancy  int64
	LatestAuditDigest        string
}

var (
	jurorsByAddr             *avl.Tree // addr.String() -> *Juror
	casesByID                *avl.Tree // padUint64Key(id) -> *DisputeCase
	claimableByAddr          *avl.Tree // addr.String() -> int64
	claimedByAddr            *avl.Tree // addr.String() -> int64
	auditsBySeq              *avl.Tree // padUint64Key(seq) -> *AuditEntry
	nextCaseSeq              seqid.ID
	nextAuditSeq             seqid.ID
	latestAuditDigest        string
	totalDepositedUgnot      int64
	totalAvailableStakeUgnot int64
	totalLockedStakeUgnot    int64
	totalEscrowedFeesUgnot   int64
	totalClaimableUgnot      int64
	totalClaimedUgnot        int64
	totalSlashedCumulative   int64
)

func init() {
	jurorsByAddr = avl.NewTree()
	casesByID = avl.NewTree()
	claimableByAddr = avl.NewTree()
	claimedByAddr = avl.NewTree()
	auditsBySeq = avl.NewTree()
	latestAuditDigest = genesisDigest
}

// RegisterJuror stakes ugnot into the active arbitration juror pool (or tops up an existing juror).
func RegisterJuror(cur realm, label string) int64 {
	require(cur.Previous().IsUserCall(), "RegisterJuror must be called directly by an EOA")
	caller := cur.Previous().Address()
	require(caller.IsValid(), "invalid juror address")

	cleanLabel := strings.TrimSpace(label)
	require(len(cleanLabel) >= 2 && len(cleanLabel) <= MaxLabelLen, "juror label must be 2..64 chars")

	deposit := unsafe.OriginSend().AmountOf(DenomUgnot)
	require(deposit > 0, "must attach positive ugnot stake")

	curHeight := runtime.ChainHeight()
	val := jurorsByAddr.Get(caller.String())
	var j *Juror
	if val == nil {
		require(deposit >= MinJurorStakeUgnot, "initial juror stake must be at least 500000 ugnot")
		j = &Juror{
			Addr:             caller,
			Label:            cleanLabel,
			Active:           true,
			AvailableStake:   deposit,
			LockedStake:      0,
			RegisteredHeight: curHeight,
		}
		jurorsByAddr.Set(caller.String(), j)
	} else {
		j = val.(*Juror)
		newAvailable := safeAddInt64(j.AvailableStake, deposit)
		if !j.Active {
			require(safeAddInt64(newAvailable, j.LockedStake) >= MinJurorStakeUgnot, "re-activation stake must reach minimum 500000 ugnot")
			j.Active = true
		}
		j.AvailableStake = newAvailable
		j.Label = cleanLabel
	}

	totalDepositedUgnot = safeAddInt64(totalDepositedUgnot, deposit)
	totalAvailableStakeUgnot = safeAddInt64(totalAvailableStakeUgnot, deposit)

	assertGlobalConservation()

	appendAudit(
		"JUROR_REGISTERED",
		0,
		caller,
		deposit,
		ufmt.Sprintf("label=%s avail=%d locked=%d", cleanLabel, j.AvailableStake, j.LockedStake),
	)

	chain.Emit(
		"JurorRegistered",
		"juror", caller.String(),
		"label", cleanLabel,
		"deposit_ugnot", strconv.FormatInt(deposit, 10),
		"available_stake_ugnot", strconv.FormatInt(j.AvailableStake, 10),
	)
	return j.AvailableStake
}

// UnstakeJuror deactivates a juror and routes their entire unlocked stake into the CEI pull-claim ledger.
// Strictly reverts if any bond is still locked in an active unfinalized dispute.
func UnstakeJuror(cur realm) int64 {
	require(cur.Previous().IsUserCall(), "UnstakeJuror must be called directly by an EOA")
	caller := cur.Previous().Address()
	require(caller.IsValid(), "invalid juror address")
	require(unsafe.OriginSend().AmountOf(DenomUgnot) == 0, "UnstakeJuror does not accept attached ugnot")

	j := mustGetJuror(caller)
	require(j.LockedStake == 0, "cannot unstake while juror bond is locked in an active case")
	require(j.AvailableStake > 0, "no available stake to unstake")

	amount := j.AvailableStake
	j.AvailableStake = 0
	j.Active = false
	totalAvailableStakeUgnot = safeSubInt64(totalAvailableStakeUgnot, amount)
	creditClaimable(caller, amount)

	assertGlobalConservation()

	appendAudit(
		"JUROR_UNSTAKED",
		0,
		caller,
		amount,
		"routed to CEI pull-claim ledger",
	)

	chain.Emit(
		"JurorUnstaked",
		"juror", caller.String(),
		"amount_ugnot", strconv.FormatInt(amount, 10),
	)
	return amount
}

// OpenCase opens a new arbitration docket, escrows the arbitration fee, deterministically draws an
// odd-sized juror panel (3 or 5) via SHA-256 without replacement, and locks slash bonds per juror.
func OpenCase(
	cur realm,
	claimantStr string,
	respondentStr string,
	evidenceHash string,
	panelSize int,
	commitBlocks int64,
	revealBlocks int64,
	summary string,
) uint64 {
	require(cur.Previous().IsUserCall(), "OpenCase must be called directly by an EOA")
	opener := cur.Previous().Address()
	require(opener.IsValid(), "invalid opener address")

	claimant := address(strings.TrimSpace(claimantStr))
	respondent := address(strings.TrimSpace(respondentStr))
	require(claimant.IsValid(), "invalid claimant address")
	require(respondent.IsValid(), "invalid respondent address")
	require(claimant != respondent, "claimant and respondent must be distinct")

	require(panelSize == 3 || panelSize == 5, "panelSize must be 3 or 5")
	require(commitBlocks >= 1 && commitBlocks <= MaxWindowBlocks, "commitBlocks must be 1..100000")
	require(revealBlocks >= 1 && revealBlocks <= MaxWindowBlocks, "revealBlocks must be 1..100000")

	cleanEvidence := strings.TrimSpace(evidenceHash)
	require(len(cleanEvidence) >= 6 && len(cleanEvidence) <= MaxEvidenceLen, "evidenceHash must be 6..128 chars")

	cleanSummary := strings.TrimSpace(summary)
	require(len(cleanSummary) >= 4 && len(cleanSummary) <= MaxSummaryLen, "summary must be 4..140 chars")

	fee := unsafe.OriginSend().AmountOf(DenomUgnot)
	minFee := int64(panelSize) * MinJurorFeeUgnot
	require(fee >= minFee, "attached arbitration fee is below panel minimum")

	return createCaseInternal(
		0,
		1,
		opener,
		claimant,
		respondent,
		cleanEvidence,
		panelSize,
		commitBlocks,
		revealBlocks,
		cleanSummary,
		fee,
		nil,
	)
}

// CommitVote records a drawn juror's sealed SHA-256 ballot digest during the COMMIT window.
// Expected digest: sha256(caseId + ":" + jurorAddr + ":" + choice + ":" + salt) as 64 lowercase hex chars.
func CommitVote(cur realm, caseID uint64, commitHex string) {
	require(cur.Previous().IsUserCall(), "CommitVote must be called directly by an EOA")
	caller := cur.Previous().Address()
	require(caller.IsValid(), "invalid juror address")
	require(unsafe.OriginSend().AmountOf(DenomUgnot) == 0, "CommitVote does not accept attached ugnot")

	c := mustGetCase(caseID)
	require(!c.Finalized, "case is already finalized")

	curHeight := runtime.ChainHeight()
	require(curHeight < c.CommitDeadline, "commit window has closed")

	cleanHex := strings.ToLower(strings.TrimSpace(commitHex))
	require(isValidHex64(cleanHex), "commitHex must be a 64-character lowercase hex SHA-256 digest")

	seat := mustFindSeat(c, caller)
	require(seat.CommitHex == "", "juror has already committed a sealed ballot")

	seat.CommitHex = cleanHex
	seat.CommitHeight = curHeight
	c.LatestReceiptDigest = computeReceiptDigest(
		c.LatestReceiptDigest,
		"VOTE_COMMITTED",
		c.ID,
		curHeight,
		caller,
		0,
		shortDigest(cleanHex),
	)

	assertGlobalConservation()

	appendAudit(
		"VOTE_COMMITTED",
		c.ID,
		caller,
		0,
		ufmt.Sprintf("commit=%s", shortDigest(cleanHex)),
	)

	chain.Emit(
		"VoteCommitted",
		"case_id", strconv.FormatUint(c.ID, 10),
		"juror", caller.String(),
		"commit_hex", cleanHex,
	)
}

// RevealVote verifies a drawn juror's SHA-256 ballot preimage during the REVEAL window.
func RevealVote(cur realm, caseID uint64, choice int, salt string) {
	require(cur.Previous().IsUserCall(), "RevealVote must be called directly by an EOA")
	caller := cur.Previous().Address()
	require(caller.IsValid(), "invalid juror address")
	require(unsafe.OriginSend().AmountOf(DenomUgnot) == 0, "RevealVote does not accept attached ugnot")
	require(choice == ChoiceClaimant || choice == ChoiceRespondent, "choice must be 1 (CLAIMANT) or 2 (RESPONDENT)")
	require(len(salt) >= 1 && len(salt) <= MaxSaltLen, "salt must be 1..128 chars")

	c := mustGetCase(caseID)
	require(!c.Finalized, "case is already finalized")

	curHeight := runtime.ChainHeight()
	require(curHeight >= c.CommitDeadline, "reveal window has not opened yet")
	require(curHeight < c.RevealDeadline, "reveal window has closed")

	seat := mustFindSeat(c, caller)
	require(seat.CommitHex != "", "juror did not commit during commit window")
	require(!seat.Revealed, "juror has already revealed ballot")

	expected := ComputeVoteCommit(c.ID, caller.String(), choice, salt)
	require(expected == seat.CommitHex, "reveal preimage does not match sealed commit hash")

	seat.Revealed = true
	seat.Choice = choice
	seat.RevealHeight = curHeight
	c.RevealSeq++
	seat.RevealOrder = c.RevealSeq

	if choice == ChoiceClaimant {
		c.ClaimantVotes++
	} else {
		c.RespondentVotes++
	}

	c.LatestReceiptDigest = computeReceiptDigest(
		c.LatestReceiptDigest,
		"VOTE_REVEALED",
		c.ID,
		curHeight,
		caller,
		int64(choice),
		choiceLabel(choice),
	)

	assertGlobalConservation()

	appendAudit(
		"VOTE_REVEALED",
		c.ID,
		caller,
		0,
		ufmt.Sprintf("choice=%s order=#%d", choiceLabel(choice), seat.RevealOrder),
	)

	chain.Emit(
		"VoteRevealed",
		"case_id", strconv.FormatUint(c.ID, 10),
		"juror", caller.String(),
		"choice", choiceLabel(choice),
		"reveal_order", strconv.Itoa(seat.RevealOrder),
	)
}

// FinalizeCase tallies revealed votes once the reveal deadline passes or all panel jurors have revealed,
// slashes incoherent/non-revealing bonds, unlocks coherent bonds, and distributes fees + slashed pool
// with exact zero-dust conservation.
func FinalizeCase(cur realm, caseID uint64) string {
	require(cur.Previous().IsUserCall(), "FinalizeCase must be called directly by an EOA")
	caller := cur.Previous().Address()
	require(caller.IsValid(), "invalid caller address")
	require(unsafe.OriginSend().AmountOf(DenomUgnot) == 0, "FinalizeCase does not accept attached ugnot")

	c := mustGetCase(caseID)
	require(!c.Finalized, "case is already finalized")

	curHeight := runtime.ChainHeight()
	allRevealed := allSeatsRevealed(c)
	require(curHeight >= c.RevealDeadline || allRevealed, "reveal window still open and not all jurors have revealed")

	majority := c.PanelSize/2 + 1
	winningChoice := ChoiceNone
	if c.ClaimantVotes >= majority {
		c.Verdict = VerdictClaimant
		winningChoice = ChoiceClaimant
	} else if c.RespondentVotes >= majority {
		c.Verdict = VerdictRespondent
		winningChoice = ChoiceRespondent
	} else {
		c.Verdict = VerdictHung
	}

	// Release escrowed fee from active bucket before exact redistribution.
	totalEscrowedFeesUgnot = safeSubInt64(totalEscrowedFeesUgnot, c.ArbitrationFee)
	c.TotalLockedBonds = 0

	var slashedPool int64
	if winningChoice != ChoiceNone {
		coherentSeats := make([]*PanelSeat, 0, c.PanelSize)
		var earliestCoherent *PanelSeat

		for _, seat := range c.Seats {
			j := mustGetJuror(seat.Juror)
			if seat.Revealed && seat.Choice == winningChoice {
				coherentSeats = append(coherentSeats, seat)
				if earliestCoherent == nil || seat.RevealOrder < earliestCoherent.RevealOrder {
					earliestCoherent = seat
				}
			} else {
				// Slash incoherent dissenter or non-revealing juror.
				j.LockedStake = safeSubInt64(j.LockedStake, seat.LockedBond)
				totalLockedStakeUgnot = safeSubInt64(totalLockedStakeUgnot, seat.LockedBond)
				j.SlashedCount++
				j.TotalSlashedUgnot = safeAddInt64(j.TotalSlashedUgnot, seat.LockedBond)
				totalSlashedCumulative = safeAddInt64(totalSlashedCumulative, seat.LockedBond)

				slashedPool = safeAddInt64(slashedPool, seat.LockedBond)
				seat.SlashedUgnot = seat.LockedBond
				seat.BondReturnedUgnot = 0
				seat.RewardUgnot = 0
				if seat.Revealed {
					seat.Outcome = OutcomeSlashedDissent
				} else {
					seat.Outcome = OutcomeSlashedNoReveal
					c.NoShowCount++
				}
			}
		}

		rewardPool := safeAddInt64(c.ArbitrationFee, slashedPool)
		coherentCount := int64(len(coherentSeats))
		require(coherentCount > 0, "majority verdict must have at least one coherent juror")

		baseReward := rewardPool / coherentCount
		remainder := rewardPool % coherentCount

		for _, seat := range coherentSeats {
			j := mustGetJuror(seat.Juror)
			// Unlock bond back to active pool so coherent juror stays eligible or can unstake cleanly.
			j.LockedStake = safeSubInt64(j.LockedStake, seat.LockedBond)
			totalLockedStakeUgnot = safeSubInt64(totalLockedStakeUgnot, seat.LockedBond)
			j.AvailableStake = safeAddInt64(j.AvailableStake, seat.LockedBond)
			totalAvailableStakeUgnot = safeAddInt64(totalAvailableStakeUgnot, seat.LockedBond)

			reward := baseReward
			if seat == earliestCoherent {
				reward = safeAddInt64(reward, remainder)
			}
			j.CoherentVotes++
			j.TotalEarnedUgnot = safeAddInt64(j.TotalEarnedUgnot, reward)
			creditClaimable(j.Addr, reward)

			seat.Outcome = OutcomeCoherent
			seat.BondReturnedUgnot = seat.LockedBond
			seat.RewardUgnot = reward
			seat.SlashedUgnot = 0
		}

		c.TotalSlashedUgnot = slashedPool
		c.TotalDistributedUgnot = rewardPool
	} else {
		// Hung panel / no quorum: slash all non-revealers, return revealing jurors' bonds,
		// split any non-revealer slashed bonds across participating revealers, and refund arbitration fee to opener.
		revealerSeats := make([]*PanelSeat, 0, c.PanelSize)
		var earliestRevealer *PanelSeat

		for _, seat := range c.Seats {
			j := mustGetJuror(seat.Juror)
			if seat.Revealed {
				revealerSeats = append(revealerSeats, seat)
				if earliestRevealer == nil || seat.RevealOrder < earliestRevealer.RevealOrder {
					earliestRevealer = seat
				}
			} else {
				j.LockedStake = safeSubInt64(j.LockedStake, seat.LockedBond)
				totalLockedStakeUgnot = safeSubInt64(totalLockedStakeUgnot, seat.LockedBond)
				j.SlashedCount++
				j.TotalSlashedUgnot = safeAddInt64(j.TotalSlashedUgnot, seat.LockedBond)
				totalSlashedCumulative = safeAddInt64(totalSlashedCumulative, seat.LockedBond)

				slashedPool = safeAddInt64(slashedPool, seat.LockedBond)
				seat.SlashedUgnot = seat.LockedBond
				seat.BondReturnedUgnot = 0
				seat.RewardUgnot = 0
				seat.Outcome = OutcomeSlashedNoReveal
				c.NoShowCount++
			}
		}

		if len(revealerSeats) > 0 {
			revealerCount := int64(len(revealerSeats))
			baseBonus := slashedPool / revealerCount
			remBonus := slashedPool % revealerCount
			for _, seat := range revealerSeats {
				j := mustGetJuror(seat.Juror)
				j.LockedStake = safeSubInt64(j.LockedStake, seat.LockedBond)
				totalLockedStakeUgnot = safeSubInt64(totalLockedStakeUgnot, seat.LockedBond)
				j.AvailableStake = safeAddInt64(j.AvailableStake, seat.LockedBond)
				totalAvailableStakeUgnot = safeAddInt64(totalAvailableStakeUgnot, seat.LockedBond)

				bonus := baseBonus
				if seat == earliestRevealer {
					bonus = safeAddInt64(bonus, remBonus)
				}
				if bonus > 0 {
					j.TotalEarnedUgnot = safeAddInt64(j.TotalEarnedUgnot, bonus)
					creditClaimable(j.Addr, bonus)
				}
				seat.Outcome = OutcomeRefundedHung
				seat.BondReturnedUgnot = seat.LockedBond
				seat.RewardUgnot = bonus
				seat.SlashedUgnot = 0
			}
			// Refund full arbitration fee to case opener on hung court.
			creditClaimable(c.Opener, c.ArbitrationFee)
		} else {
			// Total court no-show: compensate opener with full arbitration fee + all slashed bonds.
			creditClaimable(c.Opener, safeAddInt64(c.ArbitrationFee, slashedPool))
		}

		c.TotalSlashedUgnot = slashedPool
		c.TotalDistributedUgnot = safeAddInt64(c.ArbitrationFee, slashedPool)
	}

	c.Finalized = true
	c.FinalizedHeight = curHeight
	if c.PanelSize == 3 && c.Round == 1 {
		c.AppealDeadline = safeAddInt64(curHeight, AppealWindowBlocks)
	}
	c.LatestReceiptDigest = computeReceiptDigest(
		c.LatestReceiptDigest,
		"CASE_FINALIZED",
		c.ID,
		curHeight,
		caller,
		c.TotalDistributedUgnot,
		ufmt.Sprintf("verdict=%s slashed=%d", c.Verdict, c.TotalSlashedUgnot),
	)

	assertGlobalConservation()

	appendAudit(
		"CASE_FINALIZED",
		c.ID,
		caller,
		c.TotalDistributedUgnot,
		ufmt.Sprintf("verdict=%s votes=%d-%d noshow=%d slashed=%d", c.Verdict, c.ClaimantVotes, c.RespondentVotes, c.NoShowCount, c.TotalSlashedUgnot),
	)

	chain.Emit(
		"CaseFinalized",
		"case_id", strconv.FormatUint(c.ID, 10),
		"verdict", c.Verdict,
		"claimant_votes", strconv.Itoa(c.ClaimantVotes),
		"respondent_votes", strconv.Itoa(c.RespondentVotes),
		"no_show_count", strconv.Itoa(c.NoShowCount),
		"slashed_ugnot", strconv.FormatInt(c.TotalSlashedUgnot, 10),
		"distributed_ugnot", strconv.FormatInt(c.TotalDistributedUgnot, 10),
	)
	return c.Verdict
}

// AppealCase escalates a finalized 3-juror round-1 docket to a fresh 5-juror appeal panel
// within the appeal window upon posting the 5-seat appeal arbitration fee.
func AppealCase(cur realm, caseID uint64) uint64 {
	require(cur.Previous().IsUserCall(), "AppealCase must be called directly by an EOA")
	caller := cur.Previous().Address()
	require(caller.IsValid(), "invalid appellant address")

	parent := mustGetCase(caseID)
	require(parent.Finalized, "cannot appeal an unfinalized case")
	require(parent.Round == 1 && parent.PanelSize == 3, "only round-1 3-juror cases can be appealed to a 5-juror court")
	require(parent.AppealedToCaseID == 0, "case has already been appealed")
	require(caller == parent.Claimant || caller == parent.Respondent || caller == parent.Opener, "only claimant, respondent, or opener may appeal")

	curHeight := runtime.ChainHeight()
	require(curHeight <= parent.AppealDeadline, "appeal window has expired")

	appealFee := unsafe.OriginSend().AmountOf(DenomUgnot)
	minAppealFee := int64(5) * MinJurorFeeUgnot
	require(appealFee >= minAppealFee, "attached appeal fee must be at least 500000 ugnot for a 5-juror panel")

	priorPanel := make([]address, 0, len(parent.Seats))
	for _, seat := range parent.Seats {
		priorPanel = append(priorPanel, seat.Juror)
	}

	commitBlocks := parent.CommitDeadline - parent.OpenedHeight
	revealBlocks := parent.RevealDeadline - parent.CommitDeadline
	appealSummary := parent.Summary
	if !strings.HasPrefix(appealSummary, "[APPEAL] ") && len(appealSummary)+9 <= MaxSummaryLen {
		appealSummary = "[APPEAL] " + appealSummary
	}

	childID := createCaseInternal(
		parent.ID,
		2,
		caller,
		parent.Claimant,
		parent.Respondent,
		parent.EvidenceHash,
		5,
		commitBlocks,
		revealBlocks,
		appealSummary,
		appealFee,
		priorPanel,
	)

	parent.AppealedToCaseID = childID
	parent.LatestReceiptDigest = computeReceiptDigest(
		parent.LatestReceiptDigest,
		"CASE_APPEALED",
		parent.ID,
		curHeight,
		caller,
		appealFee,
		ufmt.Sprintf("escalated_to=#%d", childID),
	)

	assertGlobalConservation()

	appendAudit(
		"CASE_APPEALED",
		parent.ID,
		caller,
		appealFee,
		ufmt.Sprintf("escalated 3->5 panel to case #%d", childID),
	)

	chain.Emit(
		"CaseAppealed",
		"parent_case_id", strconv.FormatUint(parent.ID, 10),
		"appeal_case_id", strconv.FormatUint(childID, 10),
		"appellant", caller.String(),
		"appeal_fee_ugnot", strconv.FormatInt(appealFee, 10),
	)
	return childID
}

// Claim withdraws the caller's entire accumulated pull-claim balance (juror rewards, unstaked
// principal, and hung-case fee refunds) using strict Checks-Effects-Interactions.
func Claim(cur realm) int64 {
	require(cur.Previous().IsUserCall(), "Claim must be called directly by an EOA")
	caller := cur.Previous().Address()
	require(caller.IsValid(), "invalid caller address")
	require(unsafe.OriginSend().AmountOf(DenomUgnot) == 0, "Claim does not accept attached ugnot")

	amount := GetClaimable(caller.String())
	require(amount > 0, "no claimable ugnot balance")

	// Checks-Effects-Interactions: commit state updates before external banker transfer.
	claimableByAddr.Set(caller.String(), int64(0))
	totalClaimableUgnot = safeSubInt64(totalClaimableUgnot, amount)
	totalClaimedUgnot = safeAddInt64(totalClaimedUgnot, amount)

	prevClaimed := GetClaimed(caller.String())
	claimedByAddr.Set(caller.String(), safeAddInt64(prevClaimed, amount))

	assertGlobalConservation()

	appendAudit(
		"CLAIM_WITHDRAWN",
		0,
		caller,
		amount,
		ufmt.Sprintf("cumulative_claimed=%d", safeAddInt64(prevClaimed, amount)),
	)

	realmAddr := cur.Address()
	banker_ := banker.NewBanker(banker.BankerTypeRealmSend, cur)
	require(banker_.GetCoin(realmAddr, DenomUgnot) >= amount, "realm arbitration vault coin deficit")
	banker_.SendCoins(realmAddr, caller, chain.NewCoins(chain.NewCoin(DenomUgnot, amount)))

	chain.Emit(
		"ClaimWithdrawn",
		"recipient", caller.String(),
		"amount_ugnot", strconv.FormatInt(amount, 10),
	)
	return amount
}

// --- Pure Read-Only Queries & Cryptographic Helpers ---

// ComputeVoteCommit returns the canonical 64-char lowercase hex SHA-256 commitment digest:
// sha256(caseId + ":" + jurorAddr + ":" + choice + ":" + salt).
func ComputeVoteCommit(caseID uint64, jurorAddr string, choice int, salt string) string {
	payload := ufmt.Sprintf("%d:%s:%d:%s", caseID, strings.TrimSpace(jurorAddr), choice, salt)
	sum := sha256.Sum256([]byte(payload))
	return hex.EncodeToString(sum[:])
}

// GetClaimable returns an address's current pull-claimable balance in ugnot.
func GetClaimable(addrStr string) int64 {
	addr := address(strings.TrimSpace(addrStr))
	if !addr.IsValid() {
		return 0
	}
	val := claimableByAddr.Get(addr.String())
	amt, ok := val.(int64)
	if !ok {
		return 0
	}
	return amt
}

// GetClaimed returns an address's cumulative withdrawn balance in ugnot.
func GetClaimed(addrStr string) int64 {
	addr := address(strings.TrimSpace(addrStr))
	if !addr.IsValid() {
		return 0
	}
	val := claimedByAddr.Get(addr.String())
	amt, ok := val.(int64)
	if !ok {
		return 0
	}
	return amt
}

// GetStats returns live DisputeJury telemetry and conservation invariants.
func GetStats() CourtStats {
	activeJurors := 0
	jurorsByAddr.Iterate("", "", func(_ string, val any) bool {
		j := val.(*Juror)
		if j.Active && j.AvailableStake >= SlashBondUgnot {
			activeJurors++
		}
		return false
	})

	openCases := 0
	finalizedCases := 0
	appealedCases := 0
	casesByID.Iterate("", "", func(_ string, val any) bool {
		c := val.(*DisputeCase)
		if c.Finalized {
			finalizedCases++
		} else {
			openCases++
		}
		if c.AppealedToCaseID > 0 {
			appealedCases++
		}
		return false
	})

	lhs := safeAddInt64(
		safeAddInt64(totalAvailableStakeUgnot, totalLockedStakeUgnot),
		safeAddInt64(totalEscrowedFeesUgnot, safeAddInt64(totalClaimableUgnot, totalClaimedUgnot)),
	)
	discrepancy := totalDepositedUgnot - lhs

	return CourtStats{
		ChainID:                  runtime.ChainID(),
		BlockHeight:              runtime.ChainHeight(),
		JurorCount:               jurorsByAddr.Size(),
		ActiveJurorCount:         activeJurors,
		CaseCount:                casesByID.Size(),
		OpenCaseCount:            openCases,
		FinalizedCaseCount:       finalizedCases,
		AppealedCaseCount:        appealedCases,
		AuditCount:               auditsBySeq.Size(),
		TotalDepositedUgnot:      totalDepositedUgnot,
		TotalAvailableStakeUgnot: totalAvailableStakeUgnot,
		TotalLockedStakeUgnot:    totalLockedStakeUgnot,
		TotalEscrowedFeesUgnot:   totalEscrowedFeesUgnot,
		TotalClaimableUgnot:      totalClaimableUgnot,
		TotalClaimedUgnot:        totalClaimedUgnot,
		TotalSlashedUgnot:        totalSlashedCumulative,
		ConservationDiscrepancy:  discrepancy,
		LatestAuditDigest:        latestAuditDigest,
	}
}

// GetStatsJSON returns structured JSON telemetry for wallets, indexers, and the DisputeJury workbench.
func GetStatsJSON() string {
	s := GetStats()
	return ufmt.Sprintf(
		`{"chainId":"%s","blockHeight":%d,"jurorCount":%d,"activeJurorCount":%d,"caseCount":%d,"openCaseCount":%d,"finalizedCaseCount":%d,"appealedCaseCount":%d,"auditCount":%d,"totalDepositedUgnot":%d,"totalAvailableStakeUgnot":%d,"totalLockedStakeUgnot":%d,"totalEscrowedFeesUgnot":%d,"totalClaimableUgnot":%d,"totalClaimedUgnot":%d,"totalSlashedUgnot":%d,"conservationDiscrepancy":%d,"latestAuditDigest":"%s"}`,
		jsonEscape(s.ChainID),
		s.BlockHeight,
		s.JurorCount,
		s.ActiveJurorCount,
		s.CaseCount,
		s.OpenCaseCount,
		s.FinalizedCaseCount,
		s.AppealedCaseCount,
		s.AuditCount,
		s.TotalDepositedUgnot,
		s.TotalAvailableStakeUgnot,
		s.TotalLockedStakeUgnot,
		s.TotalEscrowedFeesUgnot,
		s.TotalClaimableUgnot,
		s.TotalClaimedUgnot,
		s.TotalSlashedUgnot,
		s.ConservationDiscrepancy,
		s.LatestAuditDigest,
	)
}

// GetCaseJSON returns full case docket JSON including panel seats, commits, reveals, and payouts.
func GetCaseJSON(caseID uint64) string {
	c := mustGetCase(caseID)
	curHeight := runtime.ChainHeight()
	var sb strings.Builder
	sb.WriteString(ufmt.Sprintf(
		`{"id":%d,"parentCaseId":%d,"appealedToCaseId":%d,"round":%d,"phase":"%s","verdict":"%s","opener":"%s","claimant":"%s","respondent":"%s","evidenceHash":"%s","summary":"%s","panelSize":%d,"arbitrationFee":%d,"totalLockedBonds":%d,"openedHeight":%d,"commitDeadline":%d,"revealDeadline":%d,"finalizedHeight":%d,"appealDeadline":%d,"drawSeed":"%s","claimantVotes":%d,"respondentVotes":%d,"noShowCount":%d,"totalSlashedUgnot":%d,"totalDistributedUgnot":%d,"seats":[`,
		c.ID,
		c.ParentCaseID,
		c.AppealedToCaseID,
		c.Round,
		casePhase(c, curHeight),
		c.Verdict,
		c.Opener.String(),
		c.Claimant.String(),
		c.Respondent.String(),
		jsonEscape(c.EvidenceHash),
		jsonEscape(c.Summary),
		c.PanelSize,
		c.ArbitrationFee,
		c.TotalLockedBonds,
		c.OpenedHeight,
		c.CommitDeadline,
		c.RevealDeadline,
		c.FinalizedHeight,
		c.AppealDeadline,
		c.DrawSeed,
		c.ClaimantVotes,
		c.RespondentVotes,
		c.NoShowCount,
		c.TotalSlashedUgnot,
		c.TotalDistributedUgnot,
	))
	for i, seat := range c.Seats {
		if i > 0 {
			sb.WriteString(",")
		}
		sb.WriteString(ufmt.Sprintf(
			`{"juror":"%s","lockedBond":%d,"commitHex":"%s","commitHeight":%d,"revealed":%s,"choice":%d,"revealHeight":%d,"revealOrder":%d,"outcome":"%s","bondReturnedUgnot":%d,"rewardUgnot":%d,"slashedUgnot":%d}`,
			seat.Juror.String(),
			seat.LockedBond,
			seat.CommitHex,
			seat.CommitHeight,
			strconv.FormatBool(seat.Revealed),
			seat.Choice,
			seat.RevealHeight,
			seat.RevealOrder,
			seat.Outcome,
			seat.BondReturnedUgnot,
			seat.RewardUgnot,
			seat.SlashedUgnot,
		))
	}
	sb.WriteString("]}")
	return sb.String()
}

// GetJurorJSON returns a single juror's staking and coherence record as JSON.
func GetJurorJSON(addrStr string) string {
	addr := address(strings.TrimSpace(addrStr))
	j := mustGetJuror(addr)
	return ufmt.Sprintf(
		`{"addr":"%s","label":"%s","active":%s,"availableStake":%d,"lockedStake":%d,"casesDrawn":%d,"coherentVotes":%d,"slashedCount":%d,"totalEarnedUgnot":%d,"totalSlashedUgnot":%d,"claimableUgnot":%d,"claimedUgnot":%d,"registeredHeight":%d}`,
		j.Addr.String(),
		jsonEscape(j.Label),
		strconv.FormatBool(j.Active),
		j.AvailableStake,
		j.LockedStake,
		j.CasesDrawn,
		j.CoherentVotes,
		j.SlashedCount,
		j.TotalEarnedUgnot,
		j.TotalSlashedUgnot,
		GetClaimable(j.Addr.String()),
		GetClaimed(j.Addr.String()),
		j.RegisteredHeight,
	)
}

// --- Gnoweb Markdown Renderer ---

// Render serves Gnoweb pages for `/`, `case/<id>`, `jurors`, `audit`, and `safety`.
func Render(path string) string {
	clean := strings.Trim(strings.TrimSpace(path), "/")
	if clean == "" {
		return renderHome()
	}

	parts := strings.Split(clean, "/")
	switch {
	case len(parts) == 2 && parts[0] == "case":
		id, err := strconv.ParseUint(parts[1], 10, 64)
		if err != nil || id == 0 {
			return "# 404 — Invalid Case ID\n\nExpected `/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury:case/<id>`."
		}
		return renderCase(id)
	case len(parts) == 1 && parts[0] == "jurors":
		return renderJurors()
	case len(parts) == 1 && parts[0] == "audit":
		return renderAudit()
	case len(parts) == 1 && parts[0] == "safety":
		return renderSafety()
	default:
		return "# 404 — Route Not Found\n\nAvailable routes: `/`, `case/<id>`, `jurors`, `audit`, `safety`."
	}
}

func renderHome() string {
	stats := GetStats()
	var sb strings.Builder
	sb.WriteString("# DisputeJury — Schelling-Point Commit-Reveal Arbitration Court\n\n")
	sb.WriteString("Deterministic commit-reveal arbitration court and juror stake/slash vault on Gno.land with SHA-256 hash-drawn odd panels (3 or 5 jurors), secret ballot reveal verification, zero-dust coherent-majority fee and slash redistribution, 3-to-5 appeal escalation, and CEI pull-claim settlement.\n\n")

	sb.WriteString("| Court Metric | Value |\n")
	sb.WriteString("|---|---|\n")
	sb.WriteString(ufmt.Sprintf("| Chain / Block Height | `%s` @ `#%d` |\n", stats.ChainID, stats.BlockHeight))
	sb.WriteString(ufmt.Sprintf("| Juror Pool | `%d` registered · `%d` eligible (`>= %d ugnot` unlocked) |\n", stats.JurorCount, stats.ActiveJurorCount, SlashBondUgnot))
	sb.WriteString(ufmt.Sprintf("| Arbitration Dockets | `%d` total · `%d` open · `%d` finalized · `%d` appealed |\n", stats.CaseCount, stats.OpenCaseCount, stats.FinalizedCaseCount, stats.AppealedCaseCount))
	sb.WriteString(ufmt.Sprintf("| Total Deposited (Stakes + Fees) | `%d ugnot` |\n", stats.TotalDepositedUgnot))
	sb.WriteString(ufmt.Sprintf("| Available Juror Stake | `%d ugnot` |\n", stats.TotalAvailableStakeUgnot))
	sb.WriteString(ufmt.Sprintf("| Locked Juror Slash Bonds | `%d ugnot` |\n", stats.TotalLockedStakeUgnot))
	sb.WriteString(ufmt.Sprintf("| Escrowed Arbitration Fees | `%d ugnot` |\n", stats.TotalEscrowedFeesUgnot))
	sb.WriteString(ufmt.Sprintf("| Pull-Claimable Ledger | `%d ugnot` |\n", stats.TotalClaimableUgnot))
	sb.WriteString(ufmt.Sprintf("| Cumulative Claimed | `%d ugnot` |\n", stats.TotalClaimedUgnot))
	sb.WriteString(ufmt.Sprintf("| Cumulative Slashed Bonds | `%d ugnot` |\n", stats.TotalSlashedUgnot))
	sb.WriteString(ufmt.Sprintf("| Conservation (`Avail + Locked + Fees + Claimable + Claimed == Deposited`) | `%d ugnot` (`%d discrepancy`) |\n", stats.TotalDepositedUgnot, stats.ConservationDiscrepancy))
	sb.WriteString(ufmt.Sprintf("| Audit Chain Head | `%s` |\n\n", shortDigest(stats.LatestAuditDigest)))

	sb.WriteString("## Navigation\n\n")
	sb.WriteString("- [Staked Juror Registry (:jurors)](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury:jurors)\n")
	sb.WriteString("- [Hash-Chained Court Audit Ledger (:audit)](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury:audit)\n")
	sb.WriteString("- [Economic & Safety Invariants (:safety)](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury:safety)\n\n")

	sb.WriteString("## Arbitration Dockets\n\n")
	if casesByID.Size() == 0 {
		sb.WriteString("_No dispute cases opened yet. Register at least 3 jurors and call `OpenCase` with arbitration fee._\n")
		return sb.String()
	}

	sb.WriteString("| Case | Round | Panel | Phase | Verdict | Votes (C-R-NS) | Fee | Slashed | Detail |\n")
	sb.WriteString("|---|---|---|---|---|---|---|---|---|\n")
	casesByID.ReverseIterate("", "", func(_ string, val any) bool {
		c := val.(*DisputeCase)
		sb.WriteString(ufmt.Sprintf(
			"| #%d | R%d | %d | `%s` | `%s` | %d-%d-%d | %d ugnot | %d ugnot | [Inspect](:case/%d) |\n",
			c.ID,
			c.Round,
			c.PanelSize,
			casePhase(c, stats.BlockHeight),
			c.Verdict,
			c.ClaimantVotes,
			c.RespondentVotes,
			c.NoShowCount,
			c.ArbitrationFee,
			c.TotalSlashedUgnot,
			c.ID,
		))
		return false
	})
	return sb.String()
}

func renderCase(id uint64) string {
	val := casesByID.Get(padUint64Key(id))
	if val == nil {
		return ufmt.Sprintf("# 404 — Case #%d Not Found\n\nReturn to [DisputeJury Overview](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury).", id)
	}
	c := val.(*DisputeCase)
	curHeight := runtime.ChainHeight()

	var sb strings.Builder
	sb.WriteString(ufmt.Sprintf("# Case Docket #%d — %s\n\n", c.ID, c.Summary))
	sb.WriteString("[Back to DisputeJury Overview](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury)\n\n")

	sb.WriteString("| Field | Value |\n")
	sb.WriteString("|---|---|\n")
	sb.WriteString(ufmt.Sprintf("| Phase / Verdict | `%s` / `%s` |\n", casePhase(c, curHeight), c.Verdict))
	sb.WriteString(ufmt.Sprintf("| Round / Panel Size | Round `%d` · `%d` drawn jurors |\n", c.Round, c.PanelSize))
	if c.ParentCaseID > 0 {
		sb.WriteString(ufmt.Sprintf("| Escalated From | [Case #%d](:case/%d) |\n", c.ParentCaseID, c.ParentCaseID))
	}
	if c.AppealedToCaseID > 0 {
		sb.WriteString(ufmt.Sprintf("| Appealed To | [Case #%d](:case/%d) (5-juror appeal panel) |\n", c.AppealedToCaseID, c.AppealedToCaseID))
	}
	sb.WriteString(ufmt.Sprintf("| Opener | `%s` |\n", c.Opener.String()))
	sb.WriteString(ufmt.Sprintf("| Claimant | `%s` |\n", c.Claimant.String()))
	sb.WriteString(ufmt.Sprintf("| Respondent | `%s` |\n", c.Respondent.String()))
	sb.WriteString(ufmt.Sprintf("| Evidence Hash | `%s` |\n", c.EvidenceHash))
	sb.WriteString(ufmt.Sprintf("| Deterministic Draw Seed | `%s` |\n", shortDigest(c.DrawSeed)))
	sb.WriteString(ufmt.Sprintf("| Block Schedule | Opened `#%d` · Commit Ends `#%d` · Reveal Ends `#%d` |\n", c.OpenedHeight, c.CommitDeadline, c.RevealDeadline))
	if c.Finalized {
		sb.WriteString(ufmt.Sprintf("| Finalized / Appeal Window | Finalized `#%d` · Appeal Deadline `#%d` |\n", c.FinalizedHeight, c.AppealDeadline))
	}
	sb.WriteString(ufmt.Sprintf("| Arbitration Fee / Slashed Pool | `%d ugnot` / `%d ugnot` |\n", c.ArbitrationFee, c.TotalSlashedUgnot))
	sb.WriteString(ufmt.Sprintf("| Receipt Chain Head | `%s` |\n\n", shortDigest(c.LatestReceiptDigest)))

	sb.WriteString("## Drawn Panel & Schelling-Point Settlement\n\n")
	sb.WriteString("| Seat | Juror | Commit Digest | Revealed Choice | Order | Outcome | Bond Returned | Reward Credited | Slashed |\n")
	sb.WriteString("|---|---|---|---|---|---|---|---|---|\n")
	for idx, seat := range c.Seats {
		commitDisplay := "—"
		if seat.CommitHex != "" {
			commitDisplay = shortDigest(seat.CommitHex)
		}
		choiceDisplay := "SEALED"
		if seat.Revealed {
			choiceDisplay = choiceLabel(seat.Choice)
		} else if c.Finalized {
			choiceDisplay = "NO_REVEAL"
		}
		sb.WriteString(ufmt.Sprintf(
			"| #%d | `%s` | `%s` | `%s` | #%d | `%s` | %d | %d | %d |\n",
			idx+1,
			shortAddr(seat.Juror),
			commitDisplay,
			choiceDisplay,
			seat.RevealOrder,
			seat.Outcome,
			seat.BondReturnedUgnot,
			seat.RewardUgnot,
			seat.SlashedUgnot,
		))
	}
	return sb.String()
}

func renderJurors() string {
	var sb strings.Builder
	sb.WriteString("# DisputeJury — Staked Juror Registry\n\n")
	sb.WriteString("[Back to Overview](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury)\n\n")

	if jurorsByAddr.Size() == 0 {
		sb.WriteString("_No jurors registered yet._\n")
		return sb.String()
	}

	sb.WriteString("| Juror | Label | Active | Available Stake | Locked Bond | Drawn | Coherent | Slashed | Earned | Claimable |\n")
	sb.WriteString("|---|---|---|---|---|---|---|---|---|---|\n")
	jurorsByAddr.Iterate("", "", func(_ string, val any) bool {
		j := val.(*Juror)
		sb.WriteString(ufmt.Sprintf(
			"| `%s` | %s | `%s` | %d | %d | %d | %d | %d | %d | %d |\n",
			shortAddr(j.Addr),
			j.Label,
			strconv.FormatBool(j.Active),
			j.AvailableStake,
			j.LockedStake,
			j.CasesDrawn,
			j.CoherentVotes,
			j.SlashedCount,
			j.TotalEarnedUgnot,
			GetClaimable(j.Addr.String()),
		))
		return false
	})
	return sb.String()
}

func renderAudit() string {
	var sb strings.Builder
	sb.WriteString("# DisputeJury — Hash-Chained Court Audit Ledger\n\n")
	sb.WriteString("[Back to Overview](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury)\n\n")
	sb.WriteString(ufmt.Sprintf("Chain Head Digest: `%s` · Total Entries: `%d`\n\n", latestAuditDigest, auditsBySeq.Size()))

	if auditsBySeq.Size() == 0 {
		sb.WriteString("_No audit entries recorded yet._\n")
		return sb.String()
	}

	sb.WriteString("| Seq | Block | Action | Case | Actor | Amount | Note | Digest |\n")
	sb.WriteString("|---|---|---|---|---|---|---|---|\n")
	auditsBySeq.ReverseIterate("", "", func(_ string, val any) bool {
		e := val.(*AuditEntry)
		sb.WriteString(ufmt.Sprintf(
			"| #%d | `#%d` | `%s` | #%d | `%s` | %d ugnot | %s | `%s` |\n",
			e.Seq,
			e.Height,
			e.Action,
			e.CaseID,
			shortAddr(e.Actor),
			e.AmountUgnot,
			e.Note,
			shortDigest(e.Digest),
		))
		return false
	})
	return sb.String()
}

func renderSafety() string {
	var sb strings.Builder
	sb.WriteString("# DisputeJury — Formal Safety & Schelling-Point Invariants\n\n")
	sb.WriteString("[Back to Overview](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/disputejury)\n\n")
	sb.WriteString("1. **Strict 5-Bucket Conservation (`assertGlobalConservation`)**: Every mutation verifies `AvailableStake + LockedStake + EscrowedFees + Claimable + Claimed == TotalDeposited` down to `0 ugnot discrepancy`, cross-checked against live AVL tree sums.\n")
	sb.WriteString("2. **SHA-256 Commit-Reveal Anti-Herding**: Votes are sealed as `sha256(caseId:jurorAddr:choice:salt)` during `COMMIT` and verified strictly during `REVEAL`, preventing late jurors from copying early tallies or proving vote sales before reveal.\n")
	sb.WriteString("3. **Deterministic Conflict-Free Hash Draw**: Panel seats (`3` or `5`) are sampled without replacement from sorted eligible jurors using `sha256(drawSeed|seat|i)`, strictly excluding claimant, respondent, and case opener.\n")
	sb.WriteString("4. **Zero-Dust Coherent Reward & Incoherent/No-Show Slashing**: Dissenters and non-revealers forfeit `SlashBondUgnot` (`200,000 ugnot`); coherent jurors unlock their bond and split `ArbitrationFee + SlashedPool` with deterministic remainder routed to the earliest coherent revealer.\n")
	sb.WriteString("5. **3-to-5 Appeal Escalation**: Round-1 3-juror verdicts can be escalated within `40` blocks to a 5-juror appeal panel prioritizing fresh jurors excluded from Round 1.\n")
	sb.WriteString("6. **Checks-Effects-Interactions Pull-Claims & Stake Lock**: `UnstakeJuror` reverts while any bond is locked (`LockedStake > 0`), and `Claim()` zeroes the caller's claimable ledger entry strictly before `banker.SendCoins`.\n")
	return sb.String()
}

// --- Internal Case Creation, Deterministic Sampling & Accounting Helpers ---

func createCaseInternal(
	parentCaseID uint64,
	round int,
	opener address,
	claimant address,
	respondent address,
	evidenceHash string,
	panelSize int,
	commitBlocks int64,
	revealBlocks int64,
	summary string,
	fee int64,
	priorPanel []address,
) uint64 {
	curHeight := runtime.ChainHeight()
	id := uint64(nextCaseSeq.Next())
	drawSeed := computeDrawSeed(id, curHeight, evidenceHash, parentCaseID)

	freshEligible := make([]*Juror, 0)
	priorEligible := make([]*Juror, 0)
	jurorsByAddr.Iterate("", "", func(_ string, val any) bool {
		j := val.(*Juror)
		if !j.Active || j.AvailableStake < SlashBondUgnot {
			return false
		}
		if j.Addr == claimant || j.Addr == respondent || j.Addr == opener {
			return false
		}
		if containsAddr(priorPanel, j.Addr) {
			priorEligible = append(priorEligible, j)
		} else {
			freshEligible = append(freshEligible, j)
		}
		return false
	})

	var drawn []*Juror
	if len(freshEligible) >= panelSize {
		drawn = sampleJurorsDeterministic(freshEligible, panelSize, drawSeed, 0)
	} else {
		require(len(freshEligible)+len(priorEligible) >= panelSize, "insufficient eligible staked jurors in pool")
		drawn = make([]*Juror, 0, panelSize)
		if len(freshEligible) > 0 {
			drawn = append(drawn, sampleJurorsDeterministic(freshEligible, len(freshEligible), drawSeed, 0)...)
		}
		needed := panelSize - len(drawn)
		if needed > 0 {
			drawn = append(drawn, sampleJurorsDeterministic(priorEligible, needed, drawSeed, len(drawn))...)
		}
	}

	seats := make([]*PanelSeat, 0, panelSize)
	for _, j := range drawn {
		j.AvailableStake = safeSubInt64(j.AvailableStake, SlashBondUgnot)
		j.LockedStake = safeAddInt64(j.LockedStake, SlashBondUgnot)
		j.CasesDrawn++
		totalAvailableStakeUgnot = safeSubInt64(totalAvailableStakeUgnot, SlashBondUgnot)
		totalLockedStakeUgnot = safeAddInt64(totalLockedStakeUgnot, SlashBondUgnot)

		seats = append(seats, &PanelSeat{
			Juror:      j.Addr,
			LockedBond: SlashBondUgnot,
			Outcome:    OutcomePending,
		})
	}

	totalDepositedUgnot = safeAddInt64(totalDepositedUgnot, fee)
	totalEscrowedFeesUgnot = safeAddInt64(totalEscrowedFeesUgnot, fee)

	commitDeadline := safeAddInt64(curHeight, commitBlocks)
	revealDeadline := safeAddInt64(commitDeadline, revealBlocks)
	digest := computeReceiptDigest(
		genesisDigest,
		"CASE_OPENED",
		id,
		curHeight,
		opener,
		fee,
		ufmt.Sprintf("panel=%d round=%d seed=%s", panelSize, round, shortDigest(drawSeed)),
	)

	c := &DisputeCase{
		ID:                  id,
		ParentCaseID:        parentCaseID,
		Round:               round,
		Opener:              opener,
		Claimant:            claimant,
		Respondent:          respondent,
		EvidenceHash:        evidenceHash,
		Summary:             summary,
		PanelSize:           panelSize,
		ArbitrationFee:      fee,
		TotalLockedBonds:    int64(panelSize) * SlashBondUgnot,
		OpenedHeight:        curHeight,
		CommitDeadline:      commitDeadline,
		RevealDeadline:      revealDeadline,
		DrawSeed:            drawSeed,
		Seats:               seats,
		Verdict:             VerdictPending,
		LatestReceiptDigest: digest,
	}

	casesByID.Set(padUint64Key(id), c)
	assertGlobalConservation()

	appendAudit(
		"CASE_OPENED",
		id,
		opener,
		fee,
		ufmt.Sprintf("round=%d panel=%d commit=#%d reveal=#%d", round, panelSize, commitDeadline, revealDeadline),
	)

	chain.Emit(
		"CaseOpened",
		"case_id", strconv.FormatUint(id, 10),
		"parent_case_id", strconv.FormatUint(parentCaseID, 10),
		"round", strconv.Itoa(round),
		"panel_size", strconv.Itoa(panelSize),
		"arbitration_fee_ugnot", strconv.FormatInt(fee, 10),
		"draw_seed", drawSeed,
	)
	return id
}

func sampleJurorsDeterministic(pool []*Juror, count int, drawSeed string, seatOffset int) []*Juror {
	remaining := make([]*Juror, len(pool))
	copy(remaining, pool)
	picked := make([]*Juror, 0, count)

	for i := 0; i < count; i++ {
		payload := ufmt.Sprintf("%s|seat|%d", drawSeed, seatOffset+i)
		sum := sha256.Sum256([]byte(payload))
		n := bytesToUint64BE(sum[:8])
		idx := int(n % uint64(len(remaining)))
		picked = append(picked, remaining[idx])
		remaining = append(remaining[:idx], remaining[idx+1:]...)
	}
	return picked
}

func computeDrawSeed(caseID uint64, height int64, evidenceHash string, parentCaseID uint64) string {
	payload := ufmt.Sprintf("disputejury:draw:v1|%d|%d|%s|%d", caseID, height, evidenceHash, parentCaseID)
	sum := sha256.Sum256([]byte(payload))
	return hex.EncodeToString(sum[:])
}

func bytesToUint64BE(b []byte) uint64 {
	return (uint64(b[0]) << 56) |
		(uint64(b[1]) << 48) |
		(uint64(b[2]) << 40) |
		(uint64(b[3]) << 32) |
		(uint64(b[4]) << 24) |
		(uint64(b[5]) << 16) |
		(uint64(b[6]) << 8) |
		uint64(b[7])
}

func creditClaimable(addr address, amount int64) {
	if amount == 0 {
		return
	}
	prev := GetClaimable(addr.String())
	claimableByAddr.Set(addr.String(), safeAddInt64(prev, amount))
	totalClaimableUgnot = safeAddInt64(totalClaimableUgnot, amount)
}

func assertGlobalConservation() {
	var liveAvail int64
	var liveLocked int64
	jurorsByAddr.Iterate("", "", func(_ string, val any) bool {
		j := val.(*Juror)
		liveAvail = safeAddInt64(liveAvail, j.AvailableStake)
		liveLocked = safeAddInt64(liveLocked, j.LockedStake)
		return false
	})
	require(liveAvail == totalAvailableStakeUgnot, "available stake ledger mismatch")
	require(liveLocked == totalLockedStakeUgnot, "locked stake ledger mismatch")

	var liveEscrowedFees int64
	var liveCaseBonds int64
	casesByID.Iterate("", "", func(_ string, val any) bool {
		c := val.(*DisputeCase)
		if !c.Finalized {
			liveEscrowedFees = safeAddInt64(liveEscrowedFees, c.ArbitrationFee)
			liveCaseBonds = safeAddInt64(liveCaseBonds, c.TotalLockedBonds)
		}
		return false
	})
	require(liveEscrowedFees == totalEscrowedFeesUgnot, "escrowed arbitration fee mismatch")
	require(liveCaseBonds == totalLockedStakeUgnot, "case locked bond ledger mismatch")

	var liveClaimable int64
	claimableByAddr.Iterate("", "", func(_ string, val any) bool {
		amt, ok := val.(int64)
		if ok && amt > 0 {
			liveClaimable = safeAddInt64(liveClaimable, amt)
		}
		return false
	})
	require(liveClaimable == totalClaimableUgnot, "claimable ledger sum mismatch")

	lhs := safeAddInt64(
		safeAddInt64(totalAvailableStakeUgnot, totalLockedStakeUgnot),
		safeAddInt64(totalEscrowedFeesUgnot, safeAddInt64(totalClaimableUgnot, totalClaimedUgnot)),
	)
	require(lhs == totalDepositedUgnot, "global arbitration conservation invariant violated")
}

func mustGetJuror(addr address) *Juror {
	val := jurorsByAddr.Get(addr.String())
	j, ok := val.(*Juror)
	require(ok && j != nil, "juror not registered")
	return j
}

func mustGetCase(id uint64) *DisputeCase {
	val := casesByID.Get(padUint64Key(id))
	c, ok := val.(*DisputeCase)
	require(ok && c != nil, "dispute case not found")
	return c
}

func mustFindSeat(c *DisputeCase, juror address) *PanelSeat {
	for _, seat := range c.Seats {
		if seat.Juror == juror {
			return seat
		}
	}
	panic("caller is not a drawn juror for this case")
}

func allSeatsRevealed(c *DisputeCase) bool {
	for _, seat := range c.Seats {
		if !seat.Revealed {
			return false
		}
	}
	return true
}

func casePhase(c *DisputeCase, curHeight int64) string {
	if c.Finalized {
		if c.AppealedToCaseID > 0 {
			return "APPEALED"
		}
		return "FINALIZED"
	}
	if curHeight < c.CommitDeadline {
		return "COMMIT"
	}
	if curHeight < c.RevealDeadline {
		if allSeatsRevealed(c) {
			return "READY_FINALIZE"
		}
		return "REVEAL"
	}
	return "READY_FINALIZE"
}

func choiceLabel(choice int) string {
	switch choice {
	case ChoiceClaimant:
		return "CLAIMANT"
	case ChoiceRespondent:
		return "RESPONDENT"
	default:
		return "NONE"
	}
}

func containsAddr(list []address, target address) bool {
	for _, a := range list {
		if a == target {
			return true
		}
	}
	return false
}

func isValidHex64(s string) bool {
	if len(s) != 64 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		isDigit := c >= '0' && c <= '9'
		isHexLower := c >= 'a' && c <= 'f'
		if !isDigit && !isHexLower {
			return false
		}
	}
	return true
}

func computeReceiptDigest(prev string, action string, caseID uint64, height int64, actor address, amount int64, note string) string {
	payload := ufmt.Sprintf(
		"disputejury:receipt:v1|%s|%s|%d|%d|%s|%d|%s",
		prev,
		action,
		caseID,
		height,
		actor.String(),
		amount,
		note,
	)
	sum := sha256.Sum256([]byte(payload))
	return hex.EncodeToString(sum[:])
}

func appendAudit(action string, caseID uint64, actor address, amount int64, note string) {
	seq := uint64(nextAuditSeq.Next())
	height := runtime.ChainHeight()
	prev := latestAuditDigest

	payload := ufmt.Sprintf(
		"disputejury:audit:v1|%s|%d|%d|%s|%d|%s|%d|%s",
		prev,
		seq,
		height,
		action,
		caseID,
		actor.String(),
		amount,
		note,
	)
	sum := sha256.Sum256([]byte(payload))
	digest := hex.EncodeToString(sum[:])

	entry := &AuditEntry{
		Seq:         seq,
		Height:      height,
		Action:      action,
		CaseID:      caseID,
		Actor:       actor,
		AmountUgnot: amount,
		Note:        note,
		PrevDigest:  prev,
		Digest:      digest,
	}
	auditsBySeq.Set(padUint64Key(seq), entry)
	latestAuditDigest = digest
}

func padUint64Key(id uint64) string {
	raw := strconv.FormatUint(id, 10)
	if len(raw) >= 20 {
		return raw
	}
	zeros := "00000000000000000000"
	return zeros[:20-len(raw)] + raw
}

func shortAddr(addr address) string {
	s := addr.String()
	if len(s) <= 14 {
		return s
	}
	return s[:8] + "..." + s[len(s)-4:]
}

func shortDigest(d string) string {
	if len(d) <= 12 {
		return d
	}
	return d[:12]
}

func safeAddInt64(a, b int64) int64 {
	if a < 0 || b < 0 {
		panic("negative ugnot amount not permitted")
	}
	if a > MaxInt64-b {
		panic("int64 overflow in court accounting")
	}
	return a + b
}

func safeSubInt64(a, b int64) int64 {
	if b < 0 || a < b {
		panic("int64 underflow in court accounting")
	}
	return a - b
}

func jsonEscape(s string) string {
	var sb strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch c {
		case '"':
			sb.WriteString(`\"`)
		case '\\':
			sb.WriteString(`\\`)
		case '\n':
			sb.WriteString(`\n`)
		case '\r':
			sb.WriteString(`\r`)
		case '\t':
			sb.WriteString(`\t`)
		default:
			if c < 0x20 {
				sb.WriteString(" ")
			} else {
				sb.WriteByte(c)
			}
		}
	}
	return sb.String()
}

func require(cond bool, msg string) {
	if !cond {
		panic(msg)
	}
}
