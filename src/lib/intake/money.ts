export const currencies = ["NGN", "USD", "GBP", "EUR"] as const;
export type Currency = (typeof currencies)[number];

const symbols: Record<Currency, string> = { NGN: "₦", USD: "$", GBP: "£", EUR: "€" };

/** The database accepts at most 15 digits of minor units, which also stays an exact JavaScript integer. */
const MAX_DIGITS = 15;

export type MoneyResult = { ok: true; minor: number } | { ok: false; error: string };

/**
 * Turns typed text into whole minor units (kobo, cents, pence). It works on the digits
 * themselves and never multiplies a decimal, so 0.29 cannot become 28.999999.
 */
export function parseMoney(text: string): MoneyResult {
  const match = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return { ok: false, error: "Enter an amount using numbers only, such as 5000000 or 5,000,000.50." };
  const digits = ((match[1] ?? "").replaceAll(",", "") + (match[2] ?? "").padEnd(2, "0")).replace(/^0+/, "");
  if (digits === "") return { ok: false, error: "Enter an amount greater than zero. Leave it blank if the price is not known." };
  if (digits.length > MAX_DIGITS) return { ok: false, error: "This amount is too large." };
  return { ok: true, minor: Number(digits) };
}

/** The exact amount without a currency, for example 5,000,000 or 1,250.50. */
export function formatAmount(minor: number): string {
  const digits = String(minor).padStart(3, "0");
  const whole = digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ",");
  const fraction = digits.slice(-2);
  return whole + (fraction === "00" ? "" : `.${fraction}`);
}

/** Shows the exact amount, for example ₦5,000,000 or £1,250.50. */
export const formatMoney = (minor: number, currency: Currency) => symbols[currency] + formatAmount(minor);
