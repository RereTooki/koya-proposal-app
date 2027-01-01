import { describe, expect, it } from "vitest";
import { checkCallDate, today } from "@/lib/intake/dates";
import { currencies, formatMoney, parseMoney } from "@/lib/intake/money";
import { limits, missingItems, validateIntake, type Intake } from "@/lib/intake/validate";

const now = new Date("2026-12-30T12:00:00Z");
const names = { client_name: "Amara Cole", company_name: "Test Harbour Ltd" };
const validate = (input: Record<string, unknown> = {}) => validateIntake({ ...names, ...input }, now);
const errorsOf = (input: Record<string, unknown>) => { const result = validate(input); return result.ok ? {} : result.errors; };
function saved(input: Record<string, unknown> = {}): Intake {
  const result = validate(input);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.intake;
}

describe("T10 required names", () => {
  it("reports each missing name, and nothing else", () => {
    expect(validateIntake({}, now)).toMatchObject({ ok: false, errors: { client_name: "Client name is required.", company_name: "Company name is required." } });
    expect(Object.keys(errorsOf({ client_name: "", company_name: "" }))).toEqual(["client_name", "company_name"]);
  });
});

describe("T11 whitespace-only fields", () => {
  it.each([["spaces", "   "], ["tabs and line breaks", "\t\r\n "], ["non-breaking space", "\u00A0"], ["zero-width space", "\u200B\u2060"]])("%s count as empty", (_name, blank) => {
    expect(errorsOf({ client_name: blank }).client_name).toBe("Client name is required.");
    const intake = saved({ client_email: blank, date_of_call: blank, project_scope: blank, price_min: blank, currency: blank });
    expect([intake.client_email, intake.date_of_call, intake.project_scope]).toEqual(["", "", ""]);
    expect(missingItems(intake, "generate")).toContain("project_scope");
  });
  it("outer spaces are removed and inner line breaks are kept", () => {
    expect(saved({ client_name: "  Amara\n  Cole ", project_scope: " One\r\n\r\nTwo " })).toMatchObject({ client_name: "Amara Cole", project_scope: "One\n\nTwo" });
  });
});

describe("T12 client email", () => {
  it.each(["amara", "amara@", "@example.com", "amara@example", "a b@example.com", "a@example.com, b@example.com", "Amara <a@example.com>", "a@example.com\nBcc: b@example.com"])("refuses %j", (email) => {
    expect(errorsOf({ client_email: email }).client_email).toMatch(/valid email/);
  });
  it.each(["amara@example.com", "a.cole+sales@mail.example.co.uk"])("accepts %s", (email) => {
    expect(saved({ client_email: ` ${email} ` }).client_email).toBe(email);
  });
});

describe("T13 and T14 pricing", () => {
  const price = (input: Record<string, unknown>) => saved(input).estimated_pricing;

  it.each(currencies)("keeps a fixed price and a range exactly in %s", (currency) => {
    expect(price({ price_type: "fixed", currency, price_min: "5,000,000.05" })).toEqual({ type: "fixed", currency, min_minor: 500000005, max_minor: 500000005, note: "" });
    expect(price({ price_type: "range", currency, price_min: "1500", price_max: "2,000.5" })).toEqual({ type: "range", currency, min_minor: 150000, max_minor: 200050, note: "" });
  });
  it("refuses a reversed range, and accepts equal ends", () => {
    expect(errorsOf({ price_type: "range", currency: "NGN", price_min: "2000", price_max: "1999.99" }).price_max).toMatch(/must not be lower/);
    expect(price({ price_type: "range", currency: "NGN", price_min: "2000", price_max: "2000" })).toMatchObject({ min_minor: 200000, max_minor: 200000 });
  });
  it("keeps an unknown price unknown", () => {
    const intake = saved({ pricing_note: "Client will confirm budget" });
    expect(intake.estimated_pricing).toEqual({ type: null, currency: null, min_minor: null, max_minor: null, note: "Client will confirm budget" });
    expect(intake.proposed_timeline).toBe("");
    expect(missingItems(intake, "submit")).toEqual(expect.arrayContaining(["price", "proposed_timeline"]));
  });
  it("saves an incomplete price in a draft, but reports it as missing for submission", () => {
    const noCurrency = saved({ price_type: "fixed", price_min: "5000" });
    expect(noCurrency.estimated_pricing).toMatchObject({ currency: null, min_minor: 500000 });
    const halfRange = saved({ price_type: "range", currency: "GBP", price_min: "5000" });
    expect(halfRange.estimated_pricing).toMatchObject({ min_minor: 500000, max_minor: null });
    for (const intake of [noCurrency, halfRange]) expect(missingItems(intake, "submit")).toContain("price");
    expect(missingItems(saved({ price_type: "fixed", currency: "GBP", price_min: "5000" }), "submit")).not.toContain("price");
  });
  it("refuses contradictions instead of guessing", () => {
    expect(errorsOf({ currency: "NGN", price_min: "5000" })).toHaveProperty("price_type");
    expect(errorsOf({ price_type: "fixed", currency: "NGN", price_min: "5000", price_max: "6000" })).toHaveProperty("price_max");
    expect(errorsOf({ price_type: "fixed", currency: "JPY", price_min: "5000" }).currency).toMatch(/NGN, USD, GBP, EUR/);
    expect(errorsOf({ price_type: "hourly" })).toHaveProperty("price_type");
  });
});

