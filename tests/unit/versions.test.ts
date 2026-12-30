import { describe, expect, it } from "vitest";
import { changedItems, describeChange } from "@/lib/versions";

const intake = { client_name: "Amara", project_scope: "A", proposed_timeline: "8 weeks", estimated_pricing: { type: "fixed", currency: "NGN", min_minor: 100, max_minor: 100, note: "" } };
const content = (changes = {}, sections = {}, terms: unknown[] = []) => ({ intake: { ...intake, ...changes }, sections, commercial_terms: terms });

describe("describing versions", () => {
  it("names why each version was saved", () => {
    expect(describeChange(1, "intake")).toBe("proposal created");
    expect(describeChange(2, "intake")).toBe("call details edited");
    expect(describeChange(4, "restore", 1)).toBe("restored from version 1");
    expect(describeChange(4, "restore")).toBe("earlier version restored");
  });
  it("names what differs, and nothing when nothing does", () => {
    expect(changedItems(content(), content())).toEqual([]);
    expect(changedItems(content(), content({ project_scope: "B", estimated_pricing: { ...intake.estimated_pricing, min_minor: 200, max_minor: 200 } }))).toEqual(["Project scope", "Price"]);
    expect(changedItems(content(), content({}, { introduction: "Hi" }, [{ id: "price" }]))).toEqual(["Proposal text", "Confirmation of price or timeline"]);
  });
});
