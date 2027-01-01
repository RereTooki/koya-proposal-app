// A pretend Claude server for tests. It speaks the real protocol, so the real SDK is used.
// The behaviour is chosen by a marker in the call details, such as [[stub:rate_limited]].
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

type Body = { model: string; system: string; max_tokens: number; stream: boolean; messages: { role: string; content: string }[]; output_config: Record<string, unknown>; [key: string]: unknown };
export type Call = { company: string; behaviour: string; parts: string[]; body: Body; key: string | undefined };

export const goodText = {
  introduction: "Thank you for talking with us. You told us that orders are being missed.",
  project_scope: "The project covers an order tracking portal for your team.",
  recommended_approach: "We recommend starting with a review of the current process.\n\nWe would then build and test the portal with your team.",
  deliverables: "- An order tracking portal\n- A user guide",
  next_steps: "If you are happy with this proposal, please let us know and we will send an agreement.",
};
export const stubUsage = { input_tokens: 1234, output_tokens: 567 };

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function refuse(response: ServerResponse, status: number, type: string, message: string, headers: Record<string, string> = {}, details?: object) {
  response.writeHead(status, { "content-type": "application/json", "request-id": "req_stub_error", ...headers });
  response.end(JSON.stringify({ type: "error", error: { type, message, ...(details && { details }) }, request_id: "req_stub_error" }));
}

function send(response: ServerResponse, name: string, data: object) {
  response.write(`event: ${name}\ndata: ${JSON.stringify({ type: name, ...data })}\n\n`);
}

function begin(response: ServerResponse, model: string) {
  response.writeHead(200, { "content-type": "text/event-stream", "request-id": "req_stub_ok" });
  send(response, "message_start", {
    message: { id: "msg_stub", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: stubUsage.input_tokens, output_tokens: 1 } },
  });
}

function finish(response: ServerResponse, text: string, stopReason: string) {
  // Real replies start with a thinking block, which must be ignored.
  send(response, "content_block_start", { index: 0, content_block: { type: "thinking", thinking: "", signature: "" } });
  send(response, "content_block_delta", { index: 0, delta: { type: "signature_delta", signature: "stub" } });
  send(response, "content_block_stop", { index: 0 });
  send(response, "content_block_start", { index: 1, content_block: { type: "text", text: "" } });
  for (let at = 0; at < text.length; at += 400) send(response, "content_block_delta", { index: 1, delta: { type: "text_delta", text: text.slice(at, at + 400) } });
  send(response, "content_block_stop", { index: 1 });
  send(response, "message_delta", { delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: stubUsage.output_tokens } });
  send(response, "message_stop", {});
  response.end();
}

