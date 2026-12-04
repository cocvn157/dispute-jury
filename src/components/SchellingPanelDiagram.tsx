import React from 'react';
import {
  CHOICE_CLAIMANT,
  CHOICE_RESPONDENT,
  CourtStats,
  DisputeCase,
  Juror,
  choiceLabel,
  formatNum,
  formatUgnot,
  getCasePhase,
  shortAddr,
  shortDigest,
} from '../engine/disputeJuryEngine';

interface SchellingPanelDiagramProps {
  dispute: DisputeCase;
  jurors: Record<string, Juror>;
  blockHeight: bigint;
  stats: CourtStats;
  selectedSeatIndex: number;
  onSelectSeat: (index: number) => void;
}

interface SeatGeometry {
  cx: number;
  cy: number;
  edgeFromX: number;
  edgeFromY: number;
  edgeToX: number;
  edgeToY: number;
  labelX: number;
  labelY: number;
}

function getPanelGeometry(panelSize: 3 | 5): {
  centerX: number;
  centerY: number;
  seats: SeatGeometry[];
} {
  if (panelSize === 3) {
    // Center box: 400, 152 (w=172 -> x:314..486, h=96 -> y:104..200)
    // Seat boxes: w=178, h=76
    return {
      centerX: 400,
      centerY: 152,
      seats: [
        {
          cx: 112,
          cy: 76,
          edgeFromX: 314,
          edgeFromY: 132,
          edgeToX: 201,
          edgeToY: 88,
          labelX: 257,
          labelY: 108,
        },
        {
          cx: 688,
          cy: 76,
          edgeFromX: 486,
          edgeFromY: 132,
          edgeToX: 599,
          edgeToY: 88,
          labelX: 543,
          labelY: 108,
        },
        {
          cx: 400,
          cy: 298,
          edgeFromX: 400,
          edgeFromY: 200,
          edgeToX: 400,
          edgeToY: 260,
          labelX: 400,
          labelY: 230,
        },
      ],
    };
  }

  // 5-juror panel: center box 400, 184 (x:314..486, y:136..232)
  return {
    centerX: 400,
    centerY: 184,
    seats: [
      {
        cx: 400,
        cy: 52,
        edgeFromX: 400,
        edgeFromY: 136,
        edgeToX: 400,
        edgeToY: 90,
        labelX: 400,
        labelY: 113,
      },
      {
        cx: 690,
        cy: 112,
        edgeFromX: 486,
        edgeFromY: 162,
        edgeToX: 601,
        edgeToY: 122,
        labelX: 544,
        labelY: 141,
      },
      {
        cx: 672,
        cy: 294,
        edgeFromX: 486,
        edgeFromY: 214,
        edgeToX: 583,
        edgeToY: 274,
        labelX: 536,
        labelY: 246,
      },
      {
        cx: 128,
        cy: 294,
        edgeFromX: 314,
        edgeFromY: 214,
        edgeToX: 217,
        edgeToY: 274,
        labelX: 264,
        labelY: 246,
      },
      {
        cx: 110,
        cy: 112,
        edgeFromX: 314,
        edgeFromY: 162,
        edgeToX: 199,
        edgeToY: 122,
        labelX: 256,
        labelY: 141,
      },
    ],
  };
}

