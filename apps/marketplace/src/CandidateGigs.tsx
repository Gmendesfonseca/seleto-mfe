import { Link } from 'react-router-dom';
import type { Session } from '@seleto/auth';
import { Empty, Money, Resolved, StatusBadge } from './components';
import { useMarketplace } from './context';
import { useRequest } from './useRequest';

export function CandidateGigs({ session }: { session: Session }) {
  const { gateway } = useMarketplace();
  const profileId = session.claims.profileId ?? session.claims.sub;
  const { state, reload } = useRequest(async () => {
    const [gigs, bids] = await Promise.all([gateway.listGigs(), gateway.listMyBids()]);
    return { gigs, bids };
  }, [gateway, profileId]);

  return (
    <div className="mkt-stack">
      <section aria-labelledby="open-gigs" className="mkt-stack">
        <h3 id="open-gigs">Open gigs</h3>
        <Resolved state={state} subject="list" loading="Loading open gigs..." onRetry={reload}>
          {({ gigs, bids }) =>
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
      <section aria-labelledby="my-bids" className="mkt-stack">
        <h3 id="my-bids">My bids</h3>
        <Resolved state={state} subject="list" loading="Loading your bids..." onRetry={reload}>
          {({ bids }) =>
            bids.length === 0 ? (
              <Empty>You have not placed a bid yet.</Empty>
            ) : (
              <ul className="mkt-list">
                {bids.map((bid) => (
                  <li key={bid.id} className="mkt-card">
                    <div className="mkt-card__head">
                      <h4>{bid.gig.title}</h4>
                      <StatusBadge status={bid.status} />
                    </div>
                    <p>
                      Your bid <Money cents={bid.amountCents} />
                    </p>
                    <p className="mkt-hint">Gig {bid.gig.status}</p>
                    {bid.status === 'accepted' && (
                      <Link className="mkt-button" to={`gigs/${bid.gigId}`}>
                        View payment<span className="mkt-sr"> for {bid.gig.title}</span>
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Resolved>
      </section>
    </div>
  );
}
