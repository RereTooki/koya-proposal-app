import { test as base, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { signedInUser, type TestUser } from "../integration/helpers";

export type Session = TestUser & { cookies: Awaited<ReturnType<BrowserContext["cookies"]>> };

/** Fills in the real sign-in page. */
export async function fillSignIn(page: Page, user: TestUser) {
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Creates a throwaway account and signs in through the real sign-in page. */
export async function signIn(browser: Browser, baseURL: string, label: string, role: "salesperson" | "approver"): Promise<Session> {
  const user = await signedInUser(label, role);
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.goto("/login");
  await fillSignIn(page, user);
  await page.waitForURL("**/dashboard");
  const cookies = await context.cookies();
  await context.close();
  return { ...user, cookies };
}

export const test = base.extend<{ form: Page }, { seller: Session; otherSeller: Session; approver: Session }>({
  seller: [async ({ browser }, provide, info) => provide(await signIn(browser, info.project.use.baseURL!, "browserseller", "salesperson")), { scope: "worker" }],
  otherSeller: [async ({ browser }, provide, info) => provide(await signIn(browser, info.project.use.baseURL!, "browserother", "salesperson")), { scope: "worker" }],
  approver: [async ({ browser }, provide, info) => provide(await signIn(browser, info.project.use.baseURL!, "browserapprover", "approver")), { scope: "worker" }],
  /** The new proposal form, opened by a signed-in salesperson. */
  form: async ({ page, context, seller }, provide) => {
    await context.addCookies(seller.cookies);
    await page.goto("/proposals/new");
    await expect(page.getByRole("button", { name: "Save draft" })).toBeEnabled();
    await provide(page);
  },
});
export { expect };

/**
 * What the database holds for a company name, read as its owner. The name is compared here,
 * because Supabase's firewall blocks web addresses that contain SQL-like text.
 */
export async function savedProposals(user: TestUser, company: string) {
  const { data, error } = await user.client.from("proposals")
    .select("id, company_name, status, current_version, proposal_versions(id, intake)");
  if (error) throw error;
  return data.filter((proposal) => proposal.company_name === company);
}
