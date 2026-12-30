# TEST ONLY: restarts the local database, auth stand-in and built app.
cd "$(dirname "$0")/.."
su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /tmp/tfpg/data -o '-p 5433 -k /tmp/tfpg' -l /tmp/tfpg/log start" >/dev/null
sleep 2
DATABASE_ADMIN_URL=postgresql://owner:ownerpw@127.0.0.1:5433/tf setsid nohup node test/auth-stub.mjs >/tmp/auth.log 2>&1 &
NEXT_TELEMETRY_DISABLED=1 setsid nohup npx next start -p 3000 >/tmp/next.log 2>&1 &
sleep 5
