import { Link } from 'react-router-dom';
import type { Session } from '@seleto/auth';
import { Money, StatusBadge } from './components';
import { useMarketplace } from './context';
import { GigForm } from './GigForm';
import { PagedItems } from './PagedItems';
import { usePagedList } from './usePagedList';
import type { Gig } from './types';

function GigItem({ gig }: { gig: Gig }) {
  return (
    <>
      <div className="mkt-card__head">
        <h3>{gig.title}</h3>
        <StatusBadge status={gig.status} />
      </div>
      <p>{gig.description}</p>
      <p>
        Budget <Money cents={gig.budgetCents} />
      </p>
      <Link className="mkt-button" to={`gigs/${gig.id}`}>
        Bids and payment<span className="mkt-sr"> for {gig.title}</span>
      </Link>
    </>
  );
}

export function CompanyGigs({ session }: { session: Session }) {
  const { gateway } = useMarketplace();
  const gigs = usePagedList(`my-gigs:${session.claims.companyId}`, (before) =>
    gateway.listMyGigs(before),
  );
  return (
    <div className="mkt-stack">
      <GigForm onCreated={gigs.refresh} />
      <section aria-labelledby="own-gigs" className="mkt-stack">
        <h3 id="own-gigs">My gigs</h3>
        <PagedItems
          list={gigs}
          subject="list"
          loading="Loading your gigs..."
          empty="You have not posted a gig yet. Use the form above to post the first one."
          noun="my gigs"
        >
          {(gig) => <GigItem gig={gig} />}
        </PagedItems>
      </section>
    </div>
  );
}
