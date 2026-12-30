import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: (process.env.APP_URL ?? "").startsWith("https:") },
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => { for (const c of list) store.set(c.name, c.value, c.options); },
    },
  });
}
