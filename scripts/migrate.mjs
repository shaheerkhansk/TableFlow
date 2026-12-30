// Applies SQL migrations once each and sets the runtime role's password.
import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
const { DATABASE_ADMIN_URL, APP_DB_PASSWORD } = process.env;
if (!DATABASE_ADMIN_URL || !APP_DB_PASSWORD) throw new Error("Set DATABASE_ADMIN_URL and APP_DB_PASSWORD");
const db = new pg.Client({ connectionString: DATABASE_ADMIN_URL });
await db.connect();
await db.query("create table if not exists public.tableflow_migrations (name text primary key)");
await db.query("alter table public.tableflow_migrations enable row level security");
for (const name of readdirSync("supabase/migrations").sort()) {
  const done = await db.query("select 1 from public.tableflow_migrations where name=$1", [name]);
  if (done.rowCount) { console.log("skip", name); continue; }
  await db.query("begin");
  await db.query(readFileSync(`supabase/migrations/${name}`, "utf8"));
  await db.query("insert into public.tableflow_migrations values ($1)", [name]);
  await db.query("commit");
  console.log("applied", name);
}
await db.query(`alter role tableflow_app password ${db.escapeLiteral(APP_DB_PASSWORD)}`);
await db.end();
