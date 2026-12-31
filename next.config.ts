import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
];

// Client links. No address is passed on, and the page may only run its own script and show its own PDF.
const clientLinkHeaders = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Content-Security-Policy", value: "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  turbopack: { root: import.meta.dirname },
  // The PDF font is read from disk at run time, so it has to be packaged with these routes.
  outputFileTracingIncludes: { "/proposals/**": ["./src/assets/fonts/*.ttf"] },
  async headers() {
    // The last match wins where both set the same header.
    return [{ source: "/:path*", headers: securityHeaders }, { source: "/d/:path*", headers: clientLinkHeaders }];
  },
};

export default nextConfig;
