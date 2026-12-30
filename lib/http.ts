import "server-only";
import { NextResponse } from "next/server";
import type pg from "pg";
import { supabaseServer } from "./supabase";
import { withRole } from "./db";

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

const known: Record<string, [number, string]> = {
  TF_TABLE_NOT_FOUND: [404, "This table's QR code is no longer valid. Please ask a member of staff."],
  TF_CLOSED: [409, "The restaurant isn't taking online orders right now."],
  TF_TOO_MANY: [429, "Too many orders from this table. Please ask a member of staff."],
  TF_ITEM_UNAVAILABLE: [409, "An item in your cart is no longer available."],
  TF_PRICE_CHANGED: [409, "Prices have changed. Please check your total and order again."],
  TF_BAD_REQUEST: [400, "Invalid order."],
  TF_TABLE_MISSING: [404, "Table not found."],
  TF_BILL_MISSING: [404, "Bill not found, or already voided."],
  TF_BAD_DISCOUNT: [400, "The discount can't be more than the subtotal."],
  TF_DISCOUNT_ROLE: [403, "Only an owner or manager can do that."],
  TF_NOTHING_TO_BILL: [409, "This table has nothing left to pay."],
  TF_PENDING_ORDERS: [409, "Accept or reject the table's pending order first."],
  TF_BILL_CHANGED: [409, "The bill changed. Check the new total and try again."],
  TF_BAD_TRANSITION: [409, "This order has already moved on. Refresh and try again."],
};

export function handle<C>(fn: (req: Request, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C) => {
    try {
      if (req.method !== "GET") assertSameOrigin(req);
      return await fn(req, ctx);
    } catch (e: any) {
      if (e instanceof ApiError) return NextResponse.json({ error: e.message }, { status: e.status });
      const k = known[e?.message];
      if (k) return NextResponse.json({ error: k[1], code: e.message }, { status: k[0] });
      if (e?.code === "23505") return NextResponse.json({ error: "That name is already in use." }, { status: 409 });
      if (e?.code === "23503") return NextResponse.json({ error: "This is still in use, or refers to something that doesn't exist." }, { status: 409 });
      if (e?.code === "42501") return NextResponse.json({ error: "You don't have permission to do that." }, { status: 403 });
      if (["23514", "22P02", "23502"].includes(e?.code)) return NextResponse.json({ error: "Invalid value." }, { status: 400 });
      console.error(e);
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
    }
  };
}

/** Blocks cross-site form posts and fetches. */
function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return; // non-browser clients carry no ambient cookies
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (new URL(origin).host !== host) throw new ApiError(403, "Cross-site request blocked.");
}

export async function body(req: Request, max = 20_000): Promise<Record<string, any>> {
  const text = await req.text();
  if (text.length > max) throw new ApiError(413, "Request is too large.");
  try {
    const v = JSON.parse(text);
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {}
  throw new ApiError(400, "Invalid request.");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function uuid(v: unknown): string {
  if (typeof v !== "string" || !UUID.test(v)) throw new ApiError(400, "Invalid id.");
  return v;
}
export function str(v: unknown, label: string, max: number, required = true): string {
  const s = typeof v === "string" ? v.trim() : "";
  if ((required && !s) || s.length > max) throw new ApiError(400, `${label} ${s ? "is too long" : "is required"}.`);
  return s;
}

export type Staff = { userId: string; role: "owner" | "manager" | "staff"; db: <T>(fn: (c: pg.PoolClient) => Promise<T>) => Promise<T> };

/** Verifies the Supabase session with the auth server, then requires restaurant membership. */
export async function staff(manage = false): Promise<Staff> {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new ApiError(401, "Please sign in.");
  const userId = data.user.id;
  const db: Staff["db"] = (fn) => withRole("tableflow_staff", userId, fn);
  const row = await db(async (c) => (await c.query("select role from users where id=$1", [userId])).rows[0]);
  if (!row) throw new ApiError(403, "This account isn't linked to a restaurant.");
  if (manage && row.role === "staff") throw new ApiError(403, "Only an owner or manager can do that.");
  return { userId, role: row.role, db };
}
export const json = NextResponse.json;
