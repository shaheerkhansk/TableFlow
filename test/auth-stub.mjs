// TEST ONLY. A minimal stand-in for Supabase Auth so the app can be exercised offline.
// Never deploy this: in production NEXT_PUBLIC_SUPABASE_URL points at your Supabase project.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import pg from "pg";
const db = new pg.Pool({ connectionString: process.env.DATABASE_ADMIN_URL });
db.on("error", () => {}); // survive database resets
const sessions = new Map();
const user = (u) => ({ id: u.id, email: u.email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  let raw = ""; for await (const c of req) raw += c;
  const body = raw ? JSON.parse(raw) : {};
  const send = (s, o) => { res.writeHead(s, { "content-type": "application/json" }); res.end(o ? JSON.stringify(o) : ""); };
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  if (url.pathname === "/auth/v1/admin/users" && req.method === "POST") {
    const r = await db.query("insert into auth.users (email,password_hash) values ($1, crypt($2, gen_salt('bf'))) returning id,email", [body.email, body.password]);
    return send(200, user(r.rows[0]));
  }
  if (url.pathname === "/auth/v1/token") {
    const r = await db.query("select id,email from auth.users where email=$1 and password_hash=crypt($2,password_hash)", [body.email, body.password]);
    if (!r.rowCount) return send(400, { code: "invalid_credentials", msg: "Invalid login credentials" });
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const access = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: r.rows[0].id, exp })}.${randomBytes(32).toString("base64url")}`;
    sessions.set(access, r.rows[0]);
    return send(200, { access_token: access, refresh_token: randomBytes(16).toString("hex"), token_type: "bearer", expires_in: 3600, expires_at: exp, user: user(r.rows[0]) });
  }
  if (url.pathname === "/auth/v1/user") return sessions.has(token) ? send(200, user(sessions.get(token))) : send(401, { msg: "invalid token" });
  if (url.pathname === "/auth/v1/logout") { sessions.delete(token); return send(204); }
  send(404, { msg: "not implemented" });
}).listen(54321, "127.0.0.1");