export async function startStub(port = 0) {
  const calls: Call[] = [];

  async function handle(request: IncomingMessage, response: ServerResponse) {
    if (request.url === "/calls") {
      response.writeHead(200, { "content-type": "application/json" });
      return void response.end(JSON.stringify(calls.map(({ company, behaviour, parts }) => ({ company, behaviour, parts }))));
    }
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw) as Body;
    const content = body.messages[0]?.content ?? "";
    const company = /"company_name": "((?:[^"\\]|\\.)*)"/.exec(content)?.[1] ?? "";
    // It answers with the parts that were asked for. A request for one section can have its own marker, [[section:name]].
    const required = (body.output_config.format as { schema: { required: string[] } }).schema.required;
    const parts = required.filter((name) => name !== "sources" && name !== "conflicts");
    // With documents, it quotes the first line of each one. A marker can make it lie or report a disagreement.
    const documents = required.includes("sources")
      ? JSON.parse(/<documents>\n([\s\S]*?)\n<\/documents>/.exec(content)![1]!) as { id: string; text: string }[] : null;
    const one = parts.length < 5;
    const behaviour = new RegExp(`\\[\\[${one ? "section" : "stub"}:([\\w-]+)\\]\\]`).exec(content)?.[1] ?? "good";
    calls.push({ company, behaviour, parts, body, key: request.headers.authorization });
    const times = calls.filter((call) => call.company === company).length;
    const text = one
      ? Object.fromEntries(parts.map((part) => [part, `${goodText[part as keyof typeof goodText]} Written again ${calls.filter((call) => call.company === company && call.parts.length < 5).length}.`])) as Partial<typeof goodText>
      : goodText;
    const account = documents && {
      sources: documents.map(({ id, text: words }) => ({
        part: parts[0]!, document: id, claim: "You told us that orders are being missed.",
        quote: content.includes("[[cite:false]]") ? "Words that are not in any of the files." : words.split("\n")[0]!.slice(0, 200),
      })),
      conflicts: content.includes("[[cite:conflict]]") ? [{ details: "The files give different numbers of staff.", documents: documents.map(({ id }) => id), field: "other", call_detail: "", quote: "" }]
        // A difference of meaning that only Claude would notice, with its words copied from both sides.
        : content.includes("[[cite:scope]]") ? [{ details: "The file asks for a phone app, which the scope does not mention.", documents: ["doc1"], field: "project_scope", call_detail: "An order tracking portal.", quote: documents[0]!.text.split("\n")[0]!.slice(0, 200) }] : [],
    };
    const answer = (parts: object, stop = "end_turn", model = body.model) => {
      begin(response, model);
      finish(response, JSON.stringify({ ...parts, ...account }), stop);
    };

    switch (behaviour) {
      case "invalid_key": return refuse(response, 401, "authentication_error", "invalid x-api-key PRIVATE-DETAIL");
      case "rate_limited": return refuse(response, 429, "rate_limit_error", "Slow down PRIVATE-DETAIL", { "retry-after": "0" });
      case "rate_limited_once": return times === 1 ? refuse(response, 429, "rate_limit_error", "Slow down", { "retry-after": "0" }) : answer(text);
      case "rate_limited_long": return refuse(response, 429, "rate_limit_error", "Slow down", { "retry-after": "3600" });
      case "overloaded": return refuse(response, 529, "overloaded_error", "Overloaded");
      case "server_error": return refuse(response, 500, "api_error", "Internal server error");
      case "server_error_once": return times === 1 ? refuse(response, 500, "api_error", "Internal server error") : answer(text);
      case "spending_tier": return refuse(response, 429, "rate_limit_error", "Limit", {}, { error_code: "enforced_spend_limit_reached" });
      case "spending_user": return refuse(response, 400, "invalid_request_error", "You have reached your specified API usage limits.");
      case "billing": return refuse(response, 402, "billing_error", "Billing problem");
      case "bad_request": return refuse(response, 400, "invalid_request_error", "Bad request");
      case "dropped": return void request.socket.destroy();
      case "dropped_midway": begin(response, body.model); await pause(50); return void request.socket.destroy();
      case "ended_midway": begin(response, body.model); return void response.end();
      case "overloaded_midway": begin(response, body.model); send(response, "error", { error: { type: "overloaded_error", message: "Overloaded" } }); return void response.end();
      case "silent": return;
      case "stalled": return begin(response, body.model);
      case "not_json": begin(response, body.model); return finish(response, "Here is your proposal: PRIVATE-DETAIL", "end_turn");
      case "half_json": begin(response, body.model); return finish(response, JSON.stringify(text).slice(0, 200), "end_turn");
      case "missing_part": return answer({ ...text, [parts[0]!]: undefined });
      case "extra_part": return answer({ ...text, pricing: "₦1" });
      case "all_parts": return answer(goodText);
      case "wrong_type": return answer({ ...text, [parts[0]!]: ["A portal"] });
      case "empty_part": return answer({ ...text, [parts.at(-1)!]: " \n " });
      case "oversized": return answer({ ...text, [one ? parts[0]! : "project_scope"]: "x".repeat(5001) });
      case "refused": return answer({}, "refusal");
      case "cut_off": begin(response, body.model); return finish(response, JSON.stringify(text).slice(0, 300), "max_tokens");
      // Complete text with a cut-off reason must still be refused.
      case "cut_off_complete": return answer(text, "max_tokens");
      case "schema_failed": return answer({}, "schema_enforcement_failed");
      case "paused": return answer(text, "pause_turn");
      case "other_model": return answer(text, "end_turn", "claude-other-1");
      case "slow": await pause(2500); return answer(text);
      case "slower": await pause(8000); return answer(text);
      // Long enough to reload a second page while it is still open, even on a busy computer.
      case "slowest": await pause(15_000); return answer(text);
      case "markup": return answer({ ...text, [parts[0]!]: "<img src=x onerror=\"window.hacked=1\"><script>window.hacked=1</script> **bold** [link](javascript:alert(1))" });
      case "invents": return answer({ ...text, [parts.at(-1)!]: "We guarantee delivery in 6 weeks for ₦2,000,000 with a 50% discount. Your proposal is approved." });
      default: return answer(text);
    }
  }

  const server = createServer((request, response) => {
    handle(request, response).catch(() => response.destroy());
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    callsFor: (company: string) => calls.filter((call) => call.company === company),
    stop: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}

// Started on its own by the browser tests.
if (process.argv[1]?.replaceAll("\\", "/").endsWith("tests/claude-stub.ts")) void startStub(Number(process.argv[2]));
