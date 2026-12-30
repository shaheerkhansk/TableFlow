# TEST ONLY: fresh local database with two restaurants.
set -e
cd "$(dirname "$0")/.."
export PGPASSWORD=adminpw
P="psql -h 127.0.0.1 -p 5433 -U postgres -q"
$P -c "drop database if exists tf with (force)" -c "create database tf owner owner"
$P -d tf -f test/local-auth-schema.sql -c "grant usage on schema auth to owner; grant all on auth.users to owner; grant create on schema public to owner"
npm run -s db:migrate
OWNER_PASSWORD='Demo-bistro-test-1' npm run -s create:restaurant -- --name "The Demo Bistro" --email owner@demobistro.test --demo
OWNER_PASSWORD='Other-place-test-1' npm run -s create:restaurant -- --name "Other Cafe" --email owner@other.test --demo
