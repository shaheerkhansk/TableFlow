import { ApiError, body, handle, json, str } from "@/lib/http";
import { supabaseServer } from "@/lib/supabase";
import { withRole } from "@/lib/db";

export const POST = handle(async (req) => {
  const b = await body(req, 2000);
  const email = str(b.email, "Email", 200);
  if (typeof b.password !== "string" || !b.password || b.password.length > 200) throw new ApiError(400, "Password is required.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: b.password });
  if (error) throw new ApiError(error.status === 429 ? 429 : 401, error.status === 429 ? "Too many attempts. Wait a minute." : "Wrong email or password.");
  const account = await withRole("tableflow_staff", data.user.id, async (c) => (await c.query("select my_account() a")).rows[0].a);
  return json({ ok: true, home: account.platformAdmin && !account.restaurant ? "/super" : "/admin" });
});
