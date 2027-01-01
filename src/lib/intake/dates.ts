/** The business works in Lagos, so "today" must not depend on where the server or browser is. */
const TIME_ZONE = "Africa/Lagos";
const OLD_AFTER_DAYS = 90;
/** No call was recorded before this. An earlier date is a typing mistake, such as the year 0026. */
const EARLIEST = "2000-01-01";

/** Today's date in Lagos, as YYYY-MM-DD. */
export function today(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Checks a YYYY-MM-DD call date. An old date is allowed, with a warning in case it is a typing mistake. */
export function checkCallDate(text: string, now = new Date()): { error?: string; warning?: string } {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : NaN;
  // Comparing back catches dates such as 30 February, which some engines roll into March.
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== text) return { error: "Enter a real date." };
  if (text < EARLIEST) return { error: "Check the year of the call. It cannot be before 2000." };
  const current = today(now);
  if (text > current) return { error: "The call date cannot be in the future." };
  const days = (Date.parse(`${current}T00:00:00Z`) - time) / 86_400_000;
  return days > OLD_AFTER_DAYS ? { warning: `This call was more than ${OLD_AFTER_DAYS} days ago. Check that the date is right.` } : {};
}
