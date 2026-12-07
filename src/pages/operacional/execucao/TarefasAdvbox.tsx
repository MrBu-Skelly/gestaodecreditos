import {
  Fragment,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  Plus,
  Flame,
  Star,
  FileText,
  X,
  Clock,
  Users,
  ChevronRight,
  ChevronDown,
  Mail,
} from 'lucide-react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { invokeFunction } from '@/lib/functions'
import { processosCrud, requerimentosCrud, apensosCrud } from '@/lib/queries'
import { cn } from '@/lib/cn'
import { PageHeader } from '@/components/ui/PageHeader'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Chip } from '@/components/ui/Chip'
import { Field, Input, Textarea } from '@/components/ui/Field'
import { CampoDeBusca, Partes } from '@/components/operacional/Pecas'
import { Selo, icSelo } from '@/components/analise/Pecas'
import { casaBusca } from '@/lib/buscaDaTela'
import {
  agruparPorPrazo,
  agruparSemPrazo,
  contarPorResponsavel,
  diasAtePrazo,
  GRUPOS_DO_PRAZO,
  GRUPOS_SEM_PRAZO,
  prazoCurto,
  seloDoPrazo,
  type GrupoDoPrazo,
  type GrupoSemPrazo,
  type TomDoPrazo,
} from '@/lib/prazoDasTarefas'
import { tarefaAlterada } from '@/lib/formularioDaTarefa'
import { Segmented } from '@/components/ui/Segmented'
import { SyncStatus } from '@/components/ui/SyncStatus'
import { Modal } from '@/components/ui/Modal'
import { Combobox, MultiCombobox, type OpcaoCombo } from '@/components/ui/Combobox'
import { PeticaoModal } from '@/components/PeticaoModal'
import { EmailDaTarefaModal } from '@/components/EmailDaTarefaModal'
import { NumeroProcessoDrive } from '@/components/NumeroProcessoDrive'
import type { Apenso, Processo } from '@/lib/types'
import { useAuth } from '@/contexts/AuthContext'
import { Loading, ErrorState, EmptyState, SemResultado } from '@/components/ui/Table'
import { useToast } from '@/components/ui/Toast'
import { formatCNJ, formatDate, formatNome, hojeISO, onlyDigits as dig, sentenceCase } from '@/lib/format'
import { perguntarDescarte } from '@/lib/descarte'
import { LEMBRAR, useEscolhaLembrada } from '@/lib/lembrarNaTela'
import { BotaoCopiar } from '@/components/BotaoCopiar'
import { useHojeQueAnda } from '@/lib/hojeQueAnda'

const VISOES_DO_PRAZO = ['fatais', 'sem_prazo'] as const
type Visao = (typeof VISOES_DO_PRAZO)[number]

// ---------- Tipos vindos da Edge Function advbox-tarefas ----------
interface TarefaAdvbox {
  id: number
  tipo: string | null
  processo: string
  start_date: string | null
  date_deadline: string | null
  notes: string | null
  responsaveis: string[]
  important: boolean
  urgent: boolean
  created_at: string | null
}
/**
 * Resposta da action 'list'. Quem não é admin recebe só as próprias tarefas
 * (o corte é no servidor); `sem_correspondencia` avisa que o nome do perfil
 * não bate com nenhum usuário do ADVBOX — sem isso a lista viria vazia e a
 * pessoa concluiria que está sem tarefas.
 */
interface RespostaTarefas {
  tarefas: TarefaAdvbox[]
  total?: number
  restrito?: boolean
  sem_correspondencia?: boolean
  perfil_nome?: string | null
}

interface Opcoes {
  users: { id: number; name: string }[]
  tasks: { id: number; name: string }[]
  lawsuits: { id: number; numero: string }[]
}

interface FormState {
  /** Id do lawsuit no ADVBOX, escolhido na lista. */
  lawsuit_id: number | null
  tasks_id: string
  start_date: string
  date_deadline: string
  from: string
  guests: number[]
  important: boolean
  urgent: boolean
  comments: string
}
const FORM_VAZIO: FormState = {
  lawsuit_id: null,
  tasks_id: '',
  start_date: '',
  date_deadline: '',
  from: '',
  guests: [],
  important: false,
  urgent: false,
  comments: '',
}

// ---------- Helpers de prazo / data / avatares ----------
const MESES = [
  'jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez',
]

// O prazo — grupo, cor e texto relativo — mora em lib/prazoDasTarefas.ts, com
// teste: o grupo e a cor do selo dizem a mesma coisa e não podem discordar.

/**
 * Some até o mouse chegar à linha ou o foco entrar nela (auditoria visual,
 * T2). Em tela de toque, sem hover, fica à vista: lá não há outro jeito de
 * achar o botão.
 */
const SO_NO_HOVER =
  '[@media(hover:hover)]:opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100'

/** "22 mai" — e o ano, quando não é o de hoje ("22 mai 2025"). */
function dataCurta(iso: string | null | undefined, hoje: string): string | null {
  if (!iso) return null
  const dt = new Date(`${iso.slice(0, 10)}T00:00:00`)
  if (Number.isNaN(dt.getTime())) return null
  const base = `${String(dt.getDate()).padStart(2, '0')} ${MESES[dt.getMonth()]}`
  return iso.slice(0, 4) === hoje.slice(0, 4) ? base : `${base} ${iso.slice(0, 4)}`
}

/** A data em que a tarefa sem prazo entrou: o início, ou a criação. */
const dataDeEntrada = (t: TarefaAdvbox) => t.start_date || t.created_at || ''

/**
 * A COR DO PRAZO É UM SINAL SÓ POR LINHA (auditoria visual, T1, mantida no
 * redesenho): o texto relativo da coluna Prazo ("há 199 dias") é o único
 * vermelho da tarefa — nem o tipo, nem o fundo da linha, nem a prioridade.
 */
const TOM_DO_TEXTO: Record<TomDoPrazo, string> = {
  perigo: 'text-perigo',
  aviso: 'text-aviso',
  neutro: 'text-texto-3',
}
// O tom da CONTAGEM de cada grupo: o título fica no cinza comum (T1), e só o
// número leva a cor do prazo.
const TOM_GRUPO: Record<GrupoDoPrazo, TomDoPrazo> = {
  vencidas: 'perigo',
  hoje_amanha: 'perigo',
  proximos_7: 'aviso',
  mais_adiante: 'neutro',
}
// Sem prazo não há o que vencer, mas há o que envelhecer: a tarefa parada há
// mais de 30 dias é a que pede um olhar.
const TOM_SEM_PRAZO: Record<GrupoSemPrazo, TomDoPrazo> = {
  recentes: 'neutro',
  no_mes: 'neutro',
  antigas: 'aviso',
}
const PILULA: Record<TomDoPrazo, string> = {
  perigo: 'bg-perigo-fundo text-perigo',
  aviso: 'bg-aviso-fundo text-aviso',
  neutro: 'bg-superficie-3 text-texto-2',
}

/** Iniciais para o avatar do responsável ("Luiz Guilherme…" → "LG"). */
function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/)
  return partes
    .slice(0, 2)
    .map((p) => p[0] ?? '')
    .join('')
    .toUpperCase()
}

