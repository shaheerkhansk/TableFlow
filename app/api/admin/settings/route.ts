import { ApiError, body, handle, json, staff, str } from "@/lib/http";
import { whatsappConfigured } from "@/lib/whatsapp";

export const GET = handle(async () => {
  const s = await staff(true);
  const data = await s.db(async (c) => ({
    restaurant: (await c.query("select name, currency, language, tax_bps, accepting_orders, whatsapp_to, theme, brand_color, logo_url, cover_url, address, phone, service_charge_bps from restaurants")).rows[0],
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
  if (!Number.isInteger(b.serviceBps) || b.serviceBps < 0 || b.serviceBps > 3000) throw new ApiError(400, "Service charge must be between 0 and 30%.");
  if (!["classic", "dark", "cafe"].includes(b.theme)) throw new ApiError(400, "Unknown theme.");
  if (!/^#[0-9a-fA-F]{6}$/.test(b.brandColor)) throw new ApiError(400, "Choose a brand color.");
  const picture = (v: unknown) => {
    const u = str(v, "Picture", 500, false);
    if (u && !/^(https:\/\/|\/api\/images\/|\/demo\/)/.test(u)) throw new ApiError(400, "Picture address must start with https://");
    return u || null;
  };
  await s.db((c) => c.query(`update restaurants set name=$1, tax_bps=$2, accepting_orders=$3, whatsapp_to=$4, service_charge_bps=$5,
      theme=$6, brand_color=$7, logo_url=$8, cover_url=$9, address=$10, phone=$11`,
    [str(b.name, "Name", 100), b.taxBps, b.acceptingOrders === true, phone || null, b.serviceBps, b.theme, b.brandColor,
     picture(b.logoUrl), picture(b.coverUrl), str(b.address, "Address", 200, false), str(b.phone, "Phone", 30, false)]));
  return json({ ok: true });
});
