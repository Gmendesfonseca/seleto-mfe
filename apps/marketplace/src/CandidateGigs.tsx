import { Link } from 'react-router-dom';
import type { Session } from '@seleto/auth';
import { Empty, Money, Resolved, StatusBadge } from './components';
import { useMarketplace } from './context';
import { placedBids } from './knownGigs';
import { useRequest } from './useRequest';

export function CandidateGigs({ session }: { session: Session }) {
  const { gateway } = useMarketplace();
  const profileId = session.claims.profileId ?? session.claims.sub;
  const { state, reload } = useRequest(() => gateway.listGigs(), [gateway]);
  const bids = placedBids.list(profileId);

  return (
    <section aria-labelledby="open-gigs" className="mkt-stack">
      <h3 id="open-gigs">Open gigs</h3>
      <Resolved state={state} subject="list" loading="Loading open gigs..." onRetry={reload}>
        {(gigs) =>
          gigs.length === 0 ? (
            <Empty>No gigs are open right now. Check back later.</Empty>
          ) : (
            <ul className="mkt-list">
              {gigs.map((gig) => {
                const bid = bids.find((b) => b.gigId === gig.id);
                return (
                  <li key={gig.id} className="mkt-card">
                    <h3>{gig.title}</h3>
                    <p>{gig.description}</p>
                    <p>
                      Budget <Money cents={gig.budgetCents} />
                    </p>
                    {bid && (
                      <p>
                        Your bid <Money cents={bid.amountCents} />{' '}
                        <StatusBadge status={bid.status} />
                      </p>
                    )}
                    <Link className="mkt-button" to={`gigs/${gig.id}`}>
                      {bid ? 'View your bid' : 'View and bid'}
                      <span className="mkt-sr"> on {gig.title}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Resolved>
    </section>
  );
}
