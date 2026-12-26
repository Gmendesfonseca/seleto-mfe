import { Link } from 'react-router-dom';
import type { Session } from '@seleto/auth';
import { Money, StatusBadge } from './components';
import { useMarketplace } from './context';
import { PagedItems } from './PagedItems';
import { usePagedList } from './usePagedList';

export function CandidateGigs({ session }: { session: Session }) {
  const { gateway } = useMarketplace();
  const profileId = session.claims.profileId ?? session.claims.sub;
  const gigs = usePagedList('open-gigs', (before) => gateway.listGigs(before));
  const bids = usePagedList(`my-bids:${profileId}`, (before) => gateway.listMyBids(before));
  const bidOn = (gigId: number) => bids.state.items?.find((bid) => bid.gigId === gigId);

  return (
    <div className="mkt-stack">
      <section aria-labelledby="open-gigs" className="mkt-stack">
        <h3 id="open-gigs">Open gigs</h3>
        <PagedItems
          list={gigs}
          subject="list"
          loading="Loading open gigs..."
          empty="No gigs are open right now. Check back later."
          noun="open gigs"
        >
          {(gig) => {
            const bid = bidOn(gig.id);
            return (
              <>
                <h3>{gig.title}</h3>
                <p>{gig.description}</p>
                <p>
                  Budget <Money cents={gig.budgetCents} />
                </p>
                {bid && (
                  <p>
                    Your bid <Money cents={bid.amountCents} /> <StatusBadge status={bid.status} />
                  </p>
                )}
                <Link className="mkt-button" to={`gigs/${gig.id}`}>
                  {bid ? 'View your bid' : 'View and bid'}{' '}
                  <span className="mkt-sr">on {gig.title}</span>
                </Link>
              </>
            );
          }}
        </PagedItems>
      </section>
      <section aria-labelledby="my-bids" className="mkt-stack">
        <h3 id="my-bids">My bids</h3>
        <PagedItems
          list={bids}
          subject="list"
          loading="Loading your bids..."
          empty="You have not placed a bid yet."
          noun="of my bids"
        >
          {(bid) => (
            <>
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
            </>
          )}
        </PagedItems>
      </section>
    </div>
  );
}
