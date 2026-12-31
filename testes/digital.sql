select left(x, 3) as tipo, md5(string_agg(x, E'\n' order by x collate "C")) as digital, count(*) as partes from (
  select 'col ' || table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable || ' ' || coalesce(column_default, '') || ' ' || coalesce(numeric_precision::text, '') || ',' || coalesce(numeric_scale::text, '') || ' ' || is_identity as x from information_schema.columns where table_schema = 'estoque'
  union all select 'con ' || conrelid::regclass || ' ' || pg_get_constraintdef(oid) from pg_constraint where connamespace = 'estoque'::regnamespace and contype <> 'n'
  union all select 'idx ' || indexdef from pg_indexes where schemaname = 'estoque'
  union all select 'fun ' || proname || md5(prosrc) from pg_proc where pronamespace = 'estoque'::regnamespace and proname in ('confere_saldo', 'movimento_fixo')
  union all select 'trg ' || tgrelid::regclass || ' ' || pg_get_triggerdef(oid) from pg_trigger where not tgisinternal and tgrelid::regclass::text like 'estoque.%'
  union all select 'rls ' || relname || relrowsecurity::text from pg_class where relnamespace = 'estoque'::regnamespace and relkind = 'r') t group by 1 order by 1
