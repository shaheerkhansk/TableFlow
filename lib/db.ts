import pg from "pg";

const g = globalThis as unknown as { tfPool?: pg.Pool };
function pool() {
  if (!g.tfPool) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
    g.tfPool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 8 });
  }
  return g.tfPool;
}

/** Run queries in one transaction as a restricted role. userId drives row level security. */
export async function withRole<T>(role: "tableflow_guest" | "tableflow_staff" | null, userId: string | null, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query("begin");
    if (role) await c.query(`set local role ${role}`);
    await c.query("set local search_path = tableflow");
    await c.query("select set_config('tableflow.user_id', $1, true)", [userId ?? ""]);
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
export const asGuest = <T>(fn: (c: pg.PoolClient) => Promise<T>) => withRole("tableflow_guest", null, fn);
export const asServer = <T>(fn: (c: pg.PoolClient) => Promise<T>) => withRole(null, null, fn);
