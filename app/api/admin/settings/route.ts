import { ApiError, body, handle, json, staff, str } from "@/lib/http";
import { whatsappConfigured } from "@/lib/whatsapp";

export const GET = handle(async () => {
  const s = await staff(true);
  const data = await s.db(async (c) => ({
    restaurant: (await c.query("select name, currency, language, tax_bps, accepting_orders, whatsapp_to from restaurants")).rows[0],
    subscription: (await c.query("select plan, status, current_period_end from subscriptions")).rows[0],
  }));
  return json({ ...data, whatsappConfigured: whatsappConfigured() });
});

export const PUT = handle(async (req) => {
  const s = await staff(true);
  const b = await body(req);
  if (!Number.isInteger(b.taxBps) || b.taxBps < 0 || b.taxBps > 5000) throw new ApiError(400, "Tax must be between 0 and 50%.");
  const phone = str(b.whatsappTo, "WhatsApp number", 20, false).replace(/[\s+\-()]/g, "");
  if (phone && !/^\d{8,15}$/.test(phone)) throw new ApiError(400, "Enter the WhatsApp number with country code, e.g. 923001234567.");
  await s.db((c) => c.query("update restaurants set name=$1, tax_bps=$2, accepting_orders=$3, whatsapp_to=$4", [str(b.name, "Name", 100), b.taxBps, b.acceptingOrders === true, phone || null]));
  return json({ ok: true });
});
