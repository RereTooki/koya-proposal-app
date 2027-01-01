// Likely typing mistakes in common email domains. It only suggests. A company's own domain is never
// questioned unless it is one of these exact mistakes. Safe to use in the browser.
const mistakes: Record<string, string> = {
  ...Object.fromEntries(["gmial.com", "gmai.com", "gmal.com", "gamil.com", "gnail.com", "gmaill.com", "gmail.co", "gmail.con", "gmail.cm", "gmail.om", "gmail.comm", "gmailcom.com", "gmil.com"].map((domain) => [domain, "gmail.com"])),
  ...Object.fromEntries(["yaho.com", "yahooo.com", "yhaoo.com", "yahoo.con", "yahoo.cm", "yhoo.com", "yaoo.com"].map((domain) => [domain, "yahoo.com"])),
  ...Object.fromEntries(["hotmial.com", "hotmal.com", "hotmai.com", "hotmail.con", "hotnail.com", "hotmil.com"].map((domain) => [domain, "hotmail.com"])),
  ...Object.fromEntries(["outlok.com", "outloook.com", "outlook.con", "outllok.com", "oulook.com"].map((domain) => [domain, "outlook.com"])),
  ...Object.fromEntries(["iclod.com", "icloud.con", "icoud.com", "iclould.com"].map((domain) => [domain, "icloud.com"])),
};

/** The address that was probably meant, or null. */
export function emailSuggestion(address: string): string | null {
  const at = address.lastIndexOf("@");
  const domain = address.slice(at + 1).toLowerCase();
  return at > 0 && Object.hasOwn(mistakes, domain) ? `${address.slice(0, at)}@${mistakes[domain]}` : null;
}
