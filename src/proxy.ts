import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { ConfigurationError, publicEnv } from "@/lib/env";
import { log } from "@/lib/log";

/** Refreshes the session cookie and sends signed-out visitors to sign in. Not the security boundary. */
export async function proxy(request: NextRequest) {
  let env;
  try {
    env = publicEnv();
  } catch (error) {
    if (!(error instanceof ConfigurationError)) throw error;
    log("error", "app.not_configured", { code: "not_configured", missing: error.variables });
    return new NextResponse("This application is not configured yet. The server log names the missing settings.", { status: 503 });
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(items) {
        for (const { name, value } of items) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of items) response.cookies.set(name, value, options);
      },
    },
  });

  const { data, error } = await supabase.auth.getUser();
  const { pathname, search } = request.nextUrl;
  // Redirecting a save, or clearing its cookies, would reload the page and lose the form.
  // Every action checks the user itself.
  // The generation address also checks the user itself, and answers with a message, not a page.
  const isAction = (request.method === "POST" && request.headers.has("next-action")) || /^\/proposals\/[^/]+\/generate$/.test(pathname);
  const unavailable = error?.name === "AuthRetryableFetchError";
  if (!data.user && isAction) return NextResponse.next({ request });
  if (!data.user && !unavailable && pathname !== "/login") {
    const login = new URL("/login", request.url);
    if (pathname !== "/") login.searchParams.set("next", pathname + search);
    const redirect = NextResponse.redirect(login);
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  }
  return response;
}

export const config = {
  matcher: ["/((?!api/|d$|d/|_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