const prioritaria = (t: TarefaAdvbox) => t.urgent || t.important

/**
 * A GRADE DA TABELA (redesenho de 07/12/2026, no padrão da Análise de crédito):
 * seta · prazo · tarefa e processo · observação · responsáveis · ações. As
 * linhas usam `subgrid`, então as colunas se alinham entre as linhas e entre os
 * grupos. Abaixo de 900px, cada linha empilha.
 */
const GRADE = 'min-[900px]:grid-cols-[28px_92px_minmax(0,1fr)_minmax(0,1.15fr)_auto_auto]'

export default function TarefasAdvbox() {
  const toast = useToast()

  // Lista ao vivo do ADVBOX — recarrega ao abrir a página e ao focar a aba.
  const { data, isLoading, isError, error, isFetching, dataUpdatedAt, refetch } = useQuery({
    queryKey: ['advbox-tarefas'],
    queryFn: () =>
      invokeFunction<RespostaTarefas>('advbox-tarefas', { action: 'list' }),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })
  // Data de hoje (YYYY-MM-DD, horário local) para classificar os prazos.
  // Precisa acompanhar a virada do dia: a lista recarrega ao focar a janela,
  // e uma data fixa deixaria os dados frescos sendo medidos por uma régua
  // velha — tarefa que vence hoje seguiria marcada "amanhã", e vencida
  // seguiria na lista. Só um F5 corrigia.
  //
  // O RELÓGIO É O DA PLATAFORMA (lib/hojeQueAnda.ts, varredura C, 23/10/2026):
  // esta tela tinha uma cópia própria dele — a mesma conferência ao voltar à aba
  // e a cada minuto —, e duas cópias divergem na primeira correção.
  const hoje = useHojeQueAnda()
  // Tarefas com prazo vencido NÃO são escondidas: em Fatais elas ficam no grupo
  // "Vencidas". Sumir com prazo estourado escondia o problema.
  const tarefas = useMemo(() => data?.tarefas ?? [], [data])

  // Cedente/cessionário dos Créditos (exibidos ao lado do nº do processo).
  // Tarefas de apensos vinculados a um crédito herdam o cedente/cessionário do
  // crédito pai.
  const processos = processosCrud.useList()
  const apensos = apensosCrud.useList()
  // Devolve o CRÉDITO INTEIRO, e não só cedente/cessionário: a geração de petição
  // precisa também de vara, comarca, número e tipo do crédito. Um segundo
  // resolvedor ao lado deste montaria os mesmos dois mapas para responder a mesma
  // pergunta, e os dois poderiam divergir sobre qual crédito é o de uma tarefa.
  const resolveCredito = useMemo(() => {
    const porNumero = new Map<string, Processo>()
    const porId = new Map<string, Processo>()
    for (const p of processos.data ?? []) {
      porId.set(p.id, p)
      const d = dig(p.numero_cnj)
      if (d.length >= 6) porNumero.set(d, p)
    }
    // numero do apenso -> id do crédito pai
    const apensoParent = new Map<string, string>()
    for (const a of apensos.data ?? []) {
      const d = dig(a.numero)
      if (d.length >= 6 && a.processo_id) apensoParent.set(d, a.processo_id)
    }
    return (processoNum: string): Processo | null => {
      const d = dig(processoNum)
      const direto = porNumero.get(d)
      if (direto) return direto
      const parentId = apensoParent.get(d)
      return parentId ? porId.get(parentId) ?? null : null
    }
  }, [processos.data, apensos.data])

  /**
   * O APENSO cujos autos são os da tarefa — quando é o caso.
   *
   * Existe por causa de um defeito relatado: a petição de uma tarefa de apenso saía
   * com o número e o juízo do processo PRINCIPAL. É que resolveCredito devolve o
   * crédito pai de propósito (é dele que saem as partes do card e os dados da
   * cessão), e quem gera a peça precisa saber, além do crédito, EM QUAIS AUTOS ela
   * vai ser protocolada.
   *
   * Número que casa direto com um crédito nunca é tratado como apenso: crédito é
   * sempre o principal, e uma coincidência de número não pode reescrever os autos
   * dele.
   */
  const resolveApenso = useMemo(() => {
    const doCredito = new Set<string>()
    for (const p of processos.data ?? []) {
      const d = dig(p.numero_cnj)
      if (d.length >= 6) doCredito.add(d)
    }
    const porNumero = new Map<string, Apenso>()
    for (const a of apensos.data ?? []) {
      const d = dig(a.numero)
      if (d.length >= 6 && !doCredito.has(d)) porNumero.set(d, a)
    }
    return (numero: string): Apenso | null => porNumero.get(dig(numero)) ?? null
  }, [processos.data, apensos.data])

  // Tarefa cuja janela de petição está aberta. Guarda a tarefa toda, e não só o
  // id: a janela precisa da descrição para sugerir o modelo.
  const [peticaoDe, setPeticaoDe] = useState<TarefaAdvbox | null>(null)
  // Tarefa cuja janela de e-mail ao juízo está aberta.
  const [emailDe, setEmailDe] = useState<TarefaAdvbox | null>(null)

  const [busca, setBusca] = useState('')
  // Padrão ao abrir: tarefas fatais (com prazo). Só duas visões — "Todas"
  // saiu: era a soma de duas listas que não se comparam entre si.
  // A visão escolhida fica lembrada entre visitas (lib/lembrarNaTela.ts).
  const [filtroPrazo, setFiltroPrazo] = useEscolhaLembrada(
    LEMBRAR.tarefasPrazo,
    VISOES_DO_PRAZO,
    'fatais',
  )
  // O RESPONSÁVEL ESCOLHIDO NA BARRA (redesenho): com 46 tarefas de sete
  // pessoas, "o que é da Natália?" só se respondia pela busca, digitando o nome.
  const [responsavel, setResponsavel] = useState<string | null>(null)
  const [soPrioritarias, setSoPrioritarias] = useState(false)
  // As linhas abertas. No pai, e não em cada linha, para o "Abrir todas".
  const [abertas, setAbertas] = useState<ReadonlySet<number>>(() => new Set())
  const [novo, setNovo] = useState(false)

  // Busca textual (sem o filtro de prazo) — base para lista e contagens.
  //
  // normalizarBusca, e não toLowerCase cru: tipo e responsável chegam do ADVBOX
  // em CAIXA ALTA e com acento, e ninguém digita acento em caixa de busca. E o
  // número do processo é comparado também por dígito, porque na tela ele aparece
  // formatado — colar o número cru não achava nada. Mesmo padrão das outras
  // telas.
  //
  // BUSCA MAIS LARGA (item "Novo" da amostra): também as PARTES do crédito da
  // tarefa — o cedente e o cessionário que a linha mostra ao lado do número. Com
  // 4 dígitos ou mais, o número casa com qualquer campo (lib/buscaDaTela.ts).
  const baseBusca = useMemo(() => {
    if (!busca.trim()) return tarefas
    return tarefas.filter((t) => {
      const cred = resolveCredito(t.processo ?? '')
      return casaBusca(
        [t.tipo, t.processo, t.notes, ...(t.responsaveis ?? []), cred?.cedente, cred?.cessionario],
        busca,
      )
    })
  }, [tarefas, busca, resolveCredito])

  // AS CONTAGENS E A LISTA. A ordem dos cortes: busca → responsável → visão →
  // prioridade. As contagens da barra e do cabeçalho vêm depois do responsável
  // (escolher a Natália mostra os prazos DELA) e antes da prioridade, que é um
  // filtro da lista.
  const vista = useMemo(() => {
    const daPessoa = responsavel
      ? baseBusca.filter((t) => (t.responsaveis ?? []).includes(responsavel))
      : baseBusca
    const comPrazo = daPessoa.filter((t) => !!t.date_deadline)
    const semPrazo = daPessoa.filter((t) => !t.date_deadline)
    const naVisao = filtroPrazo === 'fatais' ? comPrazo : semPrazo
    const lista = soPrioritarias ? naVisao.filter(prioritaria) : naVisao
    const gruposDaLista =
      filtroPrazo === 'fatais'
        ? (() => {
            const g = agruparPorPrazo(lista, hoje, (t) => t.date_deadline)
            return GRUPOS_DO_PRAZO.map((x) => ({ ...x, tom: TOM_GRUPO[x.chave], itens: g[x.chave] }))
          })()
        : (() => {
            const g = agruparSemPrazo(lista, hoje, dataDeEntrada)
            return GRUPOS_SEM_PRAZO.map((x) => ({ ...x, tom: TOM_SEM_PRAZO[x.chave], itens: g[x.chave] }))
          })()
    // As pessoas contam na VISÃO ABERTA e sem o próprio filtro de pessoa: é a
    // lista de onde se escolhe.
    const pessoas = contarPorResponsavel(
      baseBusca.filter((t) => (filtroPrazo === 'fatais' ? !!t.date_deadline : !t.date_deadline)),
    )
    if (responsavel && !pessoas.some((p) => p.nome === responsavel)) pessoas.push({ nome: responsavel, qtd: 0 })
    return {
      comPrazo,
      semPrazo,
      naVisao,
      lista,
      gruposDaLista: gruposDaLista.filter((g) => g.itens.length > 0),
      porPrazo: agruparPorPrazo(comPrazo, hoje, (t) => t.date_deadline),
      porIdade: agruparSemPrazo(semPrazo, hoje, dataDeEntrada),
      pessoas,
    }
  }, [baseBusca, responsavel, filtroPrazo, soPrioritarias, hoje])

  // Quem não é admin recebe só as próprias tarefas: o seletor de pessoas não
  // teria o que escolher.
  const mostrarPessoas = !data?.restrito && (vista.pessoas.length > 1 || !!responsavel)

  const todasAbertas = vista.lista.length > 0 && vista.lista.every((t) => abertas.has(t.id))
  const alternar = (id: number) =>
    setAbertas((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  // OS NÚMEROS DA VISÃO NUMA LINHA (como os da etapa, na Análise): o que pede
  // ação, em números, antes da lista.
  const resumo: ReactNode = (() => {
    const prios = vista.naVisao.filter(prioritaria).length
    const itens: ReactNode[] = []
    if (filtroPrazo === 'fatais') {
      const venc = vista.porPrazo.vencidas
      const ja = vista.porPrazo.hoje_amanha.length
      itens.push(
        <span key="v" className={cn('tabular-nums', venc.length > 0 && 'text-perigo')}>
          <strong className={cn('font-semibold', venc.length > 0 ? 'text-perigo' : 'text-texto')}>{venc.length}</strong>{' '}
          {venc.length === 1 ? 'vencida' : 'vencidas'}
        </span>,
        <span key="h" className="tabular-nums">
          <strong className="font-semibold text-texto">{ja}</strong> para hoje ou amanhã
        </span>,
      )
      // A vencida mais antiga é a ÚLTIMA do grupo (a ordem é da mais recente à
      // mais velha).
      const maisVelha = venc[venc.length - 1]
      if (maisVelha?.date_deadline)
        itens.push(
          <span key="a" className="tabular-nums">
            a mais antiga venceu há{' '}
            <strong className="font-semibold text-texto">{-diasAtePrazo(hoje, maisVelha.date_deadline)} dias</strong>
          </span>,
        )
    } else {
      const antigas = vista.porIdade.antigas.length
      itens.push(
        <span key="t" className="tabular-nums">
          <strong className="font-semibold text-texto">{vista.porIdade.recentes.length}</strong> nos últimos 7 dias
        </span>,
        <span key="o" className={cn('tabular-nums', antigas > 0 && 'text-aviso')}>
          <strong className={cn('font-semibold', antigas > 0 ? 'text-aviso' : 'text-texto')}>{antigas}</strong> há mais
          de 30 dias
        </span>,
      )
    }
    if (prios > 0)
      itens.push(
        <span key="p" className="tabular-nums">
          <strong className="font-semibold text-texto">{prios}</strong> {prios === 1 ? 'prioritária' : 'prioritárias'}
        </span>,
      )
    return itens
  })()

  const carregado = !isLoading && !isError && !!data && !data.sem_correspondencia

  return (
    <div>
      <PageHeader
        title="Tarefas"
        description="Os prazos dos processos, do mais urgente ao mais adiante, sincronizados com o ADVBOX."
        actions={
          // A sincronização no alto, ao lado do primário, como na Análise: a
          // lista recarrega em silêncio ao focar a janela, e o indicador avisa.
          <div className="flex w-full flex-col-reverse items-stretch gap-s2 sm:w-auto sm:flex-row sm:items-center sm:gap-s3">
            <SyncStatus syncing={isFetching} updatedAt={dataUpdatedAt} label="atualizando do ADVBOX…" />
            {/* No celular, o primário ocupa a largura (auditoria visual, K2). */}
            <Button
              icon={<Plus className="h-[16px] w-[16px]" />}
              onClick={() => setNovo(true)}
              className="w-full sm:w-auto"
            >
              Nova tarefa
            </Button>
          </div>
        }
      />

      {/* A BARRA: a visão (com prazo ou sem), a busca e o responsável. A
          escolha de visão segue no segmentado, sem quadro de cartões em cima
          (pedido do dono, 07/12/2026: a tela não precisa de um "fluxo"). */}
      <div className="mb-s5 flex flex-col gap-s2 lg:flex-row lg:items-center">
        <Segmented
          ariaLabel="Filtrar tarefas por prazo"
          items={[
            { key: 'fatais', label: 'Com prazo', count: vista.comPrazo.length },
            { key: 'sem_prazo', label: 'Sem prazo', count: vista.semPrazo.length },
          ]}
          value={filtroPrazo}
          onChange={(k) => setFiltroPrazo(k as Visao)}
        />
        <CampoDeBusca
          valor={busca}
          onChange={setBusca}
          placeholder="Buscar por tipo, processo, parte, observação ou responsável"
          title="Busca em: tipo, número do processo (com ou sem pontuação), observação, responsáveis e as partes do crédito"
        />
        {/* O RESPONSÁVEL (redesenho): com tarefas de sete pessoas, "o que é da
            Natália?" só se respondia digitando o nome na busca. Select, e não
            chips: são mais de 5 opções (regra dos filtros, C7). Quem não é admin
            recebe só as próprias tarefas, e o seletor não aparece. */}
        {mostrarPessoas && (
          <label
            className={cn(
              'flex h-controle min-w-[220px] items-center gap-s2 rounded-campo border bg-superficie px-s3 focus-within:border-anel focus-within:ring-[3px] focus-within:ring-anel/20',
              responsavel ? 'border-marca-viva/60 text-marca-texto' : 'border-borda-controle text-texto-3',
            )}
          >
            <span className="sr-only">Responsável</span>
            <Users className="h-[16px] w-[16px] flex-none" aria-hidden />
            <select
              value={responsavel ?? ''}
              onChange={(e) => setResponsavel(e.target.value || null)}
              className="w-full min-w-0 cursor-pointer bg-transparent text-corpo text-texto outline-none"
            >
              <option value="">Todos os responsáveis</option>
              {vista.pessoas.map((p) => (
                <option key={p.nome} value={p.nome}>
                  {formatNome(p.nome)} ({p.qtd})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {carregado && (
        // UMA LINHA SÓ ENTRE A BARRA E A TABELA: os filtros rápidos, os números
        // que pedem ação ("2 vencidas · a mais antiga venceu há 251 dias") e o
        // "Abrir todas". Sem cabeçalho de visão: o segmentado já diz qual é.
        <div className="mb-s3 flex flex-wrap items-center gap-s2">
          <div role="group" aria-label="Filtros rápidos" className="flex flex-wrap gap-s2">
            <Chip ativo={!soPrioritarias} contagem={vista.naVisao.length} onClick={() => setSoPrioritarias(false)}>
              Todas
            </Chip>
            <Chip
              ativo={soPrioritarias}
              icone={<Star aria-hidden />}
              contagem={vista.naVisao.filter(prioritaria).length}
              onClick={() => setSoPrioritarias((v) => !v)}
              title="Marcadas como urgentes ou importantes no ADVBOX"
            >
              Prioritárias
            </Chip>
          </div>
          {vista.naVisao.length > 0 && (
            <p className="flex flex-wrap items-center gap-x-s4 gap-y-s1 text-sm text-texto-2 lg:ml-s3">{resumo}</p>
          )}
          {vista.lista.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              icon={
                <ChevronDown
                  className={cn('h-[14px] w-[14px] transition-transform', todasAbertas && 'rotate-180')}
                  aria-hidden
                />
              }
              onClick={() => setAbertas(todasAbertas ? new Set() : new Set(vista.lista.map((t) => t.id)))}
            >
              {todasAbertas ? 'Recolher todas' : 'Abrir todas'}
            </Button>
          )}
        </div>
      )}

      {isLoading ? (
        <Card>
          <Loading label="Buscando tarefas no ADVBOX…" />
        </Card>
      ) : isError ? (
        <Card>
          <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />
        </Card>
      ) : data?.sem_correspondencia ? (
        // Lista vazia por falta de vínculo, não por ausência de trabalho — dizer
        // isso evita que a pessoa conclua que não tem tarefas.
        // O VAZIO DA PLATAFORMA (ui/EmptyState), e não uma cópia dele dentro de um
        // cartão (revisão visual 2).
        <EmptyState
          icon={<Users />}
          title="Perfil não encontrado no ADVBOX"
          description={
            <>
              {data.perfil_nome
                ? `O nome do seu perfil ("${data.perfil_nome}") não corresponde a nenhum usuário do ADVBOX`
                : 'Seu perfil está sem nome cadastrado'}
              , então não há como identificar quais tarefas são suas. Peça a um
              administrador para acertar o nome em Configurações → Usuários,
              exatamente como aparece no ADVBOX.
            </>
          }
        />
      ) : vista.lista.length === 0 ? (
        // COM FILTRO, A LINHA SIMPLES (§0.10), com o jeito de desfazer ao lado:
        // foi o filtro que esvaziou a lista. A moldura tracejada fica para o
        // vazio de verdade.
        soPrioritarias && vista.naVisao.length > 0 ? (
          <Card>
            <SemResultado
              texto="Nenhuma tarefa prioritária nesta visão"
              rotuloLimpar="Mostrar todas"
              onLimpar={() => setSoPrioritarias(false)}
            />
          </Card>
        ) : responsavel ? (
          <Card>
            <SemResultado
              texto={`Nenhuma tarefa de ${formatNome(responsavel)} ${filtroPrazo === 'fatais' ? 'com prazo' : 'sem prazo'}${busca.trim() ? ' com essa busca' : ''}`}
              rotuloLimpar="Todos os responsáveis"
              onLimpar={() => setResponsavel(null)}
            />
          </Card>
        ) : busca.trim() ? (
          <Card>
            <SemResultado texto="Nenhuma tarefa com essa busca" rotuloLimpar="Limpar a busca" onLimpar={() => setBusca('')} />
          </Card>
        ) : (
          // O VAZIO DIZ POR QUE ESTÁ VAZIO (a amostra): a visão sem prazo, ou de
          // fato nada com prazo no ADVBOX.
          <EmptyState
            title="Nenhuma tarefa"
            description={
              filtroPrazo === 'sem_prazo'
                ? 'Nenhuma tarefa sem prazo no ADVBOX.'
                : 'Nada com prazo no ADVBOX por enquanto.'
            }
          />
        )
      ) : (
        // A TABELA (redesenho de 07/12/2026, no padrão da Análise de crédito):
        // cada tarefa é uma linha, os grupos são faixas dentro da mesma tabela e
        // as colunas se alinham por `subgrid`. Antes, cada tarefa era um cartão
        // de ~120px: cabiam quatro na tela. SEM `overflow-hidden`: os cantos
        // arredondados ficam na primeira e na última linha.
        <div
          className={cn(
            'rounded-cartao border border-borda bg-superficie min-[900px]:grid [&>*:first-child]:rounded-t-cartao [&>*:last-child]:rounded-b-cartao',
            GRADE,
          )}
        >
          <div
            aria-hidden
            className="hidden border-b border-borda bg-superficie-2 px-s3 py-[9px] text-xs font-medium text-texto-2 min-[900px]:col-span-full min-[900px]:grid min-[900px]:grid-cols-subgrid min-[900px]:gap-x-s4"
          >
            <span />
            <span>{filtroPrazo === 'fatais' ? 'Prazo' : 'Desde'}</span>
            <span>Tarefa · processo</span>
            <span>Observação</span>
            <span>Resp.</span>
            <span className="invisible">Ações</span>
          </div>
          {vista.gruposDaLista.map((g) => (
            <Fragment key={g.chave}>
              {/* O GRUPO COMO FAIXA DA TABELA. O título no cinza comum e só a
                  contagem no tom do prazo (T1). */}
              <h3
                id={`grupo-${g.chave}`}
                className="font-display col-span-full flex scroll-mt-[80px] items-center gap-s2 border-b border-borda bg-superficie-2/60 px-s3 py-s1.5 text-xs font-semibold uppercase tracking-wide text-texto-2"
              >
                {g.titulo}
                <span
                  className={cn(
                    'rounded-selo px-s2 py-[1px] text-xs font-bold normal-case tabular-nums tracking-normal',
                    PILULA[g.tom],
                  )}
                >
                  {g.itens.length}
                </span>
              </h3>
              {g.itens.map((t) => (
                <LinhaDaTarefa
                  key={t.id}
                  tarefa={t}
                  credito={resolveCredito(t.processo ?? '')}
                  hoje={hoje}
                  visao={filtroPrazo}
                  aberta={abertas.has(t.id)}
                  onAlternar={() => alternar(t.id)}
                  onPeticao={() => setPeticaoDe(t)}
                  onEmail={() => setEmailDe(t)}
                />
              ))}
            </Fragment>
          ))}
        </div>
      )}

      <NovaTarefaModal
        open={novo}
        onClose={() => setNovo(false)}
        onCreated={() => {
          setNovo(false)
          toast.success('Tarefa criada no ADVBOX.')
        }}
      />

      {/* O crédito é resolvido AQUI, e não dentro da janela: é esta tela que tem
          os mapas de número e de apenso montados, e é aqui que a regra de "tarefa
          de apenso herda o crédito pai" já vale. */}
      <PeticaoModal
        open={!!peticaoDe}
        onClose={() => setPeticaoDe(null)}
        // TIPO **E** OBSERVAÇÃO. O tipo é o catálogo do ADVBOX ("Petição
        // simples") e quase nunca diz qual peça é; quem diz é a observação
        // ("Elaborar petição de sequestro dos valores"). Passando só o tipo, a
        // sugestão não achava nada em tarefa nenhuma — era o caso real que
        // apareceu no primeiro teste.
        descricao={[peticaoDe?.tipo, peticaoDe?.notes].filter(Boolean).join(' — ')}
        processo={peticaoDe ? resolveCredito(peticaoDe.processo) : null}
        // O crédito diz DE QUEM é a peça; o apenso, EM QUAIS AUTOS ela entra.
        apenso={peticaoDe ? resolveApenso(peticaoDe.processo ?? '') : null}
        numeroTarefa={peticaoDe?.processo ?? ''}
        // Chave do cache do panorama da IA: a análise é por TAREFA, não por
        // crédito — cada tarefa se escreve com um recorte diferente do processo.
        tarefaId={peticaoDe ? String(peticaoDe.id) : null}
      />

      {/* O mesmo crédito e o mesmo apenso da petição: de quem é o pedido, e em
          quais autos. */}
      <EmailDaTarefaModal
        open={!!emailDe}
        onClose={() => setEmailDe(null)}
        tarefa={emailDe}
        processo={emailDe ? resolveCredito(emailDe.processo) : null}
        apenso={emailDe ? resolveApenso(emailDe.processo ?? '') : null}
      />
    </div>
  )
}

function Avatar({ nome, className }: { nome: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'font-display grid h-[22px] w-[22px] flex-none place-items-center rounded-full bg-marca-suave text-xs font-semibold leading-none text-marca-texto',
        className,
      )}
    >
      {iniciais(nome)}
    </span>
  )
}

// ------------------------------------------------------------------- linha

function LinhaDaTarefa({
  tarefa: t,
  credito: cred,
  hoje,
  visao,
  aberta,
  onAlternar,
  onPeticao,
  onEmail,
}: {
  tarefa: TarefaAdvbox
  credito: Processo | null
  hoje: string
  visao: Visao
  aberta: boolean
  onAlternar: () => void
  onPeticao: () => void
  onEmail: () => void
}) {
  const dias = t.date_deadline ? diasAtePrazo(hoje, t.date_deadline) : null
  const prazo = dias !== null ? seloDoPrazo(dias) : null
  const tom: TomDoPrazo = prazo?.tom ?? 'neutro'
  // Na visão sem prazo, a coluna é "Desde": a data de entrada e a idade.
  const dataDaColuna = visao === 'fatais' ? t.date_deadline : dataDeEntrada(t)
  const data = dataCurta(dataDaColuna, hoje)
  const diasDaColuna = dataDaColuna ? diasAtePrazo(hoje, dataDaColuna) : null
  const rel = diasDaColuna !== null ? prazoCurto(diasDaColuna) : ''
  const tituloDoTipo = t.tipo ? sentenceCase(t.tipo) : 'Tarefa sem tipo'
  const resp = t.responsaveis ?? []
  const idDetalhe = `tarefa-${t.id}-detalhe`

  return (
    // `group`: a pasta e o copiar depois do número só aparecem no hover ou no
    // foco da linha (T2).
    <article
      aria-label={tituloDoTipo}
      className={cn(
        'group relative grid grid-cols-[28px_minmax(0,1fr)] gap-x-s2 gap-y-s1.5 border-b border-borda px-s3 py-s3 transition-colors last:border-b-0 hover:bg-superficie-2',
        'min-[900px]:col-span-full min-[900px]:grid-cols-subgrid min-[900px]:items-center min-[900px]:gap-x-s4 min-[900px]:py-s2',
        aberta && 'bg-superficie-2/50',
      )}
    >
      <button
        type="button"
        onClick={onAlternar}
        aria-expanded={aberta}
        aria-controls={idDetalhe}
        aria-label={`${aberta ? 'Fechar' : 'Abrir'} a tarefa ${tituloDoTipo}`}
        className="grid h-controle-sm w-controle-sm place-items-center self-start rounded-controle text-texto-3 hover:bg-superficie-3 hover:text-texto min-[900px]:self-center"
      >
        <ChevronRight className={cn('h-[16px] w-[16px] transition-transform', aberta && 'rotate-90')} aria-hidden />
      </button>

      {/* PRAZO (ou "Desde"): a data e, embaixo, quanto falta ou quanto passou —
          o único texto colorido da linha (T1). No celular, vira selo ao lado
          do tipo. */}
      <div className="hidden tabular-nums min-[900px]:block">
        {data ? (
          <>
            <span className="block text-corpo font-medium text-texto">{data}</span>
            {rel && (
              <span
                className={cn(
                  'block text-xs',
                  visao === 'fatais' ? cn('font-semibold', TOM_DO_TEXTO[tom]) : 'text-texto-3',
                )}
              >
                {rel}
              </span>
            )}
          </>
        ) : (
          <span className="text-texto-3">—</span>
        )}
      </div>

      <div className="min-w-0">
        <div className="flex min-w-0 flex-wrap items-center gap-x-s2 gap-y-s1">
          <button
            type="button"
            onClick={onAlternar}
            title={tituloDoTipo}
            className="min-w-0 truncate text-left text-corpo font-semibold text-texto hover:text-marca-texto"
          >
            {tituloDoTipo}
          </button>
          {/* O prazo por extenso para o leitor de tela. */}
          {prazo?.rel && <span className="sr-only">Prazo: {prazo.rel}.</span>}
          {visao === 'fatais' && (prazo?.rel || data) && (
            <span aria-hidden="true" className="min-[900px]:hidden">
              <Selo
                tom={tom}
                icone={tom === 'perigo' ? <X className={icSelo} /> : <Clock className={icSelo} />}
              >
                {prazo?.rel || data}
              </Selo>
            </span>
          )}
          {/* A PRIORIDADE COMO ÍCONE, SEM SELO (T1): só o Urgente leva cor, e é
              a do aviso. O nome por extenso no `title` e no leitor de tela. */}
          {t.urgent && (
            <span className="inline-flex items-center gap-s1 text-xs font-semibold text-aviso" title="Urgente">
              <Flame className="h-[14px] w-[14px]" aria-hidden="true" />
              Urgente
            </span>
          )}
          {t.important && (
            <span className="inline-flex items-center gap-s1 text-xs font-semibold text-texto-2" title="Importante">
              <Star className="h-[14px] w-[14px]" aria-hidden="true" />
              Importante
            </span>
          )}
        </div>
        {/* O NÚMERO E AS PARTES NUMA LINHA MIÚDA, como "processo · objeto" na
            Análise. O número é o mesmo componente da tela de Créditos: o clique
            leva à mesma pasta. A pasta e o copiar só no hover ou no foco (T2). */}
        <div className="mt-s0.5 min-w-0 text-xs text-texto-3 min-[900px]:truncate">
          {t.processo ? (
            <>
              <NumeroProcessoDrive
                processo={cred}
                numero={t.processo}
                className="font-medium tabular-nums text-texto-2"
                classeDoIcone={SO_NO_HOVER}
              />
              {/* COPIAR O NÚMERO (qualidade de vida): clicar nele abre a pasta, e
                  o duplo clique pega só um pedaço do CNJ. */}
              <BotaoCopiar
                valor={formatCNJ(t.processo)}
                rotulo="Copiar o número do processo"
                aviso="Número copiado."
                tamanho="linha"
                className={cn('-my-s1.5 align-middle', SO_NO_HOVER)}
              />
            </>
          ) : (
            'Sem processo'
          )}
          {cred && (cred.cedente || cred.cessionario) && (
            <>
              <span className="hidden min-[480px]:inline">{' · '}</span>
              <span className="block min-[480px]:inline">
                <Partes a={cred.cedente} b={cred.cessionario} />
              </span>
            </>
          )}
        </div>
      </div>

      {/* A OBSERVAÇÃO EM DUAS LINHAS; aberta, ela vai inteira para o detalhe. */}
      <div className="col-start-2 min-w-0 min-[900px]:col-start-auto">
        {!aberta &&
          (t.notes ? (
            <p className="line-clamp-2 break-words text-sm text-texto-2" title={t.notes.length > 140 ? t.notes : undefined}>
              {t.notes}
            </p>
          ) : (
            <span className="hidden text-sm text-texto-3 min-[900px]:inline">—</span>
          ))}
      </div>

      {/* NO CELULAR, os responsáveis e o botão numa linha embaixo; no computador,
          cada um na sua coluna (subgrid). */}
      <div className="col-start-2 flex items-center justify-between gap-s2 min-[900px]:contents">
        <div
          className="flex items-center -space-x-[3px]"
          title={resp.length ? resp.map(formatNome).join(', ') : 'Sem responsável'}
        >
          {resp.slice(0, 3).map((r, i) => (
            <Avatar key={i} nome={r} className="ring-2 ring-superficie" />
          ))}
          {resp.length > 3 && (
            <span className="grid h-[22px] min-w-[22px] place-items-center rounded-full bg-superficie-3 px-[4px] text-xs font-semibold leading-none text-texto-2 ring-2 ring-superficie">
              +{resp.length - 3}
            </span>
          )}
          <span className="sr-only">
            Responsáveis: {resp.length ? resp.map(formatNome).join(', ') : 'nenhum'}.
          </span>
        </div>
        {/* "GERAR PETIÇÃO" FANTASMA (T2): secundário em toda linha. Entre 900 e
            1280px, só o ícone (o nome no `title` e no leitor de tela). */}
        {/* AO LADO, O E-MAIL AO JUÍZO (07/12/2026): para a tarefa que se resolve
            com um pedido à serventia ou ao gabinete, e não com uma peça. */}
        <div className="flex items-center gap-s1 min-[900px]:justify-self-end">
          <Button
            size="sm"
            variant="ghost"
            title="Gerar petição"
            icon={<FileText className="h-[16px] w-[16px]" />}
            onClick={onPeticao}
          >
            <span className="min-[900px]:max-[1279px]:sr-only">Gerar petição</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            title="Gerar e-mail à serventia ou ao gabinete"
            icon={<Mail className="h-[16px] w-[16px]" />}
            onClick={onEmail}
          >
            <span className="min-[900px]:max-[1279px]:sr-only">Gerar e-mail</span>
          </Button>
        </div>
      </div>

      {aberta && (
        // O DETALHE, embaixo da coluna da tarefa: a observação inteira, as datas
        // e os responsáveis pelo nome.
        <div
          id={idDetalhe}
          className="col-start-2 min-w-0 pb-s1 min-[900px]:col-start-3 min-[900px]:col-end-[-1]"
        >
          {t.notes && (
            <p className="whitespace-pre-line break-words text-corpo text-texto">{t.notes}</p>
          )}
          <dl className={cn('flex flex-wrap gap-x-s5 gap-y-s1 text-xs text-texto-3', t.notes && 'mt-s2')}>
            {t.date_deadline && (
              <Dado rotulo="Prazo">
                {formatDate(t.date_deadline)}
                {prazo?.rel && <span className={TOM_DO_TEXTO[tom]}> ({prazo.rel})</span>}
              </Dado>
            )}
            {t.start_date && <Dado rotulo="Início">{formatDate(t.start_date)}</Dado>}
            {t.created_at && <Dado rotulo="Criada">{formatDate(t.created_at)}</Dado>}
            {!cred && t.processo && <Dado rotulo="Crédito">processo não cadastrado em Créditos</Dado>}
          </dl>
          {/* Responsáveis: um chip por pessoa — cada nome é uma unidade que não
              quebra; com vários, a quebra cai ENTRE chips. */}
          {resp.length > 0 && (
            <div className="mt-s2 flex flex-wrap gap-s1.5">
              {resp.map((r, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-s1.5 rounded-full bg-superficie-3 py-s0.5 pl-s0.5 pr-s2 text-xs font-medium text-texto-2"
                >
                  <Avatar nome={r} />
                  {formatNome(r)}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  )
}

function Dado({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex gap-s1">
      <dt>{rotulo}:</dt>
      <dd className="m-0 tabular-nums text-texto-2">{children}</dd>
    </div>
  )
}

// Opção do combobox: número do processo + descrição já resolvida
// (Cedente v. Cessionário, Requerimento administrativo, etc.).
interface LawOpt {
  id: number
  numero: string
  descricao: string
}


// ----------------------- Modal de criação -----------------------
export function NovaTarefaModal({
  open,
  onClose,
  onCreated,
  processoNumero,
}: {
  open: boolean
  onClose: () => void
  onCreated: () => void
  processoNumero?: string | null
}) {
  const toast = useToast()
  const qc = useQueryClient()
  const { profile, isAdmin } = useAuth()
  const [form, setForm] = useState<FormState>({ ...FORM_VAZIO })
  /**
   * O processo com que a janela ABRIU escolhida (o da publicação). Guardado à
   * parte porque chega depois, quando a lista do ADVBOX carrega — e o que a tela
   * preencheu sozinha não pode contar como alteração no "Descartar alterações?".
   */
  const [processoInicial, setProcessoInicial] = useState<number | null>(null)
  /** A data com que a janela abre: hoje, tirado A CADA ABERTURA (a tela vira o dia aberta). */
  const dataInicial = useMemo(() => (open ? hojeISO() : ''), [open])

  const opcoes = useQuery({
    queryKey: ['advbox-tarefas-options'],
    queryFn: () =>
      invokeFunction<Opcoes>('advbox-tarefas', { action: 'options' }),
    enabled: open,
    // Carrega uma vez e mantém no cache: o modal só mostra "Carregando…" na
    // primeira abertura, e depois reusa.
    //
    // 2 min, e não 30: com 30 minutos, o crédito recém-cadastrado não aparecia na
    // lista de processos do modal — e quem acabou de cadastrar vai justamente
    // criar a primeira tarefa dele. O cache continua evitando a tela de
    // carregamento; só o dado envelhece menos.
    staleTime: 2 * 60 * 1000,
    gcTime: Infinity,
  })

  // Resolve cada processo do ADVBOX contra os cadastros para exibir
  // "Cedente v. Cessionário" (Créditos) ou "Requerimento administrativo"
  // (Requerimentos), em vez do cliente "CREDIJURIS" devolvido pela API.
  const processos = processosCrud.useList()
  const requerimentos = requerimentosCrud.useList()
  const apensos = apensosCrud.useList()
  const lawOptions = useMemo<LawOpt[]>(() => {
    const credPorNum = new Map<string, string>()
    const credPorId = new Map<string, string>()
    for (const p of processos.data ?? []) {
      const desc = `${p.cedente || '—'} v. ${p.cessionario || '—'}`
      credPorId.set(p.id, desc)
      const d = dig(p.numero_cnj)
      if (d.length >= 15) credPorNum.set(d, desc)
    }
    const reqNums = new Set<string>()
    for (const r of requerimentos.data ?? []) {
      const d = dig(r.numero_protocolo)
      if (d.length >= 15) reqNums.add(d)
    }
    const apPorNum = new Map<
      string,
      { processo_id: string | null; requerimento_id: string | null }
    >()
    for (const a of apensos.data ?? []) {
      const d = dig(a.numero)
      if (d.length >= 15)
        apPorNum.set(d, {
          processo_id: a.processo_id,
          requerimento_id: a.requerimento_id,
        })
    }
    const descricao = (numero: string): string => {
      const d = dig(numero)
      const cred = credPorNum.get(d)
      if (cred) return cred
      if (reqNums.has(d)) return 'Requerimento administrativo'
      const ap = apPorNum.get(d)
      if (ap) {
        if (ap.processo_id && credPorId.has(ap.processo_id))
          return credPorId.get(ap.processo_id)!
        if (ap.requerimento_id) return 'Requerimento administrativo'
      }
      return ''
    }
    return (opcoes.data?.lawsuits ?? []).map((l) => ({
      id: l.id,
      numero: l.numero,
      descricao: descricao(l.numero),
    }))
  }, [opcoes.data, processos.data, requerimentos.data, apensos.data])

  // Ao fechar, limpa o formulário. Ao abrir a partir de uma publicação,
  // pré-seleciona o processo casando pelo número.
  useEffect(() => {
    if (!open) {
      setForm({ ...FORM_VAZIO })
      setProcessoInicial(null)
      return
    }
    // A DATA ABRE EM HOJE (qualidade de vida): é a resposta de quase toda tarefa
    // criada, e o campo é obrigatório. Continua editável; o prazo não ganha valor
    // padrão — prazo é decisão, não rotina. Não conta como alteração no
    // "Descartar alterações?" (ver `dataInicial` em lib/formularioDaTarefa.ts).
    setForm((f) => (f.start_date ? f : { ...f, start_date: dataInicial }))
    if (!processoNumero) return
    const d = dig(processoNumero)
    const found = lawOptions.find((o) => dig(o.numero) === d)
    if (found) {
      setForm((f) => (f.lawsuit_id ? f : { ...f, lawsuit_id: found.id }))
      setProcessoInicial((atual) => atual ?? found.id)
    }
  }, [open, lawOptions, processoNumero, dataInicial])

  const criar = useMutation({
    mutationFn: (lawsuitId: number) =>
      invokeFunction('advbox-tarefas', {
        action: 'create',
        lawsuits_id: lawsuitId,
        tasks_id: Number(form.tasks_id),
        start_date: form.start_date,
        date_deadline: form.date_deadline || null,
        from: Number(form.from),
        guests: form.guests,
        important: form.important,
        urgent: form.urgent,
        comments: form.comments || null,
      }),
    onSuccess: () => {
      // A LISTA DE TAREFAS SE ATUALIZA DAQUI (varredura C, 23/10/2026), e não de
      // quem abriu a janela: só a tela de Tarefas invalidava, e a tarefa criada
      // pela Publicação deixava o cache da lista para trás. Na janela, vale para
      // as duas portas sem cada uma ter de lembrar.
      void qc.invalidateQueries({ queryKey: ['advbox-tarefas'] })
      setForm({ ...FORM_VAZIO })
      onCreated()
    },
    onError: (e) => toast.error((e as Error).message),
  })

  // O QUE FALTA, JUNTO DO CAMPO (varredura C, 23/10/2026), como nos outros
  // formulários da plataforma: o toast dizia uma falta por vez, sumia em
  // segundos e não apontava o campo. O toast fica para o erro do ADVBOX.
  const [erros, setErros] = useState<Partial<Record<keyof FormState, string>>>({})
  useEffect(() => {
    if (!open) setErros({})
  }, [open])
  /** Muda o formulário e apaga o erro do campo mexido. */
  function alterar(campo: keyof FormState, mudanca: (f: FormState) => FormState) {
    setForm(mudanca)
    setErros((e) => (e[campo] ? { ...e, [campo]: undefined } : e))
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const faltas: Partial<Record<keyof FormState, string>> = {}
    if (!form.lawsuit_id) faltas.lawsuit_id = 'Escolha o processo na lista.'
    if (!form.tasks_id) faltas.tasks_id = 'Escolha o tipo de tarefa.'
    if (!form.start_date) faltas.start_date = 'Informe a data.'
    if (!form.from) faltas.from = 'Escolha o remetente.'
    if (form.guests.length === 0) faltas.guests = 'Escolha ao menos um responsável.'
    setErros(faltas)
    if (Object.keys(faltas).length > 0 || !form.lawsuit_id) return
    criar.mutate(form.lawsuit_id)
  }

  const users = opcoes.data?.users ?? []
  const tasks = opcoes.data?.tasks ?? []

  // ---------- Remetente ----------
  // Quem cria a tarefa é quem a envia, então o remetente não deveria ser uma
  // escolha. O vínculo com o ADVBOX é feito pelo NOME do perfil, porque não há
  // campo de id do ADVBOX em profiles — comparação sem acento e sem
  // maiúsculas para tolerar divergência de digitação.
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .trim()
      .toLowerCase()
  const meuUsuarioAdvbox = useMemo(() => {
    const nome = profile?.nome?.trim()
    if (!nome) return null
    return users.find((u) => norm(u.name) === norm(nome)) ?? null
  }, [users, profile?.nome])

  // Só o admin escolhe o remetente (cria tarefa em nome de outros). Para os
  // demais o remetente é sempre a própria pessoa, preenchido sozinho e sem
  // campo na tela.
  const escolheRemetente = isAdmin

  // Não-admin sem correspondência no ADVBOX fica impedido de criar: deixá-lo
  // escolher o remetente seria justamente permitir mandar tarefa em nome de
  // outra pessoa, que é o que esta regra existe para impedir.
  const semRemetente = !isAdmin && !meuUsuarioAdvbox

  useEffect(() => {
    if (!open || escolheRemetente || !meuUsuarioAdvbox) return
    setForm((f) => (f.from ? f : { ...f, from: String(meuUsuarioAdvbox.id) }))
  }, [open, escolheRemetente, meuUsuarioAdvbox])

  // "DESCARTAR ALTERAÇÕES?" (item "Novo" da amostra): fechar com algo escolhido
  // ou digitado pergunta antes. O que a tela preencheu sozinha não conta
  // (lib/formularioDaTarefa.ts, com teste).
  const dirty =
    open &&
    !semRemetente &&
    tarefaAlterada(form, { processoInicial, escolheRemetente, dataInicial })

  async function fechar() {
    if (dirty && !(await perguntarDescarte())) return
    onClose()
  }

  const opcoesProcesso = useMemo<OpcaoCombo[]>(
    () =>
      lawOptions.map((l) => ({
        id: l.id,
        titulo: formatCNJ(l.numero),
        subtitulo: l.descricao || null,
      })),
    [lawOptions],
  )
  const opcoesTarefa = useMemo<OpcaoCombo[]>(
    () => tasks.map((t) => ({ id: t.id, titulo: t.name })),
    [tasks],
  )
  const opcoesUsuario = useMemo<OpcaoCombo[]>(
    () => users.map((u) => ({ id: u.id, titulo: u.name })),
    [users],
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Nova tarefa"
      // FORMULÁRIO: 640px (auditoria visual, C8). Em 960px, os campos de data
      // esticavam até o dobro do que o valor pede.
      size="md"
      dirty={dirty}
      footer={
        <>
          <Button variant="ghost" onClick={fechar}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="form-nova-tarefa"
            loading={criar.isPending}
            disabled={semRemetente}
          >
            Criar tarefa
          </Button>
        </>
      }
    >
      {opcoes.isLoading ? (
        <Loading label="Carregando opções do ADVBOX…" />
      ) : opcoes.isError ? (
        <ErrorState
          message={(opcoes.error as Error)?.message}
          onRetry={() => opcoes.refetch()}
        />
      ) : semRemetente ? (
        <div className="space-y-1">
          <p className="text-corpo font-semibold text-texto">
            Perfil não encontrado no ADVBOX
          </p>
          <p className="text-corpo text-texto-2">
            {profile?.nome
              ? `O nome do seu perfil ("${profile.nome}") não corresponde a nenhum usuário do ADVBOX`
              : 'Seu perfil está sem nome cadastrado'}
            , e a tarefa precisa sair em seu nome. Peça a um administrador para
            acertar o nome em Configurações → Usuários, exatamente como aparece
            no ADVBOX.
          </p>
        </div>
      ) : (
        <form id="form-nova-tarefa" onSubmit={handleSubmit} className="grid gap-s4 sm:grid-cols-2">
          {/* O PROCESSO SÓ DA LISTA DO ADVBOX (crédito, requerimento ou apenso
              cadastrados aqui): texto digitado sem escolher não conta. */}
          <Field label="Processo" required error={erros.lawsuit_id} className="sm:col-span-2">
            <Combobox
              opcoes={opcoesProcesso}
              valor={form.lawsuit_id}
              onChange={(id) => alterar('lawsuit_id', (f) => ({ ...f, lawsuit_id: id }))}
              placeholder="Digite o número do processo…"
              vazio="Nenhum processo encontrado."
            />
          </Field>

          <Field label="Tipo de tarefa" required error={erros.tasks_id} className="sm:col-span-2">
            <Combobox
              opcoes={opcoesTarefa}
              valor={form.tasks_id ? Number(form.tasks_id) : null}
              onChange={(id) => alterar('tasks_id', (f) => ({ ...f, tasks_id: id ? String(id) : '' }))}
              placeholder="Digite parte do nome…"
              vazio="Nenhum tipo encontrado."
            />
          </Field>

          <Field label="Data" required error={erros.start_date}>
            <Input
              type="date"
              value={form.start_date}
              onChange={(e) => {
                const v = e.target.value
                alterar('start_date', (f) => ({ ...f, start_date: v }))
              }}
            />
          </Field>
          <Field label="Prazo">
            <Input
              type="date"
              value={form.date_deadline}
              onChange={(e) => setForm({ ...form, date_deadline: e.target.value })}
            />
          </Field>

          {/* Remetente só aparece para quem pode escolher: o admin, que cria em
              nome de outros, e quem não foi encontrado no ADVBOX pelo nome do
              perfil. Para o resto é sempre a própria pessoa, e um campo com uma
              resposta só é campo a menos para preencher. */}
          {escolheRemetente && (
            <Field label="Remetente" required error={erros.from}>
              <Combobox
                opcoes={opcoesUsuario}
                valor={form.from ? Number(form.from) : null}
                onChange={(id) => alterar('from', (f) => ({ ...f, from: id ? String(id) : '' }))}
                placeholder="Digite o nome…"
                vazio="Nenhum usuário encontrado."
              />
            </Field>
          )}

          <Field label="Responsáveis" required error={erros.guests} className={escolheRemetente ? undefined : 'sm:col-span-2'}>
            <MultiCombobox
              opcoes={opcoesUsuario}
              valores={form.guests}
              onChange={(ids) => alterar('guests', (f) => ({ ...f, guests: ids }))}
              placeholder="Digite o nome e escolha…"
              vazio="Nenhum usuário encontrado."
            />
          </Field>

          <div className="flex gap-s5 sm:col-span-2">
            <label className="flex min-h-[24px] cursor-pointer items-center gap-s2 text-corpo text-texto">
              <input
                type="checkbox"
                className="h-[16px] w-[16px] accent-marca"
                checked={form.important}
                onChange={(e) => setForm({ ...form, important: e.target.checked })}
              />
              <Star className="h-[16px] w-[16px] text-texto-2" aria-hidden="true" /> Importante
            </label>
            <label className="flex min-h-[24px] cursor-pointer items-center gap-s2 text-corpo text-texto">
              <input
                type="checkbox"
                className="h-[16px] w-[16px] accent-marca"
                checked={form.urgent}
                onChange={(e) => setForm({ ...form, urgent: e.target.checked })}
              />
              <Flame className="h-[16px] w-[16px] text-aviso" aria-hidden="true" /> Urgente
            </label>
          </div>

          <Field label="Descrição" className="sm:col-span-2">
            <Textarea
              rows={3}
              value={form.comments}
              onChange={(e) => setForm({ ...form, comments: e.target.value })}
            />
          </Field>
        </form>
      )}
    </Modal>
  )
}
