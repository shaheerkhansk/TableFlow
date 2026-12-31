import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Refreshes the admin session cookie and keeps signed-out visitors off admin pages.
// Authorisation itself is enforced again by every admin API and by the database.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: (process.env.APP_URL ?? "").startsWith("https:") },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach((c) => request.cookies.set(c.name, c.value));
        response = NextResponse.next({ request });
        list.forEach((c) => response.cookies.set(c.name, c.value, c.options));
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  if ((path.startsWith("/admin") || path.startsWith("/super")) && path !== "/admin/login" && !data.user)
    return NextResponse.redirect(new URL("/admin/login", request.url));
  return response;
}
export const config = { matcher: ["/admin/:path*", "/api/admin/:path*", "/super/:path*", "/api/super/:path*", "/api/account"] };
