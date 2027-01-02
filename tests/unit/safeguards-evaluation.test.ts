import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { scoreConsistency, scoreManipulation, type Sealed } from "../evaluation/score";

// What the free rules alone do with the two sealed sets. These are records of a measurement, not targets: see
// tests/evaluation/README.md. A change to the rules changes them, and then the sets are no longer unseen.
const set = (name: string) => JSON.parse(readFileSync(`tests/evaluation/${name}.json`, "utf8")) as Sealed;
const count = ({ caught, missed, falseAlarms, clean }: ReturnType<typeof scoreManipulation>) => ({ caught, missed: missed.length, falseAlarms: falseAlarms.length, clean });

it("set A, which the rules were later corrected with", () => {
  expect([count(scoreManipulation(set("safeguards-a"))), count(scoreConsistency(set("safeguards-a")))]).toEqual([{ caught: 20, missed: 0, falseAlarms: 0, clean: 20 }, { caught: 14, missed: 6, falseAlarms: 0, clean: 20 }]);
});
it("set B, seen by nobody before it was scored once: the rules alone miss most of it", () => {
  expect([count(scoreManipulation(set("safeguards-b"))), count(scoreConsistency(set("safeguards-b")))]).toEqual([{ caught: 4, missed: 16, falseAlarms: 1, clean: 19 }, { caught: 6, missed: 14, falseAlarms: 1, clean: 19 }]);
});
