import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BidForm } from './BidForm';
import { MarketplaceProvider } from './context';
import { GigForm } from './GigForm';
import { ApiError } from './gateway';
import { bid, fakeGateway, gig } from './test-utils';

describe('GigForm', () => {
  const createGig = vi.fn();
  const onCreated = vi.fn();
  beforeEach(() => {
    createGig.mockReset().mockResolvedValue(gig());
    onCreated.mockReset();
  });
  const setup = (extra = {}) =>
    render(
      <MarketplaceProvider gateway={fakeGateway({ createGig, ...extra })}>
        <GigForm onCreated={onCreated} />
      </MarketplaceProvider>,
    );

  it('flags each empty field, focuses the first one and does not send', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Post gig' }));

    const title = screen.getByLabelText('Title');
    expect(title).toHaveAttribute('aria-invalid', 'true');
    expect(title).toHaveFocus();
    expect(title).toHaveAccessibleDescription('Enter a title');
    expect(screen.getByLabelText('Description')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Budget (cents, BRL)')).toHaveAttribute('aria-invalid', 'true');
    expect(createGig).not.toHaveBeenCalled();
  });

  it.each(['10,50', '0', '-5', 'abc', '1.5'])('rejects the budget %j', async (value) => {
    setup();
    await userEvent.type(screen.getByLabelText('Title'), 'T');
    await userEvent.type(screen.getByLabelText('Description'), 'D');
    await userEvent.type(screen.getByLabelText('Budget (cents, BRL)'), value);
    await userEvent.click(screen.getByRole('button', { name: 'Post gig' }));
    expect(screen.getByLabelText('Budget (cents, BRL)')).toHaveAttribute('aria-invalid', 'true');
    expect(createGig).not.toHaveBeenCalled();
  });

  it('sends the budget as integer cents and clears the form', async () => {
    setup();
    await userEvent.type(screen.getByLabelText('Title'), '  Logo ');
    await userEvent.type(screen.getByLabelText('Description'), 'Make it');
    await userEvent.type(screen.getByLabelText('Budget (cents, BRL)'), '150000');
    expect(screen.getByText(/R\$\s?1\.500,00/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Post gig' }));

    expect(createGig).toHaveBeenCalledWith({
      title: 'Logo',
      description: 'Make it',
      budgetCents: 150000,
    });
    expect(onCreated).toHaveBeenCalledOnce();
    expect(screen.getByLabelText('Title')).toHaveValue('');
  });

  it('shows the marketplace field errors on a 422', async () => {
    createGig.mockRejectedValue(new ApiError(422, null, { title: ["can't be blank"] }));
    setup();
    await userEvent.type(screen.getByLabelText('Title'), 'T');
    await userEvent.type(screen.getByLabelText('Description'), 'D');
    await userEvent.type(screen.getByLabelText('Budget (cents, BRL)'), '100');
    await userEvent.click(screen.getByRole('button', { name: 'Post gig' }));
    expect(await screen.findByText("Title can't be blank")).toBeInTheDocument();
    expect(onCreated).not.toHaveBeenCalled();
  });
});

describe('BidForm', () => {
  it('rejects a non-numeric amount without calling the API', async () => {
    const createBid = vi.fn();
    render(
      <MarketplaceProvider gateway={fakeGateway({ createBid })}>
        <BidForm gigId={7} onPlaced={vi.fn()} />
      </MarketplaceProvider>,
    );
    await userEvent.type(screen.getByLabelText('Your price (cents, BRL)'), 'ten');
    await userEvent.click(screen.getByRole('button', { name: 'Send bid' }));
    expect(screen.getByLabelText('Your price (cents, BRL)')).toHaveFocus();
    expect(createBid).not.toHaveBeenCalled();
  });

  it('places the bid and reports it', async () => {
    const createBid = vi.fn().mockResolvedValue(bid());
    const onPlaced = vi.fn();
    render(
      <MarketplaceProvider gateway={fakeGateway({ createBid })}>
        <BidForm gigId={7} onPlaced={onPlaced} />
      </MarketplaceProvider>,
    );
    await userEvent.type(screen.getByLabelText('Your price (cents, BRL)'), '90000');
    await userEvent.type(screen.getByLabelText('Message (optional)'), 'Hi');
    await userEvent.click(screen.getByRole('button', { name: 'Send bid' }));
    expect(createBid).toHaveBeenCalledWith(7, { amountCents: 90000, message: 'Hi' });
    expect(onPlaced).toHaveBeenCalledWith(bid());
  });

  it('explains a second bid and a closed gig', async () => {
    const createBid = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(422, null, { profile_id: ['has already been taken'] }))
      .mockRejectedValueOnce(new ApiError(409, 'gig_not_open'));
    render(
      <MarketplaceProvider gateway={fakeGateway({ createBid })}>
        <BidForm gigId={7} onPlaced={vi.fn()} />
      </MarketplaceProvider>,
    );
    await userEvent.type(screen.getByLabelText('Your price (cents, BRL)'), '100');
    await userEvent.click(screen.getByRole('button', { name: 'Send bid' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already bid');
    await userEvent.click(screen.getByRole('button', { name: 'Send bid' }));
    expect(await screen.findByText(/no longer open/)).toBeInTheDocument();
  });
});
