import { useRef, useState } from 'react';
import { ErrorMessage, Money, StatusBadge } from './components';
import { ConfirmDialog, DisputeDialog } from './EscrowDialogs';
import { formatBrl } from './money';
import { useEscrowActions, type Action } from './useEscrowActions';
import type { Escrow } from './types';

type Viewer = 'company' | 'candidate';

const WORKING: Record<Action, string> = {
  fund: 'Waiting for the payment provider to confirm the funding...',
  release: 'Waiting for the ledger to record the release...',
  refund: 'Waiting for the payment provider to confirm the refund...',
  payout: 'Waiting for the payment provider to confirm the payout...',
  dispute: 'Sending the dispute...',
};

const NOUNS: Record<Action, string> = {
  fund: 'funding',
  release: 'release',
  refund: 'refund',
  payout: 'payout',
  dispute: 'dispute',
};

const DATE = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

function describePayout(payoutStatus: Escrow['payoutStatus']) {
  if (payoutStatus === null) return 'You can now collect it.';
  if (payoutStatus === 'pending') return 'Payout pending at the payment provider.';
  if (payoutStatus === 'paid') return 'Payout paid.';
  return `Payout status: ${payoutStatus}.`;
}

function describeStatus({ status, payoutStatus }: Escrow, viewer: Viewer) {
  const company = viewer === 'company';
  switch (status) {
    case 'pending':
      return company
        ? 'The escrow is pending: fund it to hold the payment.'
        : 'The company has not funded the escrow yet.';
    case 'funded':
      return 'The escrow is funded: the money is held until it is released or refunded.';
    case 'disputed':
      return 'This escrow is disputed. The money stays held until one side concedes; there is no arbiter.';
    case 'refunding':
      return 'The refund is being processed by the payment provider.';
    case 'refunded':
      return company ? 'The money was refunded to you.' : 'The money was refunded to the company.';
    case 'released':
      return company
        ? 'The payment was released to the candidate.'
        : `The payment was released to you. ${describePayout(payoutStatus)}`;
    default:
      return `This escrow has a status this screen does not recognize: ${status}.`;
  }
}

function DisputeRecord({ escrow, viewer }: { escrow: Escrow; viewer: Viewer }) {
  if (!escrow.disputedAt) return null;
  const at = new Date(escrow.disputedAt);
  const who = escrow.disputedBy === viewer ? 'you' : `the ${escrow.disputedBy ?? 'other side'}`;
  return (
    <div className="mkt-dispute">
      <p className="mkt-hint">
        Dispute opened by {who}
        {!Number.isNaN(at.getTime()) && (
          <>
            {' on '}
            <time dateTime={escrow.disputedAt}>{DATE.format(at)}</time>
          </>
        )}
      </p>
      <p>{escrow.disputeReason}</p>
    </div>
  );
}

export function EscrowPanel({
  gigId,
  escrow,
  viewer,
  onSettled,
}: {
  gigId: number;
  escrow: Escrow;
  viewer: Viewer;
  onSettled: () => void;
}) {
  const { operation, fund, release, refund, payout, dispute, retry } = useEscrowActions({
    gigId,
    amountCents: escrow.amountCents,
    onSettled,
  });
  const [dialog, setDialog] = useState<'release' | 'refund' | 'dispute' | null>(null);
  const [reason, setReason] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const working = operation.kind === 'working';
  const company = viewer === 'company';
  const { status, payoutStatus } = escrow;
  const disputed = status === 'disputed';
  const held = status === 'funded' || disputed;
  const amount = formatBrl(escrow.amountCents);
  const dismiss = () => setDialog(null);

  function button(label: string, onClick: () => void, primary = true) {
    return (
      <button
        type="button"
        className={primary ? 'mkt-button mkt-button--primary' : 'mkt-button'}
        disabled={working}
        onClick={onClick}
      >
        {label}
      </button>
    );
  }

  return (
    <section aria-labelledby="escrow-title" className="mkt-card">
      <div className="mkt-card__head">
        <h3 id="escrow-title" ref={heading} tabIndex={-1}>
          Escrow
        </h3>
        <StatusBadge status={status} />
      </div>
      <p>
        Amount <Money cents={escrow.amountCents} />
      </p>
      {/* Always rendered, so that screen readers announce each change of its text. */}
      <output className="mkt-message">
        {operation.kind === 'working' ? WORKING[operation.action] : describeStatus(escrow, viewer)}
      </output>
      <DisputeRecord escrow={escrow} viewer={viewer} />

      <div className="mkt-actions">
        {company && status === 'pending' && button('Fund escrow', fund)}
        {company &&
          held &&
          button(disputed ? 'Concede and release to candidate' : 'Release to candidate', () =>
            setDialog('release'),
          )}
        {!company &&
          held &&
          button(disputed ? 'Concede and refund the company' : 'Refund the company', () =>
            setDialog('refund'),
          )}
        {status === 'funded' && button('Open a dispute', () => setDialog('dispute'), false)}
        {/* Repeating either request is safe: the API moves the money once, and it is the only way
            forward when the payment provider did not receive the first one. */}
        {!company && status === 'refunding' && button('Send the refund request again', refund)}
        {!company &&
          status === 'released' &&
          payoutStatus === null &&
          button('Collect payout', payout)}
        {!company &&
          status === 'released' &&
          payoutStatus === 'pending' &&
          button('Send the payout request again', payout, false)}
      </div>

      {operation.kind === 'timeout' && operation.action !== 'dispute' && (
        <div role="alert" className="mkt-message mkt-message--error">
          <p>
            This is taking longer than expected. The {NOUNS[operation.action]} may still complete.
          </p>
          <button
            type="button"
            className="mkt-button"
            onClick={() => retry(operation.action as Exclude<Action, 'dispute'>)}
          >
            {operation.action === 'fund' ? 'Retry funding' : 'Check again'}
          </button>
        </div>
      )}
      {operation.kind === 'error' && <ErrorMessage message={operation.message} />}

      {dialog === 'release' && held && (
        <ConfirmDialog
          title="Release the payment?"
          message={`${disputed ? 'You concede the dispute. ' : ''}${amount} goes to the candidate. This cannot be undone.`}
          confirmLabel="Confirm release"
          fallbackFocus={heading}
          onDismiss={dismiss}
          onConfirm={() => {
            dismiss();
            void release();
          }}
        />
      )}
      {dialog === 'refund' && held && (
        <ConfirmDialog
          title="Refund the company?"
          message={`${disputed ? 'You concede the dispute. ' : ''}${amount} leaves you and goes back to the company. This cannot be undone.`}
          confirmLabel="Confirm refund"
          fallbackFocus={heading}
          onDismiss={dismiss}
          onConfirm={() => {
            dismiss();
            void refund();
          }}
        />
      )}
      {dialog === 'dispute' && status === 'funded' && (
        <DisputeDialog
          reason={reason}
          onReason={setReason}
          fallbackFocus={heading}
          onDismiss={dismiss}
          onSubmit={(text) => {
            dismiss();
            void dispute(text);
          }}
        />
      )}
    </section>
  );
}
