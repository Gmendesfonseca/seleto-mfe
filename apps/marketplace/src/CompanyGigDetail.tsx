import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Session } from '@seleto/auth';
import { Empty, ErrorMessage, Forbidden, Money, Resolved, StatusBadge } from './components';
import { useMarketplace } from './context';
import { ApiError } from './gateway';
import { awardedGigs } from './knownGigs';
import { useEscrowActions } from './useEscrowActions';
import { messageOf, useRequest } from './useRequest';
import type { Bid, Escrow } from './types';

function Ledger({
  gigId,
  profileId,
  version,
}: {
  gigId: number;
  profileId: string | null;
  version: number;
}) {
  const { gateway } = useMarketplace();
  const { state, reload } = useRequest(async () => {
    const accounts = [`escrow:${gigId}`, ...(profileId ? [`candidate_payable:${profileId}`] : [])];
    return Promise.all(
      accounts.map(async (account) => ({ account, cents: await gateway.getBalance(account) })),
    );
  }, [gateway, gigId, profileId, version]);

  return (
    <section aria-labelledby="ledger-title" className="mkt-card">
      <div className="mkt-card__head">
        <h3 id="ledger-title">Ledger balances</h3>
        <button type="button" className="mkt-button" onClick={reload}>
          Refresh
        </button>
      </div>
      <Resolved state={state} subject="ledger" loading="Loading balances..." onRetry={reload}>
        {(rows) => (
          <dl className="mkt-balances">
            {rows.map(({ account, cents }) => (
              <div key={account}>
                <dt>{account}</dt>
                <dd>{cents === null ? 'No entries yet' : <Money cents={cents} />}</dd>
              </div>
            ))}
          </dl>
        )}
      </Resolved>
    </section>
  );
}

function EscrowPanel({
  gigId,
  escrow,
  profileId,
  onSettled,
}: {
  gigId: number;
  escrow: Escrow;
  profileId: string | null;
  onSettled: () => void;
}) {
  const { operation, fund, release, retry } = useEscrowActions({
    gigId,
    amountCents: escrow.amountCents,
    profileId,
    onSettled,
  });
  const working = operation.kind === 'working';

  return (
    <section aria-labelledby="escrow-title" className="mkt-card">
      <div className="mkt-card__head">
        <h3 id="escrow-title">Escrow</h3>
        <StatusBadge status={escrow.status} />
      </div>
      <p>
        Amount <Money cents={escrow.amountCents} />
      </p>
      {escrow.status === 'pending' && (
        <button
          type="button"
          className="mkt-button mkt-button--primary"
          disabled={working}
          onClick={fund}
        >
          Fund escrow
        </button>
      )}
      {escrow.status === 'funded' && (
        <button
          type="button"
          className="mkt-button mkt-button--primary"
          disabled={working}
          onClick={release}
        >
          Release to candidate
        </button>
      )}
      {escrow.status === 'released' && <p>The payment was released to the candidate.</p>}

      {operation.kind === 'working' && (
        <output className="mkt-message">
          {operation.action === 'fund'
            ? 'Waiting for the payment provider to confirm the funding...'
            : 'Waiting for the ledger to record the release...'}
        </output>
      )}
      {operation.kind === 'timeout' && (
        <div role="alert" className="mkt-message mkt-message--error">
          <p>
            This is taking longer than expected. The{' '}
            {operation.action === 'fund' ? 'funding' : 'release'} may still complete.
          </p>
          <button type="button" className="mkt-button" onClick={() => retry(operation.action)}>
            {operation.action === 'fund' ? 'Retry funding' : 'Check again'}
          </button>
        </div>
      )}
      {operation.kind === 'error' && <ErrorMessage message={operation.message} />}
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
      gateway.listGigs().catch(() => []),
    ]);
    const gig = [...gigs, ...awardedGigs.list(companyId)].find((g) => g.id === gigId) ?? null;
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
                <BidList
                  bids={bids}
                  canAccept={!accepted}
                  onAccepted={() => {
                    if (gig) awardedGigs.add(companyId, { ...gig, status: 'awarded' });
                    refresh();
                  }}
                />
              </section>
              {escrow && (
                <EscrowPanel
                  key={escrow.status}
                  gigId={gigId}
                  escrow={escrow}
                  profileId={accepted?.profileId ?? null}
                  onSettled={refresh}
                />
              )}
              {escrow && (
                <Ledger gigId={gigId} profileId={accepted?.profileId ?? null} version={version} />
              )}
            </>
          );
        }}
      </Resolved>
    </section>
  );
}
