import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Session } from '@seleto/auth';
import { Empty, ErrorMessage, Forbidden, Money, Resolved, StatusBadge } from './components';
import { useMarketplace } from './context';
import { ApiError } from './gateway';
import { EscrowPanel } from './EscrowPanel';
import { messageOf, useRequest } from './useRequest';
import type { Bid } from './types';

function Ledger({ gigId, version }: { gigId: number; version: number }) {
  const { gateway } = useMarketplace();
  const { state, reload } = useRequest(() => gateway.getBalances(gigId), [gateway, gigId, version]);

  return (
    <section aria-labelledby="ledger-title" className="mkt-card">
      <div className="mkt-card__head">
        <h3 id="ledger-title">Ledger balances</h3>
        <button type="button" className="mkt-button" onClick={reload}>
          Refresh
        </button>
      </div>
      <Resolved state={state} subject="ledger" loading="Loading balances..." onRetry={reload}>
        {({ escrow, candidatePayable }) => (
          <dl className="mkt-balances">
            {[escrow, candidatePayable].map(({ account, balanceCents }) => (
              <div key={account}>
                <dt>{account}</dt>
                <dd>{balanceCents === null ? 'No entries yet' : <Money cents={balanceCents} />}</dd>
              </div>
            ))}
          </dl>
        )}
      </Resolved>
    </section>
  );
}

function BidList({
  bids,
  canAccept,
  onAccepted,
}: {
  bids: Bid[];
  canAccept: boolean;
  onAccepted: (bid: Bid) => void;
}) {
  const { gateway } = useMarketplace();
  const [error, setError] = useState<string | null>(null);

  async function accept(bid: Bid) {
    setError(null);
    try {
      await gateway.acceptBid(bid.gigId, bid.id);
      onAccepted(bid);
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === 'gig_already_awarded'
          ? 'Another bid was already accepted for this gig.'
          : messageOf(e),
      );
    }
  }

  if (bids.length === 0)
    return <Empty>No bids yet. Candidates will appear here once they bid.</Empty>;
  return (
    <>
      {error && <ErrorMessage message={error} />}
      <ul className="mkt-list">
        {bids.map((bid) => (
          <li key={bid.id} className="mkt-card">
            <div className="mkt-card__head">
              <h4>
                <Money cents={bid.amountCents} />
              </h4>
              <StatusBadge status={bid.status} />
            </div>
            <p className="mkt-hint">Candidate {bid.profileId}</p>
            {bid.message && <p>{bid.message}</p>}
            {canAccept && (
              <button type="button" className="mkt-button" onClick={() => accept(bid)}>
                Accept bid<span className="mkt-sr"> from candidate {bid.profileId}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export function CompanyGigDetail({ session }: { session: Session }) {
  const { gateway } = useMarketplace();
  const companyId = session.claims.companyId!;
  const gigId = Number(useParams().gigId);
  const [version, setVersion] = useState(0);
  const { state, reload } = useRequest(async () => {
    const [bids, escrow, gigs] = await Promise.all([
      gateway.listBids(gigId),
      gateway.getEscrow(gigId),
      gateway.listMyGigs().catch(() => []),
    ]);
    const gig = gigs.find((g) => g.id === gigId) ?? null;
    return { bids, escrow, gig };
  }, [gateway, gigId, companyId]);

  const refresh = useCallback(() => {
    reload();
    setVersion((n) => n + 1);
  }, [reload]);

  if (!Number.isInteger(gigId)) return <Forbidden subject="gig" />;

  return (
    <section className="mkt-stack" aria-labelledby="gig-title">
      <Link to="..">Back to my gigs</Link>
      <Resolved state={state} subject="gig" loading="Loading the gig..." onRetry={reload}>
        {({ bids, escrow, gig }) => {
          const accepted = bids.find((b) => b.status === 'accepted') ?? null;
          return (
            <>
              <h3 id="gig-title">{gig?.title ?? `Gig #${gigId}`}</h3>
              {gig && <p>{gig.description}</p>}
              <section aria-labelledby="bids-title" className="mkt-stack">
                <h3 id="bids-title">Bids</h3>
                <BidList bids={bids} canAccept={!accepted} onAccepted={refresh} />
              </section>
              {escrow && (
                <EscrowPanel gigId={gigId} escrow={escrow} viewer="company" onSettled={refresh} />
              )}
              {escrow && <Ledger gigId={gigId} version={version} />}
            </>
          );
        }}
      </Resolved>
    </section>
  );
}
