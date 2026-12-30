import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { validateIntake } from "@/lib/intake/validate";
import { admin, signedInUser } from "./helpers";

it("T14, T70 and T71 validated intake is stored exactly (database level)", async () => {
  const seller = await signedInUser("intake", "salesperson");
  const base = { client_name: "Amara Cole", company_name: "Test Harbour Ltd", project_scope: "<script>alert(1)</script>'; drop table proposals; -- ₦ 😀" };
  const inputs = [
    { ...base, price_type: "fixed", currency: "NGN", price_min: "9,999,999,999,999.99" },
    { ...base, price_type: "range", currency: "GBP", price_min: "0.29", price_max: "1.10" },
    { ...base, pricing_note: "Not agreed yet" },
  ];
  await Promise.all(inputs.map(async (input) => {
    const result = validateIntake(input);
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    const created = await admin.rpc("create_proposal", { p_actor_id: seller.id, p_submission_key: randomUUID(), p_intake: result.intake });
    expect(created.error).toBeNull();
    const stored = await seller.client.from("proposal_versions").select("intake").eq("proposal_id", created.data[0].proposal_id).single();
    expect(stored.data?.intake).toEqual(result.intake);
  }));
});
