// What a salesperson is told about a check of meaning. Every sentence is the app's own: the model only picks a decision
// and topics from a list, so it cannot put an invented client fact on the page. Safe to use in the browser.
import type { NarrativeField } from "@/lib/intake/quality";

export const decisions = ["accept", "clarify", "reject"] as const;
export type Decision = (typeof decisions)[number];

/** What a field may be missing. The model returns the name; the salesperson reads the words. */
export const topics = {
  problem: "what is going wrong for the client now",
  who_is_affected: "who is affected, such as customers, staff or patients",
  current_process: "how the work is done today",
  desired_outcome: "what the client wants to be different afterwards",
  services: "the services or work the client is asking for",
  features: "what the finished system or work should let people do",
  users: "who will use it",
  quantities: "how many, such as users, branches, pages or items",
  systems: "the systems, tools or platforms it must work with",
  boundaries: "what is included and what is not",
} as const;
export type Topic = keyof typeof topics;
export const topicNames = Object.keys(topics) as [Topic, ...Topic[]];

export type FieldScreening = { decision: Decision; /** The model's own short note. Stored for the record and never shown. */ reason: string; /** Words found in the field itself. */ evidence: string[]; suggestions: Topic[] };
export type FieldScreenings = Partial<Record<NarrativeField, FieldScreening>>;
export type Advice = { field: NarrativeField; decision: "clarify" | "reject"; message: string; evidence: string | null; suggestions: string[] };

const messages: Record<"clarify" | "reject", Record<NarrativeField, string>> = {
  reject: {
    client_needs_summary: "These details do not appear to describe a clear business requirement. Please explain the client's problem and what they need.",
    project_scope: "These details do not appear to describe clear project work. Please explain what the client wants done.",
    goals_and_objectives: "These goals do not appear to make sense. Please describe what the client wants to achieve, or leave this blank.",
    recommended_services: "These services do not appear to make sense. Please describe them, or leave this blank.",
  },
  clarify: {
    client_needs_summary: "The client's need is understandable, but more detail is needed before a proposal can be prepared.",
    project_scope: "The project scope is understandable, but more detail is needed before a proposal can be prepared.",
    goals_and_objectives: "The goals are understandable, but more detail is needed. Add to them, or leave this blank.",
    recommended_services: "The services are understandable, but more detail is needed. Add to them, or leave this blank.",
  },
};

const order: NarrativeField[] = ["client_needs_summary", "project_scope", "goals_and_objectives", "recommended_services"];

/** What to put right, field by field. Empty when everything was accepted. */
export function adviceFrom(fields: FieldScreenings | null): Advice[] {
  return order.flatMap((field): Advice[] => {
    const found = fields?.[field];
    if (!found || found.decision === "accept") return [];
    return [{ field, decision: found.decision, message: messages[found.decision][field], evidence: found.evidence[0] ?? null,
      suggestions: found.suggestions.filter((topic) => Object.hasOwn(topics, topic)).map((topic) => topics[topic]) }];
  });
}
