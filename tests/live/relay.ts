// Passes requests from the app to the real Claude and keeps a second record of what was sent and used.
// It never writes headers, so the key is not stored. It refuses to go past the spending and call limits.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";

const port = Number(process.argv[2]);
const ledger = process.env.LIVE_LEDGER!;
const MAX_CALLS = 8;
const MAX_MICROS = 2_000_000;
const entries = () => (existsSync(ledger) ? readFileSync(ledger, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);
let busy = false;

createServer(async (request, response) => {
  if (request.method === "GET") return void response.end("ok");
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const sent = Buffer.concat(chunks).toString("utf8");
  const before = entries();
  const unknown = before.some((entry) => entry.status === 200 && entry.output === undefined);
  const spent = before.reduce((sum, entry) => sum + (entry.input ?? 0) * 2 + (entry.output ?? 0) * 10, 0);
  // 150,000 is more than one call of this app can cost.
  if (busy || unknown || before.length >= MAX_CALLS || spent + 150_000 > MAX_MICROS) {
    response.writeHead(400, { "content-type": "application/json" });
    return void response.end('{"type":"error","error":{"type":"invalid_request_error","message":"stopped by the test guard"}}');
  }
  busy = true;
  const headers: Record<string, string> = { "accept-encoding": "identity" };
  for (const name of ["x-api-key", "authorization", "anthropic-version", "anthropic-beta", "content-type", "user-agent"]) {
    const value = request.headers[name];
    if (typeof value === "string") headers[name] = value;
  }
  let received = "";
  const record: Record<string, unknown> = { at: new Date().toISOString(), sent: JSON.parse(sent) };
  try {
    const upstream = await fetch(`https://api.anthropic.com${request.url}`, { method: "POST", headers, body: sent });
    record.status = upstream.status;
    record.requestId = upstream.headers.get("request-id");
    response.writeHead(upstream.status, {
      "content-type": upstream.headers.get("content-type") ?? "application/json", "request-id": upstream.headers.get("request-id") ?? "",
    });
    const reader = upstream.body!.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      received += Buffer.from(part.value).toString("utf8");
      response.write(part.value);
    }
    for (const line of received.split("\n")) {
      if (!line.startsWith("data: ")) continue;
      const event = JSON.parse(line.slice(6));
      if (event.type === "message_start") Object.assign(record, { model: event.message.model, input: event.message.usage.input_tokens });
      if (event.type === "message_delta") Object.assign(record, { output: event.usage.output_tokens, stop: event.delta.stop_reason });
    }
    response.end();
  } catch {
    record.status ??= 0;
    response.destroy();
  } finally {
    appendFileSync(ledger, `${JSON.stringify(record)}\n`);
    busy = false;
  }
}).listen(port, "127.0.0.1");
