/**
 * The address of a client link. The token comes after "#", which browsers never send to a server,
 * so it cannot appear in a request log. The page at /d sends it in the body of a request instead.
 */
export const clientLinkPath = (token: string) => `/d/#${token}`;

export const isLinkToken = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
