import { after } from "next/server";
import { asGuest } from "@/lib/db";
import { ApiError, body, handle, json, str, uuid } from "@/lib/http";
import { notifyNewOrder } from "@/lib/whatsapp";

export const POST = handle(async (req) => {
  const b = await body(req);
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 50) throw new ApiError(400, "Your cart is empty or too large.");
  // Only ids, quantities and notes are forwarded. Any price the browser sends is dropped here.
  const items = b.items.map((i: any) => {
    if (!Number.isInteger(i?.quantity) || i.quantity < 1 || i.quantity > 50) throw new ApiError(400, "Quantity must be between 1 and 50.");
    return { itemId: uuid(i.itemId), quantity: i.quantity, note: str(i.note, "Instruction", 200, false) };
  });
  if (!Number.isSafeInteger(b.expectedTotalMinor)) throw new ApiError(400, "Invalid order.");
  const args = [str(b.token, "Table", 64), uuid(b.requestId), JSON.stringify(items), str(b.note, "Note", 300, false), b.expectedTotalMinor];
  const { orderId, ...result } = await asGuest(async (c) => (await c.query("select place_order($1,$2,$3,$4,$5) r", args)).rows[0].r);
  if (orderId) after(() => notifyNewOrder(orderId));
  return json(result, { status: result.duplicate ? 200 : 201 });
});
