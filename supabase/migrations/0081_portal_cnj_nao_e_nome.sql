-- 0081 — Número de processo não é nome: nem de cedente, nem de originador.
--
-- O PROBLEMA (issue #72 do portal, achado em staging em 01/12/2026, esteira da CBR Ativos).
-- Card cujo título no Kommo traz o número CNJ no lugar de "Escritório - Cedente" fazia a
-- view pôr o número em `cedente_nome` (repetido na coluna Nº processo) e em
-- `originador_chave` — e o número aparecia no portal como um "originador sem escritório"
-- para o admin atribuir.
--
-- A CORREÇÃO. Todo candidato a nome (o trecho do título, a ficha, os campos do processo)
-- passa por `portal.nome_ou_nulo`: só dígitos, pontos, traços, barras e espaços — ou nada —
-- não é nome, vira NULL, e o coalesce segue para o próximo candidato. O resto da view é o
-- da 0080, palavra por palavra; `create or replace` mantém o grant do portal_reader.

-- IMMUTABLE e sem efeito colateral: o planejador pode avaliar uma vez por valor. O
-- EXECUTE padrão (PUBLIC) basta: só quem tem `usage` no schema portal chega nela.
create or replace function portal.nome_ou_nulo(texto text)
returns text
language sql
immutable
as $$
  select case when btrim(coalesce(texto, '')) ~ '^[0-9./ -]*$' then null else btrim(texto) end
$$;

comment on function portal.nome_ou_nulo(text) is
  'O texto aparado, ou NULL quando é vazio ou só número de processo (dígitos, pontos, traços, barras). Usada pela portal_creditos.';

create or replace view portal.portal_creditos as
-- DOIS CARDS COM O MESMO CNJ (card reaberto, duplicado pelo comercial) dariam o mesmo
-- processo duas vezes; fica o card sincronizado por último, e o id não se repete.
select distinct on (credito_id) *
from (
with card as (
  select
    k.*,
    k.oportunidade -> 'ficha' as ficha,
    (select nullif(btrim(v -> 'values' -> 0 ->> 'value'), '')
       from jsonb_array_elements(
              case when jsonb_typeof(k.raw -> 'custom_fields_values') = 'array'
                   then k.raw -> 'custom_fields_values' else '[]'::jsonb end) v
      where v ->> 'field_name' = 'portal_escritorio'
      limit 1) as campo_escritorio
  from public.kommo_leads k
),
casado as (
  select c.*, p.id as p_id
    from card c
    left join public.processos p on p.numero_cnj = c.processo_cnj
)
select
  case when p.id is not null then 'p' || p.id::text else 'k' || c.kommo_lead_id::text end
                                                           as credito_id,
  c.kommo_lead_id                                          as kommo_lead_id,
  p.id                                                     as processo_id,
  coalesce(p.numero_cnj, c.processo_cnj)                   as numero_processo,
  case
    when coalesce(c.ficha ->> 'tipo', '') ilike '%honor%' then 'Honorário'
    when c.pipeline_id = 13901939 then 'RPV'
    when c.pipeline_id in (14439512, 14439516) then 'Precatório'
  end                                                      as tipo,
  coalesce(p.tribunal, c.ficha ->> 'tribunal')             as tribunal,
  c.ficha ->> 'uf'                                         as uf,
  coalesce(p.entidade_devedora, c.ficha ->> 'entidade_devedora')
                                                           as ente_devedor,
  coalesce(portal.nome_ou_nulo(p.cedente),
           portal.nome_ou_nulo(c.ficha ->> 'cedente'),
           portal.nome_ou_nulo(split_part(c.nome, ' - ', 2)))
                                                           as cedente_nome,
  p.valor_face::numeric(14, 2)                             as valor_face,
  case
    when p.data_liquidacao is not null then 'pagamento'
    when p.data_aquisicao is not null then 'formalizacao'
    when c.kommo_lead_id is not null then coalesce(e.etapa_portal, 'em_andamento')
    else 'em_andamento'
  end                                                      as etapa_portal,
  case
    when p.data_liquidacao is not null then p.data_liquidacao::timestamp at time zone 'America/Sao_Paulo'
    when p.data_aquisicao is not null then p.data_aquisicao::timestamp at time zone 'America/Sao_Paulo'
    when c.etapa_status_id = c.status_id then c.etapa_em
  end                                                      as etapa_desde,
  -- A data de entrada decide a adesão que vale no portal: sem card, a da aquisição
  coalesce(c.criado_em,
           p.data_aquisicao::timestamp at time zone 'America/Sao_Paulo',
           p.created_at, c.sincronizado_em)                as criado_em,
  null::numeric(14, 2)                                     as proposta_liquida,
  null::numeric(14, 2)                                     as minimo,
  null::numeric(14, 2)                                     as preco_fechado,
  null::text                                               as motivo_frustracao,
  coalesce(c.campo_escritorio,
           portal.nome_ou_nulo(split_part(c.nome, ' - ', 1)),
           portal.nome_ou_nulo(p.originador))              as originador_chave,
  -- O processo é lido na hora; só o card vem de um espelho com idade
  case when c.kommo_lead_id is not null then c.sincronizado_em else now() end
                                                           as sincronizado_em
from casado c
full join public.processos p on p.id = c.p_id
left join portal.portal_etapas e
  on e.pipeline_id = c.pipeline_id and e.status_id = c.status_id
where c.kommo_lead_id is not null
   or nullif(btrim(p.originador), '') is not null
) linhas
order by credito_id, sincronizado_em desc nulls last;

comment on view portal.portal_creditos is
  'Um crédito por linha para o Portal do Parceiro: o card antes da compra, o processo depois. Sem dado pessoal do cedente além do nome.';
