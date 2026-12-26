import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Session } from '@seleto/auth';
import { ErrorMessage, Forbidden, Money, Resolved, StatusBadge } from './components';
import { useMarketplace } from './context';
import { ApiError } from './gateway';
import { EscrowPanel } from './EscrowPanel';
import { useNames } from './names';
import { PagedItems } from './PagedItems';
import { messageOf, useRequest } from './useRequest';
import { usePagedList } from './usePagedList';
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
  list,
  canAccept,
  onAccepted,
}: {
  list: ReturnType<typeof usePagedList<Bid>>;
  canAccept: boolean;
  onAccepted: () => void;
}) {
  const { gateway } = useMarketplace();
  const [error, setError] = useState<string | null>(null);
  const nameOf = useNames(list.state.items?.map((bid) => bid.profileId) ?? []);

  async function accept(bid: Bid) {
    setError(null);
    try {
      await gateway.acceptBid(bid.gigId, bid.id);
      onAccepted();
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === 'gig_already_awarded'
          ? 'Another bid was already accepted for this gig.'
          : messageOf(e),
      );
    }
  }

  return (
    <>
      {error && <ErrorMessage message={error} />}
      <PagedItems
        list={list}
        subject="gig"
        loading="Loading the bids..."
        empty="No bids yet. Candidates will appear here once they bid."
        noun="bids"
      >
        {(bid) => (
          <>
            <div className="mkt-card__head">
              <h4>
                <Money cents={bid.amountCents} />
              </h4>
              <StatusBadge status={bid.status} />
            </div>
            <p className="mkt-hint">{nameOf(bid.profileId)}</p>
            {bid.message && <p>{bid.message}</p>}
            {canAccept && (
              <button type="button" className="mkt-button" onClick={() => accept(bid)}>
                Accept bid <span className="mkt-sr">from {nameOf(bid.profileId)}</span>
              </button>
            )}
          </>
        )}
      </PagedItems>
    </>
  );
}

export function CompanyGigDetail({ session }: { session: Session }) {
  const { gateway } = useMarketplace();
  const companyId = session.claims.companyId!;
  const gigId = Number(useParams().gigId);
  const [version, setVersion] = useState(0);
  const bids = usePagedList(
    `bids:${companyId}:${gigId}`,
    (after) => gateway.listBids(gigId, after),
    'oldest-first',
  );
  const { state, reload } = useRequest(async () => {
    const [escrow, gigs] = await Promise.all([
      gateway.getEscrow(gigId),
      // The page starting at this id, however far back the gig is.
      gateway.listMyGigs(gigId + 1).catch(() => []),
    ]);
    return { escrow, gig: gigs.find((g) => g.id === gigId) ?? null };
  }, [gateway, gigId, companyId]);

  const refreshBids = bids.refresh;
  const refresh = useCallback(() => {
    refreshBids();
    reload();
    setVersion((n) => n + 1);
  }, [refreshBids, reload]);

  if (!Number.isInteger(gigId) || bids.state.forbidden) return <Forbidden subject="gig" />;

  return (
    <section className="mkt-stack" aria-labelledby="gig-title">
      <Link to="..">Back to my gigs</Link>
      <Resolved state={state} subject="gig" loading="Loading the gig..." onRetry={reload}>
        {({ escrow, gig }) => {
          // The accepted bid may be on a page that is not loaded, so the gig and escrow count too.
          const awarded =
            escrow !== null ||
            gig?.status === 'awarded' ||
            Boolean(bids.state.items?.some((b) => b.status === 'accepted'));
          return (
            <>
              <h3 id="gig-title">{gig?.title ?? `Gig #${gigId}`}</h3>
              {gig && <p>{gig.description}</p>}
              <section aria-labelledby="bids-title" className="mkt-stack">
                <h3 id="bids-title">Bids</h3>
                <BidList list={bids} canAccept={!awarded} onAccepted={refresh} />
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
