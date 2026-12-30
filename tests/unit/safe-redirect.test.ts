import { expect, it } from "vitest";
import { safeRedirectPath } from "@/lib/safe-redirect";

it("keeps paths inside the app", () => {
  expect(safeRedirectPath("/proposals/1?tab=history")).toBe("/proposals/1?tab=history");
});

it.each(["https://evil.example", "//evil.example", "/\\evil.example", "/x/..//evil.example", "javascript:alert(1)", "", undefined, ["/a"]])(
  "replaces %s with the dashboard",
  (value) => expect(safeRedirectPath(value)).toBe("/dashboard"),
);
