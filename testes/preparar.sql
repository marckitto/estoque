-- Imita o que o Supabase já traz pronto, para o banco local de teste.
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema if not exists extensions;
create extension if not exists pgcrypto schema extensions;