describe("exact money", () => {
  it.each([["0.29", 29], ["1.10", 110], ["1.1", 110], ["4.35", 435], ["1,234,567.89", 123456789], ["0005", 500], ["9999999999999.99", 999999999999999]])("reads %s as %i", (text, minor) => {
    expect(parseMoney(text)).toEqual({ ok: true, minor });
  });
  it.each(["", "abc", "-5", "+5", "₦5000", "5 000", "1,00", "12,34,567", "1.234,56", "1.005", "1.", ".5", "1e6", "0x10", "٥٠٠", "0", "0.00", "10000000000000"])("refuses %j", (text) => {
    expect(parseMoney(text).ok).toBe(false);
  });
  it.each([[500000000, "NGN", "₦5,000,000"], [125050, "GBP", "£1,250.50"], [5, "USD", "$0.05"], [100000, "EUR", "€1,000"], [999999999999999, "NGN", "₦9,999,999,999,999.99"]] as const)("shows %i %s as %s", (minor, currency, shown) => {
    expect(formatMoney(minor, currency)).toBe(shown);
    expect(parseMoney(shown.slice(1))).toEqual({ ok: true, minor });
  });
});

describe("T15 length limits", () => {
  it.each(Object.entries(limits).filter(([name]) => !["client_email", "date_of_call"].includes(name)))("%s accepts %i characters and refuses one more", (name, max) => {
    // Real words with a length of time, because one key held down is no longer a name or a timeline.
    const words = (length: number) => "Harbour work in 8 weeks, ".repeat(Math.ceil(length / 25)).slice(0, length - 1) + "s";
    expect(errorsOf({ [name]: words(max) })).toEqual({});
    const message = errorsOf({ [name]: words(max + 1) })[name as keyof typeof limits];
    expect(message).toContain(`${max.toLocaleString("en-GB")} characters or fewer`);
    expect(message).toContain(`It has ${(max + 1).toLocaleString("en-GB")}`);
  });
  it("counts a line break once, however the form sends it", () => {
    expect(errorsOf({ project_scope: "x\r\n".repeat(2499) + "xx" })).toEqual({});
  });
});

describe("T103 call date", () => {
  it.each(["2026-02-30", "2025-02-29", "2026-13-01", "30/12/2026", "2026-1-5", "yesterday", "2026-12-30T10:00"])("refuses %s", (date) => {
    expect(errorsOf({ date_of_call: date }).date_of_call).toBe("Enter a real date.");
  });
  it("refuses tomorrow and accepts today and a leap day", () => {
    expect(errorsOf({ date_of_call: "2026-12-31" }).date_of_call).toMatch(/future/);
    expect(saved({ date_of_call: "2026-12-30" }).date_of_call).toBe("2026-12-30");
    expect(checkCallDate("2024-02-29", now).error).toBeUndefined();
  });
  it("uses the date in Lagos, not the server's", () => {
    const justAfterMidnight = new Date("2026-12-30T23:30:00Z");
    expect(today(justAfterMidnight)).toBe("2026-12-31");
    expect(checkCallDate("2026-12-31", justAfterMidnight)).toEqual({});
  });
  it("warns about an old date without refusing it", () => {
    expect(checkCallDate("2026-10-01", now)).toEqual({});
    expect(checkCallDate("2026-09-30", now).warning).toMatch(/90 days/);
    expect(validate({ date_of_call: "2025-12-30" })).toMatchObject({ ok: true, warnings: { date_of_call: expect.stringContaining("90 days") } });
  });
});

describe("T71 unexpected input", () => {
  it("refuses values that are not text", () => {
    expect(Object.keys(errorsOf({ client_name: { a: 1 }, project_scope: ["x"], currency: 5, client_email: new File(["x"], "x") })).sort())
      .toEqual(["client_email", "client_name", "currency", "project_scope"]);
  });
  it("refuses characters the database cannot store", () => {
    expect(errorsOf({ project_scope: "a\0b", client_name: "\uD800" })).toMatchObject({ project_scope: expect.stringContaining("cannot be saved"), client_name: expect.stringContaining("cannot be saved") });
  });
  it("keeps code-like text as plain text, and ignores fields it does not know", () => {
    const text = "<script>alert(1)</script>'; drop table proposals; --";
    const intake = saved({ project_scope: text, salesperson_name: "Someone Else", owner_id: "x" });
    expect(intake.project_scope).toBe(text);
    expect(Object.keys(intake)).not.toEqual(expect.arrayContaining(["salesperson_name"]));
    expect(Object.keys(intake)).not.toEqual(expect.arrayContaining(["owner_id"]));
  });
});