export const SchellingPanelDiagram: React.FC<SchellingPanelDiagramProps> = ({
  dispute,
  jurors,
  blockHeight,
  stats,
  selectedSeatIndex,
  onSelectSeat,
}) => {
  const phase = getCasePhase(dispute, blockHeight);
  const geom = getPanelGeometry(dispute.panelSize);
  const cx = geom.centerX;
  const cy = geom.centerY;

  const totalDeposited = stats.totalDepositedUgnot > 0n ? stats.totalDepositedUgnot : 1n;
  const pctAvail = Number((stats.totalAvailableStakeUgnot * 1000n) / totalDeposited) / 10;
  const pctLocked = Number((stats.totalLockedStakeUgnot * 1000n) / totalDeposited) / 10;
  const pctFees = Number((stats.totalEscrowedFeesUgnot * 1000n) / totalDeposited) / 10;
  const pctClaimable = Number((stats.totalClaimableUgnot * 1000n) / totalDeposited) / 10;
  const pctClaimed = Number((stats.totalClaimedUgnot * 1000n) / totalDeposited) / 10;

  const centerSubtitle = dispute.finalized
    ? `Verdict: ${dispute.verdict}`
    : phase === 'COMMIT'
      ? `Commit closes #${dispute.commitDeadline.toString()}`
      : phase === 'REVEAL'
        ? `Reveal closes #${dispute.revealDeadline.toString()}`
        : 'Ready for finalization';

  const centerRingColor =
    dispute.verdict === 'CLAIMANT' || dispute.verdict === 'RESPONDENT'
      ? '#047857'
      : dispute.verdict === 'HUNG_NO_QUORUM'
        ? '#B45309'
        : '#1E3A5F';

  return (
    <div className="diagram-card" data-testid="schelling-diagram">
      <div className="diagram-header">
        <div>
          <h2 className="section-title">Schelling-point panel &amp; stake-redistribution map</h2>
          <p className="section-subtitle">
            Deterministic SHA-256 draw seed{' '}
            <code className="mono-inline">{shortDigest(dispute.drawSeed)}</code> · Round{' '}
            {dispute.round} · {dispute.panelSize} seated jurors
          </p>
        </div>
        <div className="diagram-legend" aria-label="Diagram state legend">
          <span className="legend-item">
            <span className="legend-dot dot-navy" />
            Drawn / locked
          </span>
          <span className="legend-item">
            <span className="legend-dot dot-amber" />
            Sealed commit
          </span>
          <span className="legend-item">
            <span className="legend-dot dot-emerald" />
            Coherent payout
          </span>
          <span className="legend-item">
            <span className="legend-dot dot-crimson" />
            Slashed bond
          </span>
        </div>
      </div>

      <div className="svg-stage">
        <svg
          viewBox="0 0 800 352"
          className="schelling-svg"
          role="img"
          aria-label={`Schelling-point arbitration panel diagram for Case #${dispute.id}`}
        >
          <defs>
            <marker
              id="arrow-emerald"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#047857" />
            </marker>
            <marker
              id="arrow-crimson"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#B91C1C" />
            </marker>
            <marker
              id="arrow-amber"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#B45309" />
            </marker>
          </defs>

          {/* Archival court parchment frame */}
          <rect
            x="6"
            y="6"
            width="788"
            height="340"
            rx="12"
            fill="#FAF8F4"
            stroke="#E5E1D8"
            strokeWidth="1"
          />
          <circle
            cx={cx}
            cy={cy}
            r={dispute.panelSize === 3 ? 124 : 138}
            fill="none"
            stroke="#DDD8CC"
            strokeWidth="1"
            strokeDasharray="4 4"
          />

          {/* Connector channels between central docket vault and each juror seat */}
          {dispute.seats.map((seat, idx) => {
            const g = geom.seats[idx];
            const isCoherent = seat.outcome === 'COHERENT' || seat.outcome === 'REFUNDED_HUNG';
            const isSlashed =
              seat.outcome === 'SLASHED_DISSENT' || seat.outcome === 'SLASHED_NO_REVEAL';
            const hasCommit = seat.commitHex !== '';

            let stroke = '#C8C3B8';
            let dash = '3 3';
            let x1 = g.edgeFromX;
            let y1 = g.edgeFromY;
            let x2 = g.edgeToX;
            let y2 = g.edgeToY;
            let markerEnd: string | undefined;

            if (isCoherent) {
              stroke = '#047857';
              dash = '';
              markerEnd = 'url(#arrow-emerald)';
            } else if (isSlashed) {
              stroke = '#B91C1C';
              dash = '';
              x1 = g.edgeToX;
              y1 = g.edgeToY;
              x2 = g.edgeFromX;
              y2 = g.edgeFromY;
              markerEnd = 'url(#arrow-crimson)';
            } else if (seat.revealed) {
              stroke = '#1E3A5F';
              dash = '';
            } else if (hasCommit) {
              stroke = '#B45309';
              dash = '5 3';
              x1 = g.edgeToX;
              y1 = g.edgeToY;
              x2 = g.edgeFromX;
              y2 = g.edgeFromY;
              markerEnd = 'url(#arrow-amber)';
            }

            const flowLabel = isCoherent
              ? `+${formatNum(seat.rewardUgnot)} ugnot`
              : isSlashed
                ? `-${formatNum(seat.slashedUgnot)} slashed`
                : seat.revealed
                  ? choiceLabel(seat.choice)
                  : hasCommit
                    ? 'SHA-256 sealed'
                    : '200k bond locked';

            return (
              <g key={`edge-${seat.juror}`}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={stroke}
                  strokeWidth={isCoherent || isSlashed ? 2.2 : 1.5}
                  strokeDasharray={dash || undefined}
                  markerEnd={markerEnd}
                />
                <rect
                  x={g.labelX - 58}
                  y={g.labelY - 10}
                  width="116"
                  height="20"
                  rx="4"
                  fill="#FFFFFF"
                  stroke={isCoherent ? '#A7F3D0' : isSlashed ? '#FECACA' : '#E5E1D8'}
                  strokeWidth="1"
                />
                <text
                  x={g.labelX}
                  y={g.labelY + 3.5}
                  textAnchor="middle"
                  fontSize="10"
                  fontFamily="IBM Plex Mono, monospace"
                  fill={
                    isCoherent
                      ? '#047857'
                      : isSlashed
                        ? '#B91C1C'
                        : hasCommit && !seat.revealed
                          ? '#B45309'
                          : '#52525B'
                  }
                >
                  {flowLabel}
                </text>
              </g>
            );
          })}

          {/* Central Court Seal & Escrow Vault */}
          <g>
            <rect
              x={cx - 86}
              y={cy - 48}
              width="172"
              height="96"
              rx="12"
              fill="#FFFFFF"
              stroke={centerRingColor}
              strokeWidth="2"
            />
            <text
              x={cx}
              y={cy - 24}
              textAnchor="middle"
              fontSize="11"
              fontWeight="600"
              fontFamily="IBM Plex Mono, monospace"
              fill={centerRingColor}
            >
              Docket #{dispute.id} · {phase}
            </text>
            <text
              x={cx}
              y={cy - 5}
              textAnchor="middle"
              fontSize="12"
              fontWeight="500"
              fontFamily="IBM Plex Sans, sans-serif"
              fill="#18181B"
            >
              Fee {formatNum(dispute.arbitrationFee)} ugnot
            </text>
            <text
              x={cx}
              y={cy + 13}
              textAnchor="middle"
              fontSize="11"
              fontFamily="IBM Plex Mono, monospace"
              fill={dispute.totalSlashedUgnot > 0n ? '#B91C1C' : '#52525B'}
            >
              {dispute.finalized
                ? `Slashed ${formatNum(dispute.totalSlashedUgnot)} ugnot`
                : `Bonds ${formatNum(dispute.totalLockedBonds)} ugnot`}
            </text>
            <text
              x={cx}
              y={cy + 33}
              textAnchor="middle"
              fontSize="10.5"
              fontWeight="500"
              fontFamily="IBM Plex Sans, sans-serif"
              fill={centerRingColor}
            >
              {centerSubtitle}
            </text>
          </g>

          {/* Drawn Juror Nodes */}
          {dispute.seats.map((seat, idx) => {
            const g = geom.seats[idx];
            const juror = jurors[seat.juror];
            const isSelected = idx === selectedSeatIndex;
            const isCoherent = seat.outcome === 'COHERENT' || seat.outcome === 'REFUNDED_HUNG';
            const isSlashed =
              seat.outcome === 'SLASHED_DISSENT' || seat.outcome === 'SLASHED_NO_REVEAL';
            const isSealed = seat.commitHex !== '' && !seat.revealed && !dispute.finalized;

            const fill = isCoherent
              ? '#ECFDF5'
              : isSlashed
                ? '#FEF2F2'
                : isSealed
                  ? '#FFFBEB'
                  : '#FFFFFF';
            const border = isSelected
              ? '#1E3A5F'
              : isCoherent
                ? '#047857'
                : isSlashed
                  ? '#B91C1C'
                  : isSealed
                    ? '#B45309'
                    : '#D4CFC4';

            const statusLine = seat.revealed
              ? `Vote: ${seat.choice === CHOICE_CLAIMANT ? 'Claimant' : seat.choice === CHOICE_RESPONDENT ? 'Respondent' : 'None'} (#${seat.revealOrder})`
              : seat.commitHex
                ? `Seal: ${seat.commitHex.slice(0, 10)}...`
                : dispute.finalized
                  ? 'No reveal (slashed)'
                  : 'Awaiting SHA-256 commit';

            const financeLine = isCoherent
              ? `Bond kept · +${formatNum(seat.rewardUgnot)}`
              : isSlashed
                ? `Forfeited ${formatNum(seat.slashedUgnot)} ugnot`
                : `Locked ${formatNum(seat.lockedBond)} ugnot`;

            return (
              <g
                key={seat.juror}
                transform={`translate(${g.cx - 89}, ${g.cy - 38})`}
                onClick={() => onSelectSeat(idx)}
                style={{ cursor: 'pointer' }}
                data-testid={`svg-seat-${idx}`}
              >
                <rect
                  x="0"
                  y="0"
                  width="178"
                  height="76"
                  rx="10"
                  fill={fill}
                  stroke={border}
                  strokeWidth={isSelected ? 2.2 : 1.3}
                />
                <text
                  x="11"
                  y="19"
                  fontSize="11.5"
                  fontWeight="600"
                  fontFamily="IBM Plex Sans, sans-serif"
                  fill="#18181B"
                >
                  Seat #{idx + 1} · {juror ? juror.label : shortAddr(seat.juror)}
                </text>
                <text
                  x="11"
                  y="34"
                  fontSize="10"
                  fontFamily="IBM Plex Mono, monospace"
                  fill="#71717A"
                >
                  {shortAddr(seat.juror)}
                </text>
                <text
                  x="11"
                  y="50"
                  fontSize="10.2"
                  fontFamily="IBM Plex Mono, monospace"
                  fill={isSlashed ? '#B91C1C' : isCoherent ? '#047857' : '#18181B'}
                >
                  {statusLine}
                </text>
                <text
                  x="11"
                  y="65"
                  fontSize="10"
                  fontFamily="IBM Plex Mono, monospace"
                  fill={isCoherent ? '#047857' : isSlashed ? '#B91C1C' : '#52525B'}
                >
                  {financeLine}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Live 5-Bucket Conservation Bar */}
      <div className="conservation-box" data-testid="conservation-bar">
        <div className="conservation-top">
          <span className="conservation-label">
            Live 5-bucket conservation{' '}
            <code className="mono-inline">
              Avail + Locked + Fees + Claimable + Claimed == Deposited
            </code>
          </span>
          <span
            className={`conservation-badge ${
              stats.conservationDiscrepancy === 0n ? 'badge-ok' : 'badge-err'
            }`}
            data-testid="conservation-discrepancy"
          >
            {stats.conservationDiscrepancy.toString()} ugnot discrepancy
          </span>
        </div>
        <div className="conservation-track" aria-label="Vault token conservation segments">
          {pctAvail > 0 && (
            <div
              className="seg seg-avail"
              style={{ width: `${pctAvail}%` }}
              title={`Available stake: ${formatUgnot(stats.totalAvailableStakeUgnot)}`}
            />
          )}
          {pctLocked > 0 && (
            <div
              className="seg seg-locked"
              style={{ width: `${pctLocked}%` }}
              title={`Locked juror bonds: ${formatUgnot(stats.totalLockedStakeUgnot)}`}
            />
          )}
          {pctFees > 0 && (
            <div
              className="seg seg-fees"
              style={{ width: `${pctFees}%` }}
              title={`Escrowed arbitration fees: ${formatUgnot(stats.totalEscrowedFeesUgnot)}`}
            />
          )}
          {pctClaimable > 0 && (
            <div
              className="seg seg-claimable"
              style={{ width: `${pctClaimable}%` }}
              title={`Pull-claimable ledger: ${formatUgnot(stats.totalClaimableUgnot)}`}
            />
          )}
          {pctClaimed > 0 && (
            <div
              className="seg seg-claimed"
              style={{ width: `${pctClaimed}%` }}
              title={`Withdrawn via Claim(): ${formatUgnot(stats.totalClaimedUgnot)}`}
            />
          )}
        </div>
        <div className="conservation-breakdown">
          <span>
            <i className="swatch seg-avail" /> Available{' '}
            <strong className="mono-num">{formatNum(stats.totalAvailableStakeUgnot)}</strong>
          </span>
          <span>
            <i className="swatch seg-locked" /> Locked bonds{' '}
            <strong className="mono-num">{formatNum(stats.totalLockedStakeUgnot)}</strong>
          </span>
          <span>
            <i className="swatch seg-fees" /> Fees{' '}
            <strong className="mono-num">{formatNum(stats.totalEscrowedFeesUgnot)}</strong>
          </span>
          <span>
            <i className="swatch seg-claimable" /> Claimable{' '}
            <strong className="mono-num">{formatNum(stats.totalClaimableUgnot)}</strong>
          </span>
          <span>
            <i className="swatch seg-claimed" /> Claimed{' '}
            <strong className="mono-num">{formatNum(stats.totalClaimedUgnot)}</strong>
          </span>
          <span className="conservation-total">
            Total deposited{' '}
            <strong className="mono-num">{formatNum(stats.totalDepositedUgnot)} ugnot</strong>
          </span>
        </div>
      </div>
    </div>
  );
};
