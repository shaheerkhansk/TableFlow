import QRCode from "qrcode";
import { ApiError, handle, staff, uuid } from "@/lib/http";

export const GET = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const s = await staff();
  const id = uuid((await params).id);
  const t = await s.db(async (c) => (await c.query("select label, qr_token from dining_tables where id=$1", [id])).rows[0]);
  if (!t) throw new ApiError(404, "Table not found.");
  const q = new URL(req.url).searchParams;
  const url = `${(process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "")}/t/${t.qr_token}`;
  const svg = q.get("format") === "svg";
  const data = svg ? await QRCode.toString(url, { type: "svg", margin: 2 }) : new Uint8Array(await QRCode.toBuffer(url, { width: 1200, margin: 2 }));
  const name = `${t.label.replace(/[^a-z0-9]+/gi, "-")}-qr.${svg ? "svg" : "png"}`;
  return new Response(data, { headers: { "Content-Type": svg ? "image/svg+xml" : "image/png", "Cache-Control": "no-store",
    ...(q.has("download") ? { "Content-Disposition": `attachment; filename="${name}"` } : {}) } });
});
