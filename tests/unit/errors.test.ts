import { expect, it } from "vitest";
import { toAppError } from "@/lib/errors";

it("maps known database codes and keeps their detail", () => {
  const error = toAppError({ code: "P0001", message: "NOT_READY", details: "NO_CONFIRMED_PRICE" });
  expect(error.code).toBe("NOT_READY");
  expect(error.detail).toBe("NO_CONFIRMED_PRICE");
});

it.each([
  { code: "23505", message: 'duplicate key value violates "secret_table"' },
  { code: "P0001", message: "toString" },
])("does not expose internal text from $message", (input) => {
  const error = toAppError(input);
  expect(error.code).toBe("UNEXPECTED");
  expect(error.message).not.toContain(input.message);
});
