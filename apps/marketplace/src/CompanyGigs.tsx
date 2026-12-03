import { Link } from 'react-router-dom';
import type { Session } from '@seleto/auth';
import { Empty, Money, Resolved, StatusBadge } from './components';
import { useMarketplace } from './context';
import { GigForm } from './GigForm';
import { awardedGigs } from './knownGigs';
import { useRequest } from './useRequest';
import type { Gig } from './types';

export function useOwnGigs(companyId: string) {
  const { gateway } = useMarketplace();
  return useRequest(async () => {
    const open = (await gateway.listGigs()).filter((gig) => gig.companyId === companyId);
    const awarded = awardedGigs.list(companyId).filter((gig) => !open.some((o) => o.id === gig.id));
    return [...open, ...awarded].sort((a, b) => b.id - a.id);
  }, [gateway, companyId]);
}

function GigItem({ gig }: { gig: Gig }) {
  return (
    <li className="mkt-card">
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
    </li>
  );
}

export function CompanyGigs({ session }: { session: Session }) {
  const { state, reload } = useOwnGigs(session.claims.companyId!);
  return (
    <div className="mkt-stack">
      <GigForm onCreated={reload} />
      <section aria-labelledby="own-gigs">
        <h3 id="own-gigs">My gigs</h3>
        <Resolved state={state} subject="list" loading="Loading your gigs..." onRetry={reload}>
          {(gigs) =>
            gigs.length === 0 ? (
              <Empty>
                You have not posted a gig yet. Use the form above to post the first one.
              </Empty>
            ) : (
              <ul className="mkt-list">
                {gigs.map((gig) => (
                  <GigItem key={gig.id} gig={gig} />
                ))}
              </ul>
            )
          }
        </Resolved>
      </section>
    </div>
  );
}
