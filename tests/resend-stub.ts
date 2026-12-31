// A pretend Resend server on this computer. It keeps idempotency keys the way Resend does.
// The subject chooses what happens: [[mail:reject]], [[mail:quota]], [[mail:error]] or [[mail:drop]]
// (the email is taken but the reply is lost, once). Run as a script, GET /calls shows what arrived.
import { createServer } from "node:http";

export type Call = { key: string; raw: string; body: { from: string; to: string[]; reply_to?: string; subject: string; text: string; html: string; attachments?: { filename: string; content: string; content_type?: string }[]; tags: { name: string; value: string }[] } };

export async function startResendStub(port: number) {
  const calls: Call[] = [];
  const emails = new Map<string, { id: string; raw: string }>();
  const dropped = new Set<string>();
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const reply = (status: number, body: object) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(body)); };
      if (request.method === "GET") return reply(200, calls);
      const raw = Buffer.concat(chunks).toString("utf8");
      const body = JSON.parse(raw) as Call["body"];
      const key = String(request.headers["idempotency-key"] ?? "");
      calls.push({ key, raw, body });
      const marker = /\[\[mail:(\w+)\]\]/.exec(body.subject)?.[1];
      const refuse = (status: number, name: string) => reply(status, { name, statusCode: status, message: `pretend refusal quoting ${body.to[0]}` });
      if (marker === "reject") return refuse(422, "validation_error");
      if (marker === "quota") return refuse(429, "daily_quota_exceeded");
      if (marker === "error") return refuse(500, "application_error");
      const known = emails.get(key);
      if (known && known.raw !== raw) return refuse(409, "invalid_idempotent_request");
      const email = known ?? { id: `stub_${emails.size + 1}_${Date.now()}`, raw };
      emails.set(key, email);
      if (marker === "drop" && !dropped.has(key)) { dropped.add(key); return request.socket.destroy(); }
      return reply(200, { id: email.id });
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  return { url: `http://127.0.0.1:${address.port}`, calls, emails, close: () => new Promise((resolve) => server.close(resolve)) };
}

if (process.argv[1]?.endsWith("resend-stub.ts")) await startResendStub(Number(process.argv[2]));
