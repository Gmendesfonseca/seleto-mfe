import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Session } from '@seleto/auth';
import { BidForm } from './BidForm';
import { Forbidden, Money, Resolved, StatusBadge } from './components';
import { useMarketplace } from './context';
import { EscrowPanel } from './EscrowPanel';
import { useRequest } from './useRequest';
import type { Bid } from './types';

function CandidateEscrow({ gigId }: { gigId: number }) {
  const { gateway } = useMarketplace();
  const { state, reload } = useRequest(() => gateway.getEscrow(gigId), [gateway, gigId]);
  return (
    <Resolved state={state} subject="escrow" loading="Loading the escrow..." onRetry={reload}>
      {(escrow) =>
        escrow && (
          <EscrowPanel gigId={gigId} escrow={escrow} viewer="candidate" onSettled={reload} />
        )
      }
    </Resolved>
  );
}

export function CandidateGigDetail({ session }: { session: Session }) {
  const { gateway } = useMarketplace();
  const id = Number(useParams().gigId);
  const profileId = session.claims.profileId ?? session.claims.sub;
  const [placed, setPlaced] = useState<Bid | null>(null);
  const { state, reload } = useRequest(async () => {
    const [gigs, bids] = await Promise.all([gateway.listGigs(), gateway.listMyBids()]);
    return { gigs, bid: bids.find((b) => b.gigId === id) ?? null };
  }, [gateway, profileId, id]);

  if (!Number.isInteger(id)) return <Forbidden subject="gig" />;

  function onPlaced(next: Bid) {
    setPlaced(next);
    reload();
  }

  return (
    <section className="mkt-stack" aria-labelledby="gig-title">
      <Link to="..">Back to open gigs</Link>
      <Resolved state={state} subject="gig" loading="Loading the gig..." onRetry={reload}>
        {({ gigs, bid: fetched }) => {
          const bid = fetched ?? placed;
          const gig = gigs.find((g) => g.id === id);
          const escrow = bid?.status === 'accepted' && <CandidateEscrow gigId={id} />;
          if (!gig) {
            if (bid && fetched?.status === 'accepted') {
              return (
                <>
                  <h3 id="gig-title">{fetched.gig.title}</h3>
                  <p>
                    You won this gig with a bid of <Money cents={bid.amountCents} />.
                  </p>
                  {escrow}
                </>
              );
            }
            return (
              <p className="mkt-message">
                This gig is not open anymore.
                {bid && (
                  <>
                    {' '}
                    Your bid was <Money cents={bid.amountCents} />.
                  </>
                )}
              </p>
            );
          }
          return (
            <>
              <h3 id="gig-title">{gig.title}</h3>
              <p>{gig.description}</p>
              <p>
                Budget <Money cents={gig.budgetCents} />
              </p>
              {bid ? (
                <output className="mkt-card">
                  <p>
                    Your bid <Money cents={bid.amountCents} /> <StatusBadge status={bid.status} />
                  </p>
                  {bid.message && <p>{bid.message}</p>}
                </output>
              ) : (
                <BidForm gigId={gig.id} onPlaced={onPlaced} />
              )}
              {escrow}
            </>
          );
        }}
      </Resolved>
    </section>
  );
}
