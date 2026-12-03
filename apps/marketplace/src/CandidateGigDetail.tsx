import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Session } from '@seleto/auth';
import { BidForm } from './BidForm';
import { Forbidden, Money, Resolved, StatusBadge } from './components';
import { useMarketplace } from './context';
import { placedBids } from './knownGigs';
import { useRequest } from './useRequest';
import type { Bid } from './types';

export function CandidateGigDetail({ session }: { session: Session }) {
  const { gateway } = useMarketplace();
  const id = Number(useParams().gigId);
  const profileId = session.claims.profileId ?? session.claims.sub;
  const [placed, setPlaced] = useState<Bid | null>(null);
  const { state, reload } = useRequest(() => gateway.listGigs(), [gateway]);

  if (!Number.isInteger(id)) return <Forbidden subject="gig" />;
  const bid = placed ?? placedBids.list(profileId).find((b) => b.gigId === id) ?? null;

  function onPlaced(next: Bid) {
    placedBids.add(profileId, next);
    setPlaced(next);
  }

  return (
    <section className="mkt-stack" aria-labelledby="gig-title">
      <Link to="..">Back to open gigs</Link>
      <Resolved state={state} subject="gig" loading="Loading the gig..." onRetry={reload}>
        {(gigs) => {
          const gig = gigs.find((g) => g.id === id);
          if (!gig) {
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
                  <p className="mkt-hint">
                    The status is the one the marketplace returned when you placed the bid.
                  </p>
                </output>
              ) : (
                <BidForm gigId={gig.id} onPlaced={onPlaced} />
              )}
            </>
          );
        }}
      </Resolved>
    </section>
  );
}
