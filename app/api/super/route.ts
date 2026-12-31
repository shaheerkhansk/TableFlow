import { createClient } from "@supabase/supabase-js";
import { ApiError, body, handle, json, platform, str } from "@/lib/http";

export const GET = handle(async () => {
  const s = await platform();
  const data = await s.db(async (c) => (await c.query("select platform_overview() d")).rows[0].d);
  return json(data, { headers: { "Cache-Control": "no-store" } });
});

// New restaurant. If a secret service key is configured, the owner's login is created too.
export const POST = handle(async (req) => {
  const s = await platform();
  const b = await body(req);
  const name = str(b.name, "Restaurant name", 100);
  const email = str(b.email, "Owner email", 200);
  if (!Number.isInteger(b.tables) || b.tables < 0 || b.tables > 100) throw new ApiError(400, "Tables must be between 0 and 100.");
  if (!Number.isSafeInteger(b.feeMinor) || b.feeMinor < 0) throw new ApiError(400, "Enter a valid monthly fee.");
  const create = () => s.db((c) => c.query("select platform_create_restaurant($1,$2,$3,$4)", [name, email, b.tables, b.feeMinor]));
  try {
    await create();
  } catch (e: any) {
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (e?.message !== "TF_NO_LOGIN" || !key || !b.password) throw e;
    if (typeof b.password !== "string" || b.password.length < 10 || b.password.length > 200) throw new ApiError(400, "Password must be at least 10 characters.");
    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false } });
    const { data, error } = await admin.auth.admin.createUser({ email, password: b.password, email_confirm: true });
    if (error) throw new ApiError(409, error.message);
    try { await create(); } catch (again) { await admin.auth.admin.deleteUser(data.user.id); throw again; }
  }
  return json({ ok: true, canCreateLogins: !!process.env.SUPABASE_SERVICE_ROLE_KEY }, { status: 201 });
});
