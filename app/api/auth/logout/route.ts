import { handle, json } from "@/lib/http";
import { supabaseServer } from "@/lib/supabase";

export const POST = handle(async () => {
  await (await supabaseServer()).auth.signOut({ scope: "local" });
  return json({ ok: true });
});
