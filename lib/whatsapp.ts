import "server-only";
import { asServer } from "./db";
import { money } from "./money";

export const whatsappConfigured = () =>
  !!(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_TEMPLATE_NAME);

/**
 * Sends a new-order alert to the restaurant with an approved template that has
 * three body variables: order number, table, total. "accepted" means Meta took the
 * request; delivery is only recorded when Meta's webhook reports it.
 */
export async function notifyNewOrder(orderId: string) {
  if (!whatsappConfigured()) return;
  try {
    const p = await asServer(async (c) => (await c.query("select whatsapp_payload($1) p", [orderId])).rows[0].p);
    if (!p?.to) return;
    const res = await fetch(`https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || "v23.0"}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp", to: p.to, type: "template",
        template: {
          name: process.env.WHATSAPP_TEMPLATE_NAME, language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "en" },
          components: [{ type: "body", parameters: [`#${p.orderNumber}`, p.table, money(p.total, p.currency)].map((text) => ({ type: "text", text })) }],
        },
      }),
    });
    const out: any = await res.json().catch(() => ({}));
    const id = out?.messages?.[0]?.id ?? null;
    if (!res.ok) console.error("WhatsApp send failed", res.status, out?.error?.message);
    await asServer((c) => c.query("select set_whatsapp_status($1,$2,$3)", [orderId, res.ok && id ? "accepted" : "failed", id]));
  } catch (e) {
    console.error("WhatsApp send failed", e);
    await asServer((c) => c.query("select set_whatsapp_status($1,'failed',null)", [orderId])).catch(() => {});
  }
}
