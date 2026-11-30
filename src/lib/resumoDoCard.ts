// A LINHA RESUMIDA DO CARD na Análise de crédito (refino visual, 30/11/2026,
// aprovado pelo dono): o que decide vem antes do detalhe. Cada card vira uma
// linha de tabela — o valor da triagem, o devedor, a melhor cotação, a situação
// de cada fundo e o tempo na etapa — e abre no card inteiro, que não mudou.
//
// SÓ LEITURA DO QUE O CARD JÁ TRAZ. Nada aqui grava, recalcula preço ou muda
// regra: o valor e o devedor são os campos "Valor negociado (triagem)" e "Ente
// devedor (triagem)" que o comercial preenche no Kommo; as cotações são as que
// a precificação já lê (`propostasCadastradas`); a situação do fundo é a
// etiqueta (`situacaoDoFundo`). O deságio é uma conta de exibição sobre esses
// dois números, e a tela diz sobre qual base ele é feito.
import type { ValorDeCampo } from '../../supabase/functions/_shared/cotacaoDoFundo.ts'
import { FUNDOS_DA_PRECIFICACAO } from '../../supabase/functions/_shared/etiquetasDoFundo.ts'
import { propostasCadastradas, situacaoDoFundo } from './propostasDoCard'
import type { KommoLead } from './types'

/** O nome do campo do Kommo com o valor do crédito na triagem. */
export const CAMPO_VALOR_DA_TRIAGEM = 'Valor negociado (triagem)'
/** O nome do campo do Kommo com o ente devedor na triagem. */
export const CAMPO_DEVEDOR_DA_TRIAGEM = 'Ente devedor (triagem)'

type CardDoResumo = Pick<KommoLead, 'tags' | 'tags_em' | 'raw'>

/** O nome do campo como chave: sem caixa, sem acento, sem "&amp;". */
function chave(nome: unknown): string {
  return String(nome ?? '')
    .replace(/&amp;/g, '&')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase()
}

function valorDoCampo(campos: readonly ValorDeCampo[] | null | undefined, nome: string): unknown {
  const alvo = chave(nome)
  return (campos ?? []).find((c) => chave(c.field_name) === alvo)?.values?.[0]?.value
}

/**
 * O valor do crédito na triagem, em reais, ou null. O campo é numérico no Kommo
 * ("214223.19"); texto que não é número, zero ou negativo contam como ausente.
 */
export function valorDaTriagem(card: Pick<KommoLead, 'raw'>): number | null {
  const v = valorDoCampo(card.raw?.custom_fields_values, CAMPO_VALOR_DA_TRIAGEM)
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim()) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

export interface DevedorDaTriagem {
  /** "Estado de Goiás", sem o parêntese da esfera. */
  nome: string
  /** "estadual/direta", o que vinha entre parênteses — ou null. */
  esfera: string | null
}

/** Palavras que ficam minúsculas no meio do nome. */
const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o'])
/** Siglas que ficam em caixa alta. */
const SIGLAS = new Set(['inss', 'frgps', 'detran', 'ipesp', 'iss', 'sp', 'rj', 'df', 'ipe', 'iprev'])

/** "ESTADO DE GOIÁS" → "Estado de Goiás"; o que já vem em caixa mista fica como está. */
function nomeLegivel(t: string): string {
  if (t !== t.toUpperCase()) return t
  return t
    .toLowerCase()
    .split(/(\s+|-|\/)/)
    .map((p, i) => {
      if (SIGLAS.has(p)) return p.toUpperCase()
      if (i > 0 && MINUSCULAS.has(p)) return p
      return p.charAt(0).toUpperCase() + p.slice(1)
    })
    .join('')
}

/**
 * O devedor como o comercial o escreveu na triagem, em duas partes: o nome e a
 * esfera ("ESTADO DE GOIÁS (ESTADUAL/DIRETA)"). Null sem o campo.
 */
export function devedorDaTriagem(card: Pick<KommoLead, 'raw'>): DevedorDaTriagem | null {
  const v = valorDoCampo(card.raw?.custom_fields_values, CAMPO_DEVEDOR_DA_TRIAGEM)
  const t = typeof v === 'string' ? v.replace(/&amp;/g, '&').trim() : ''
  if (!t) return null
  const m = t.match(/^(.*?)\s*\(([^()]*)\)\s*$/)
  const nome = (m ? m[1] : t).trim()
  return { nome: nomeLegivel(nome || t), esfera: m ? m[2].trim().toLowerCase() || null : null }
}

export interface MelhorCotacao {
  fundo: string
  /** A proposta, em reais. */
  reais: number
}

/** A maior proposta legível entre os fundos, ou null se nenhum cotou com valor. */
export function melhorCotacao(card: Pick<KommoLead, 'tags' | 'tags_em' | 'raw'>): MelhorCotacao | null {
  let melhor: MelhorCotacao | null = null
  for (const l of propostasCadastradas(card)) {
    const c = l.cotacao?.proposta
    if (c === null || c === undefined) continue
    const reais = c / 100
    if (!melhor || reais > melhor.reais) melhor = { fundo: l.fundo, reais }
  }
  return melhor
}

/**
 * O deságio de uma proposta sobre o valor da triagem, como fração (0,28 = 28%),
 * ou null sem um dos dois. Proposta acima do valor dá deságio negativo, e ele
 * aparece assim: é informação, não erro.
 */
export function desagio(proposta: number | null | undefined, valor: number | null | undefined): number | null {
  if (!proposta || !valor || valor <= 0) return null
  return 1 - proposta / valor
}

/** O que a linha mostra de um fundo: a etiqueta que ele tem no card, ou nada. */
export type SituacaoNaLinha = 'cotado' | 'enviado' | 'reprovado' | 'erro' | 'sem'

const DO_ATO: Record<string, SituacaoNaLinha> = {
  Cotado: 'cotado',
  Enviado: 'enviado',
  Reprovado: 'reprovado',
  Erro: 'erro',
}

/** Cada fundo da precificação, NA ORDEM DA CASA, com a situação dele no card. */
export function situacaoDosFundos(card: CardDoResumo): { fundo: string; situacao: SituacaoNaLinha }[] {
  return FUNDOS_DA_PRECIFICACAO.map((fundo) => {
    const s = situacaoDoFundo(card, fundo)
    return { fundo, situacao: (s && DO_ATO[s.ato]) || 'sem' }
  })
}
