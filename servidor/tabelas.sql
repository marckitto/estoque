-- Estoque Central: tabelas próprias, em área separada (esquema "estoque").
-- Nada aqui aparece na API pública do Supabase: só a função "estoque" lê e grava.
create schema if not exists estoque;
revoke all on schema estoque from public, anon, authenticated;

create table estoque.ajustes (
  id int primary key default 1 check (id = 1),
  reserva_padrao int not null default 0 check (reserva_padrao >= 0),
  dias_compra int not null default 30 check (dias_compra between 1 and 365),
  versao bigint not null default 1,
  codigo_hash text,                       -- código da equipe, guardado embaralhado
  abrir_ate timestamptz,                  -- até quando o primeiro acesso pode criar o código
  segredo_rotina text not null default encode(extensions.gen_random_bytes(24), 'hex'),
  endereco_tela text,
  criado timestamptz not null default now()
);
insert into estoque.ajustes (id) values (1);

create table estoque.aparelhos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  chave_hash text not null unique,
  criado timestamptz not null default now(),
  visto timestamptz not null default now()
);
create table estoque.tentativas (id bigint generated always as identity primary key, origem text not null, em timestamptz not null default now());
create index on estoque.tentativas (em);

create table estoque.produtos (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique,
  nome text not null,
  ean text,
  tipo text not null default 'simples' check (tipo in ('simples', 'kit')),
  custo numeric(12, 2) check (custo >= 0),
  minimo int not null default 0 check (minimo >= 0),
  reserva int check (reserva >= 0),
  local text, fornecedor text, obs text,
  saldo int not null default 0,
  ativo boolean not null default true,
  criado timestamptz not null default now(),
  atualizado timestamptz not null default now(),
  check (tipo = 'simples' or saldo = 0)
);
create index on estoque.produtos (ean) where ean is not null;

create table estoque.kit_itens (
  kit_id uuid not null references estoque.produtos on delete cascade,
  componente_id uuid not null references estoque.produtos,
  qtd int not null check (qtd > 0),
  primary key (kit_id, componente_id)
);
create index on estoque.kit_itens (componente_id);

create table estoque.contas (
  id uuid primary key default gen_random_uuid(),
  canal text not null check (canal in ('ml', 'shopee')),
  apelido text not null,
  app_id text not null, app_secret text not null, pkce boolean not null default false,
  loja_id text, nome_loja text,
  access_token text, refresh_token text, expira timestamptz,
  modo text not null default 'observar' check (modo in ('observar', 'ativo')),
  multi_deposito boolean not null default false,
  pode_escrever boolean not null default true,
  estado text unique, estado_ate timestamptz, verificador text,
  desde timestamptz, lido_ate timestamptz, anuncios_em timestamptz, ocupada_ate timestamptz,
  freio int,
  erro text, erro_tipo text, erro_em timestamptz,
  vence timestamptz, chave_em timestamptz,
  criado timestamptz not null default now()
);
create index on estoque.contas (canal, loja_id);

create table estoque.anuncios (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references estoque.contas on delete cascade,
  ext_id text not null, var_id text not null default '',
  titulo text not null default '', variacao text, sku_site text, ean text, preco numeric(12, 2), foto text, link text,
  status text not null default 'ativo' check (status in ('ativo', 'pausado', 'revisao', 'fechado')),
  logistica text not null default 'propria' check (logistica in ('propria', 'full')),
  grupo text, extra jsonb,
  produto_id uuid references estoque.produtos, fator int not null default 1 check (fator > 0), ignorar boolean not null default false,
  qtd_site int, qtd_full int, mexidas int not null default 0, acertada int not null default 0,
  qtd_alvo int, falhas int not null default 0, tentar_em timestamptz, conferir_em timestamptz,
  enviado_em timestamptz, visto timestamptz, erro text,
  criado timestamptz not null default now(),
  unique (conta_id, ext_id, var_id)
);
create index on estoque.anuncios (produto_id);

create table estoque.pedidos (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references estoque.contas on delete cascade,
  ext_id text not null,
  data timestamptz not null, versao bigint,
  "full" boolean not null default false, despachado boolean not null default false, cancelado boolean not null default false,
  itens jsonb not null default '[]', aplicado jsonb not null default '{}',
  em_casa boolean not null default false, sem_vinculo boolean not null default false,
  devolucao text check (devolucao in ('conferir', 'resolvida')),
  criado timestamptz not null default now(), atualizado timestamptz not null default now(),
  unique (conta_id, ext_id)
);
create index on estoque.pedidos (data);
create index on estoque.pedidos (em_casa) where em_casa;
create index on estoque.pedidos (sem_vinculo) where sem_vinculo;
create index on estoque.pedidos (devolucao) where devolucao = 'conferir';

create table estoque.movimentos (
  id bigint generated always as identity primary key,
  produto_id uuid not null references estoque.produtos,
  tipo text not null check (tipo in ('inicial', 'entrada', 'saida', 'perda', 'devolucao', 'contagem', 'venda', 'cancelamento', 'estorno')),
  qtd int not null check (qtd <> 0), saldo_depois int not null, custo_unit numeric(12, 2), motivo text,
  conta_id uuid references estoque.contas on delete set null, pedido_id uuid references estoque.pedidos on delete set null,
  por text, estorno_de bigint unique references estoque.movimentos,
  em timestamptz not null default now()
);
create index on estoque.movimentos (produto_id, id desc);
create index on estoque.movimentos (tipo, em);

create table estoque.registro (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('envio', 'erro', 'freio')),
  conta_id uuid references estoque.contas on delete cascade, anuncio_id uuid references estoque.anuncios on delete cascade, produto_id uuid references estoque.produtos on delete cascade,
  de int, para int, texto text,
  em timestamptz not null default now()
);
create index on estoque.registro (em);
create index on estoque.registro (conta_id);

-- Cinto de segurança: se algum dia um movimento for gravado sem o saldo acompanhar, o banco recusa.
create function estoque.confere_saldo() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select p.saldo from estoque.produtos p where p.id = new.produto_id) is distinct from new.saldo_depois then
    raise exception 'saldo do produto % não acompanhou o movimento', new.produto_id;
  end if;
  return new;
end $$;
create constraint trigger confere_saldo after insert on estoque.movimentos deferrable initially immediate for each row execute function estoque.confere_saldo();

-- Movimento não se apaga nem se edita: corrige-se com outro movimento.
create function estoque.movimento_fixo() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.conta_id is null and (to_jsonb(new) - 'conta_id' - 'pedido_id') = (to_jsonb(old) - 'conta_id' - 'pedido_id') then return new; end if;
  raise exception 'movimento de estoque não pode ser alterado nem apagado';
end $$;
create trigger movimento_fixo before update or delete on estoque.movimentos for each row execute function estoque.movimento_fixo();

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'estoque' loop
    execute format('alter table estoque.%I enable row level security', t);
    execute format('revoke all on estoque.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke execute on all functions in schema estoque from public, anon, authenticated;
