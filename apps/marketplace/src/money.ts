const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export const formatBrl = (cents: number) => brl.format(cents / 100);

/** Accepts digits only: amounts travel as integer cents, so "10,50" is rejected rather than guessed. */
export function parseCents(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const cents = Number(trimmed);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}
