import { describe, expect, it } from "vitest";
import { dashboardHref, ownStatuses, readQuery } from "@/lib/dashboard";

describe("dashboard address", () => {
  it("cleans the search and ignores anything unexpected", () => {
    expect(readQuery({}, ownStatuses)).toEqual({ search: "", status: null, page: 1 });
    expect(readQuery({ q: "  Acme \t\n  Ltd\u0000 ", status: "draft", page: "3" }, ownStatuses)).toEqual({ search: "Acme Ltd", status: "draft", page: 3 });
    expect(readQuery({ q: ["first", "second"], status: "pending", page: "-1" }, ownStatuses)).toEqual({ search: "first", status: null, page: 1 });
    for (const page of ["0", "1.5", "abc", "99999999999"]) expect(readQuery({ page }, ownStatuses).page).toBe(1);
    expect(readQuery({ q: "x".repeat(500) }, ownStatuses).search).toHaveLength(100);
  });
  it("builds addresses that keep the search, and starts a new one at page 1", () => {
    expect(dashboardHref({})).toBe("/dashboard");
    expect(dashboardHref({ search: "A&B #1", status: "draft" })).toBe("/dashboard?q=A%26B+%231&status=draft");
    expect(dashboardHref({ search: "", status: null, page: 2 })).toBe("/dashboard?page=2");
    expect(dashboardHref({ page: 1 })).toBe("/dashboard");
  });
});
