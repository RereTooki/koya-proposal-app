import type { Instrumentation } from "next";

/** Once, when a server starts. The work is imported only in Node.js, which can write files. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { logStartup } = await import("@/lib/startup");
  logStartup();
}

/** Errors nothing else caught. The route's pattern is logged, never the address that was asked for. */
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { log } = await import("@/lib/log");
  log("error", "request.unhandled_error", {
    route: context.routePath, routeType: context.routeType, errorName: error instanceof Error ? error.name : "unknown",
    digest: typeof error === "object" && error && "digest" in error ? String(error.digest) : undefined,
  });
};
