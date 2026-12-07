-- 0082 — O e-mail da tarefa: a IA redige o pedido à serventia ou ao gabinete, a
-- partir da tarefa, das movimentações e do cadastro do crédito, e a plataforma o
-- envia pelo Gmail da casa.
--
-- TRÊS TABELAS:
--
--   configuracao_email      O remetente e a assinatura. Linha única (id = 1).
--                           Todo mundo LÊ (a janela mostra o "De" e a assinatura
--                           entra no texto); só o ADMIN grava (pedido do dono,
--                           07/12/2026: "apenas adm pode alterar, demais usuários
--                           podem apenas visualizar").
--
--   integracao_gmail_secret A senha de app do Gmail do remetente. Sem policy
--                           nenhuma, como as outras integracao_*_secret: só a
--                           service_role (Edge Function) lê e grava.
--
--   emails_enviados         O registro de cada envio: para quem, o quê, por quem
--                           e quando. Leitura para quem entra; escrita só pela
--                           função. É o que permite dizer, na tarefa, "e-mail
--                           enviado em …" e conferir depois o que saiu.
--
-- ANTES DESTA MIGRAÇÃO a tela abre e diz o que falta; nada é enviado.

create table if not exists public.configuracao_email (
  id             int primary key default 1 check (id = 1),
  remetente      text not null default 'juridicocredijuris@gmail.com',
  -- O nome que aparece no "De:" ao lado do endereço. Vazio = só o endereço.
  remetente_nome text not null default 'Jurídico Credijuris',
  assinatura     text not null default E'Advogado - OAB/[UF] n° ______',
  atualizado_em  timestamptz not null default now(),
  atualizado_por text
);

insert into public.configuracao_email (id) values (1) on conflict (id) do nothing;

alter table public.configuracao_email enable row level security;

drop policy if exists "configuracao_email_leitura" on public.configuracao_email;
create policy "configuracao_email_leitura" on public.configuracao_email
  for select to authenticated using (true);

drop policy if exists "configuracao_email_escrita_admin" on public.configuracao_email;
create policy "configuracao_email_escrita_admin" on public.configuracao_email
  for update to authenticated
  using (public.is_admin() and public.is_ativo())
  with check (public.is_admin() and public.is_ativo());

comment on table public.configuracao_email is
  'Remetente e assinatura dos e-mails das tarefas (linha única). Leitura para todos; escrita só do admin.';

create table if not exists public.integracao_gmail_secret (
  id            int primary key default 1 check (id = 1),
  senha_app     text not null,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);

alter table public.integracao_gmail_secret enable row level security;
-- Sem policy, de propósito: o cliente não lê nem grava a senha.

comment on table public.integracao_gmail_secret is
  'Senha de app do Gmail do remetente dos e-mails das tarefas. Só a service_role acessa.';

-- O Gmail entra na lista de serviços de `integracoes`: é lá que a
-- salvar-senha-gmail marca "conectado" (e de qual conta), para a tela mostrar
-- sem ler a senha.
alter table public.integracoes drop constraint if exists integracoes_servico_check;
alter table public.integracoes add constraint integracoes_servico_check
  check (servico in ('advbox', 'djen', 'kommo', 'anthropic', 'escavador', 'bullai', 'gmail'));

create table if not exists public.emails_enviados (
  id            uuid primary key default gen_random_uuid(),
  -- O id da tarefa no ADVBOX (texto, como em advbox_tarefas.id).
  tarefa_id     text,
  processo_id   uuid,
  numero        text,
  remetente     text not null,
  destinatario  text not null,
  assunto       text not null,
  corpo         text not null,
  message_id    text,
  enviado_por   text,
  enviado_em    timestamptz not null default now()
);

create index if not exists emails_enviados_tarefa_idx on public.emails_enviados (tarefa_id, enviado_em desc);

alter table public.emails_enviados enable row level security;

drop policy if exists "emails_enviados_leitura" on public.emails_enviados;
create policy "emails_enviados_leitura" on public.emails_enviados
  for select to authenticated using (true);
-- Sem policy de escrita: só a Edge Function email-tarefa grava.

comment on table public.emails_enviados is
  'Registro dos e-mails enviados a partir das tarefas. Escrita só pela Edge Function email-tarefa.';

notify pgrst, 'reload schema';
