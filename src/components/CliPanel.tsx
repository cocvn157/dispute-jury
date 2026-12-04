import React, { useState } from 'react';
import { Check, Copy, Terminal } from 'lucide-react';
import {
  CHAIN_ID,
  DEMO_ADDRESSES,
  DisputeCase,
  REALM_PATH,
  computeVoteCommit,
} from '../engine/disputeJuryEngine';

interface CliPanelProps {
  dispute: DisputeCase;
}

export const CliPanel: React.FC<CliPanelProps> = ({ dispute }) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const sampleSeat = dispute.seats[0];
  const sampleCommit = sampleSeat
    ? sampleSeat.commitHex || computeVoteCommit(dispute.id, sampleSeat.juror, 1, 'juror-salt-01')
    : computeVoteCommit(dispute.id, DEMO_ADDRESSES.juror1, 1, 'juror-salt-01');

  const commands = [
    {
      id: 'addpkg',
      title: 'Deploy DisputeJury realm to onyx-1',
      cmd: `gnokey maketx addpkg \`
  -pkgpath "${REALM_PATH}" \`
  -pkgdir ".\\realm\\disputejury" \`
  -max-deposit "50000000ugnot" \`
  -gas-fee 100000ugnot -gas-wanted 9000000 \`
  -chainid "${CHAIN_ID}" -remote "https://rpc.onyx.testnets.gno.land:443" \`
  tavern-builder`,
    },
    {
      id: 'register',
      title: 'Register staked juror (0.6 GNOT stake)',
      cmd: `gnokey maketx call \`
  -pkgpath "${REALM_PATH}" \`
  -func "RegisterJuror" \`
  -args "Justice Sato" \`
  -send "600000ugnot" \`
  -gas-fee 100000ugnot -gas-wanted 5000000 \`
  -chainid "${CHAIN_ID}" -remote "https://rpc.onyx.testnets.gno.land:443" \`
  tavern-builder`,
    },
    {
      id: 'open',
      title: 'Open 3-juror arbitration docket with deterministic SHA-256 draw',
      cmd: `gnokey maketx call \`
  -pkgpath "${REALM_PATH}" \`
  -func "OpenCase" \`
  -args "${dispute.claimant}" \`
  -args "${dispute.respondent}" \`
  -args "${dispute.evidenceHash}" \`
  -args "${dispute.panelSize}" \`
  -args "10" \`
  -args "10" \`
  -args "${dispute.summary}" \`
  -send "${dispute.arbitrationFee.toString()}ugnot" \`
  -gas-fee 100000ugnot -gas-wanted 6000000 \`
  -chainid "${CHAIN_ID}" -remote "https://rpc.onyx.testnets.gno.land:443" \`
  tavern-builder`,
    },
    {
      id: 'commit',
      title: `Seal SHA-256 ballot during COMMIT phase (Case #${dispute.id})`,
      cmd: `gnokey maketx call \`
  -pkgpath "${REALM_PATH}" \`
  -func "CommitVote" \`
  -args "${dispute.id}" \`
  -args "${sampleCommit}" \`
  -gas-fee 100000ugnot -gas-wanted 5000000 \`
  -chainid "${CHAIN_ID}" -remote "https://rpc.onyx.testnets.gno.land:443" \`
  tavern-builder`,
    },
    {
      id: 'reveal',
      title: `Reveal secret choice + salt during REVEAL phase (Case #${dispute.id})`,
      cmd: `gnokey maketx call \`
  -pkgpath "${REALM_PATH}" \`
  -func "RevealVote" \`
  -args "${dispute.id}" \`
  -args "1" \`
  -args "juror-salt-01" \`
  -gas-fee 100000ugnot -gas-wanted 5000000 \`
  -chainid "${CHAIN_ID}" -remote "https://rpc.onyx.testnets.gno.land:443" \`
  tavern-builder`,
    },
    {
      id: 'finalize-claim',
      title: `Finalize verdict, slash dissenters & CEI pull-claim (Case #${dispute.id})`,
      cmd: `gnokey maketx call -pkgpath "${REALM_PATH}" -func "FinalizeCase" -args "${dispute.id}" -gas-fee 100000ugnot -gas-wanted 6000000 -chainid "${CHAIN_ID}" -remote "https://rpc.onyx.testnets.gno.land:443" tavern-builder
gnokey maketx call -pkgpath "${REALM_PATH}" -func "Claim" -gas-fee 100000ugnot -gas-wanted 5000000 -chainid "${CHAIN_ID}" -remote "https://rpc.onyx.testnets.gno.land:443" tavern-builder`,
    },
  ];

  const handleCopy = (id: string, text: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  return (
    <div className="cli-grid" data-testid="cli-panel">
      {commands.map((item) => (
        <div key={item.id} className="cli-card">
          <div className="cli-card-header">
            <span className="cli-card-title">
              <Terminal size={15} strokeWidth={1.5} />
              {item.title}
            </span>
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={() => handleCopy(item.id, item.cmd)}
            >
              {copiedId === item.id ? (
                <>
                  <Check size={14} strokeWidth={1.5} /> Copied
                </>
              ) : (
                <>
                  <Copy size={14} strokeWidth={1.5} /> Copy
                </>
              )}
            </button>
          </div>
          <pre className="cli-pre">{item.cmd}</pre>
        </div>
      ))}
    </div>
  );
};
