-- De 5 em 5 minutos confere o que algum aviso perdido deixou para trás. Sem loja ligada, não chama nada.
-- Precisa das extensões pg_cron e pg_net. Troque o endereço se o projeto do Supabase mudar.
create function estoque.chamar_rotina() returns void language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from estoque.contas where refresh_token is not null) then
    perform net.http_post(
      url := 'https://xswovkooymcarbmhjrhr.supabase.co/functions/v1/estoque/rotina',
      headers := jsonb_build_object('content-type', 'application/json', 'x-segredo', (select segredo_rotina from estoque.ajustes where id = 1)),
      body := '{}'::jsonb, timeout_milliseconds := 10000);
  end if;
end $$;
revoke execute on function estoque.chamar_rotina() from public, anon, authenticated;
select cron.schedule('estoque-rotina', '2-59/5 * * * *', 'select estoque.chamar_rotina()');
