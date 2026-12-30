import { createHmac, timingSafeEqual } from "node:crypto";
import { asServer } from "@/lib/db";

// Meta's subscription check.
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (token && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token) return new Response(q.get("hub.challenge"));
  return new Response("Forbidden", { status: 403 });
}

// Delivery status updates, accepted only with a valid Meta signature.
export async function POST(req: Request) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  const raw = await req.text();
  const given = Buffer.from(req.headers.get("x-hub-signature-256") ?? "");
  const want = Buffer.from("sha256=" + createHmac("sha256", secret ?? "").update(raw).digest("hex"));
  if (!secret || given.length !== want.length || !timingSafeEqual(given, want)) return new Response("Forbidden", { status: 403 });
  const data = JSON.parse(raw);
  const statuses = (data.entry ?? []).flatMap((e: any) => e.changes ?? []).flatMap((c: any) => c.value?.statuses ?? []);
  for (const s of statuses) await asServer((c) => c.query("select whatsapp_delivery_update($1,$2)", [s.id, s.status]));
  return new Response("ok");
}
