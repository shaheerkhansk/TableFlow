-- TEST ONLY. Stands in for the auth schema that Supabase already provides.
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique not null, password_hash text not null, email_confirmed_at timestamptz default now());
create extension pgcrypto;
