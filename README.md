# TableFlow

QR table ordering for restaurants. Next.js 16, Supabase PostgreSQL and Supabase Auth. Demo: The Demo Bistro, PKR, English.

## Go live
1. Create a Supabase project. Under Authentication, turn **off** "Allow new users to sign up".
2. `cp .env.example .env.local` and fill it in (Connect button for database strings, API settings for keys).
3. `npm install`
4. `npm run db:migrate`
5. Create the demo restaurant and your login:
   `OWNER_PASSWORD='choose-a-strong-one' npm run create:restaurant -- --name "The Demo Bistro" --email you@example.com --demo`
6. `npm run dev`, open http://localhost:3000/admin.
7. Deploy to Vercel. Add every variable in `.env.example` except `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_ADMIN_URL` and `APP_DB_PASSWORD`.
   Set `APP_URL` to the live https address **before printing QR codes**.

Another restaurant: run step 5 with a different name and email, without `--demo`, then add its menu and tables in the admin.

## How it is protected
- All tables are in the `tableflow` schema, which Supabase's public Data API does not expose.
- The app connects as `tableflow_app`, then switches to a restricted role per request. Row level security limits staff to their own restaurant.
- Guests can only call functions that read one table's menu, place an order, and read an order by its secret link.
- Prices, names, tax and totals are calculated inside the database. Orders keep name and price snapshots.
- One table can place at most 10 orders in 10 minutes. Anyone with a table's link can order, so use "New code" if a link is abused; staff accept or reject every order.

## Roles
`owner` and `manager` can do everything; `staff` handles orders and views tables. There is no staff invite screen yet:
create the login in Supabase, then insert a row in `tableflow.users`.

## WhatsApp (off by default)
Needs a Meta app with WhatsApp Cloud API, a permanent access token, a phone number ID and an approved template with
three body variables (order number, table, total). Set the `WHATSAPP_*` variables, enter the alert number in Settings,
and point Meta's webhook to `/api/whatsapp/webhook`, subscribed to `messages`.

## Not included yet
Online card/wallet payment, subscription billing (status is stored and enforced; change it in the database, and note a new
restaurant's trial ends after 30 days), self-service restaurant sign-up, password reset screen.

Extend the demo subscription:
`update tableflow.subscriptions set status='active', current_period_end = now() + interval '1 year';`

## Testing
`test/` holds a local harness that uses a **stand-in** for Supabase Auth. Never deploy it.
It expects PostgreSQL 16 on port 5433 (superuser password `adminpw`), a database role `owner` / `ownerpw`,
the `.env.local` values pointing at them, Python Playwright and Google Chrome.
Then: `npm run build && bash test/reset.sh && bash test/start.sh && python3 test/e2e.py`
