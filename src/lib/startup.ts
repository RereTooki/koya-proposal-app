import { log } from "@/lib/log";

/** One line when a server starts. It says which features have settings, never what the settings are. */
export function logStartup(env: Record<string, string | undefined> = process.env) {
  log("info", "app.started", {
    node: process.versions.node,
    mode: env.VERCEL_ENV ?? env.NODE_ENV,
    claudeConfigured: Boolean(env.ANTHROPIC_API_KEY && env.ANTHROPIC_MODEL),
    emailConfigured: Boolean(env.RESEND_API_KEY && env.EMAIL_FROM && env.EMAIL_DOMAIN_VERIFIED === "true"),
    cronConfigured: Boolean(env.CRON_SECRET),
  });
}
