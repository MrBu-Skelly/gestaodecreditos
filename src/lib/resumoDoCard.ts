// A LINHA RESUMIDA DO CARD na Análise de crédito (refino visual, 30/11/2026,
// aprovado pelo dono): o que decide vem antes do detalhe. Cada card vira uma
// linha de tabela — o valor da triagem, o devedor, a melhor cotação, a situação
// de cada fundo e o tempo na etapa — e abre no card inteiro, que não mudou.
//
// SÓ LEITURA DO QUE O CARD JÁ TRAZ. Nada aqui grava, recalcula preço ou muda
// regra. O valor e o devedor saem, nesta ordem, de onde a casa já os escreve
// (ver `valorDoCard` e `devedorDoCard`); as cotações são as que a precificação
// já lê (`propostasCadastradas`); a situação do fundo é a etiqueta
// (`situacaoDoFundo`). O deságio é uma conta de exibição, e só sobre o valor
// líquido validado — a mesma base do spread.
import { lerReais, type ValorDeCampo } from '../../supabase/functions/_shared/cotacaoDoFundo.ts'
import { liquidoValidadoDasNotas, type NotaComTexto } from '../../supabase/functions/_shared/liquidoDaOportunidade.ts'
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

// ------------------------------------------------------------ valor e devedor
//
// AS FONTES, NA ORDEM (revisão de 30/11/2026): a primeira versão lia só os campos
// de triagem do Kommo, e metade dos cards ficava com "—" — o do Sergio, em Em
// precificação, não tem triagem nenhuma, mas tem o valor validado e o devedor
// nas anotações.

type CardComNotas = Pick<KommoLead, 'raw'> & { notas?: readonly NotaComTexto[] | null }

/** De onde veio o valor da linha. */
export type FonteDoValor = 'oportunidade' | 'cotacao' | 'triagem'

export interface ValorDoCard {
  reais: number
  fonte: FonteDoValor
  /** A dica: o nome do valor e de onde ele saiu. */
  origem: string
}

/** As notas da mais nova para a mais antiga (sem data, por último). */
function maisNovasPrimeiro(notas: readonly NotaComTexto[] | null | undefined): NotaComTexto[] {
  const t = (n: NotaComTexto) => {
    const x = Date.parse(String(n.criado_em ?? ''))
    return Number.isFinite(x) ? x : -Infinity
  }
  return [...(notas ?? [])].sort((a, b) => t(b) - t(a))
}

/**
 * A base que a pessoa usou na última cotação com spread: a plataforma escreve
 * "…sobre o valor líquido validado de R$ 149.719,88" na anotação da etiqueta.
 */
const RE_BASE_DA_COTACAO = /valor l[ií]quido validado de (R\$\s*[\d.]+,\d{2})/i

/** "R$ 210.022,57 / R$ 37.062,81 (Spread de 15%)": a final e a comissão da cotação registrada. */
const RE_FINAL_E_COMISSAO = /(R\$\s*[\d.]+,\d{2})\s*\/\s*(R\$\s*[\d.]+,\d{2})\s*\(Spread/i

/**
 * A "BASE" ERA A PROPOSTA? Antes de a janela ter a exceção (07/12/2026), o time
 * digitava a proposta no campo do líquido, e a nota dizia "sobre o valor líquido
 * validado de" um número que era final + comissão. Esse número não é o líquido.
 */
function baseEraAProposta(texto: string, baseCentavos: number): boolean {
  const m = texto.match(RE_FINAL_E_COMISSAO)
  const final = m ? lerReais(m[1]) : null
  const comissao = m ? lerReais(m[2]) : null
  return final !== null && comissao !== null && Math.abs(final + comissao - baseCentavos) <= 2
}

/**
 * O VALOR DO CRÉDITO NA LINHA, da fonte mais confiável que o card tiver:
 *
 * 1. o VALOR LÍQUIDO VALIDADO da nota de oportunidade — a mesma nota que a
 *    janela da cotação usa como base do spread (`liquidoValidadoDasNotas`), mas
 *    com a leitura TOLERANTE (07/12/2026): a maioria das notas escreve o líquido
 *    junto da conta que o explica ("R$ 320.602,18 (bruto R$ … − …)"), e a
 *    leitura rígida da cotação deixava essas linhas com "—";
 * 2. a base da última cotação com spread, que a plataforma escreve na
 *    anotação da etiqueta ("sobre o valor líquido validado de R$ …");
 * 3. o "Valor negociado (triagem)" do Kommo, que o comercial preenche antes da
 *    análise — outro número, e a dica diz isso.
 */
export function valorDoCard(card: CardComNotas): ValorDoCard | null {
  const liquido = liquidoValidadoDasNotas(card.notas, { tolerante: true })
  if (liquido) {
    return {
      reais: liquido.centavos / 100,
      fonte: 'oportunidade',
      // A LINHA DA NOTA NA DICA: quando ela tem a conta junto, a pessoa confere
      // de onde o número saiu sem abrir o card.
      origem: `Valor líquido validado, da nota de oportunidade${liquido.data ? ` de ${liquido.data}` : ''}\n${liquido.trecho}`,
    }
  }
  for (const n of maisNovasPrimeiro(card.notas)) {
    const texto = String(n.texto ?? '')
    const m = texto.match(RE_BASE_DA_COTACAO)
    const centavos = m ? lerReais(m[1]) : null
    if (centavos && centavos > 0 && !baseEraAProposta(texto, centavos)) {
      return { reais: centavos / 100, fonte: 'cotacao', origem: 'Valor líquido validado, da anotação da última cotação' }
    }
  }
  const triagem = valorDaTriagem(card)
  if (triagem !== null) {
    return { reais: triagem, fonte: 'triagem', origem: 'Valor negociado (triagem), do campo do Kommo — não é o valor validado' }
  }
  return null
}

/** A linha "Ente devedor: …" de uma anotação (a de oportunidade, a do fundo). */
const RE_ENTE_DEVEDOR = /(?:^|\s)ente devedor\s*:\s*([^\r\n]+)/i

/**
 * O DEVEDOR NA LINHA: a linha "Ente devedor:" da anotação mais nova que a tiver
 * (a nota de oportunidade, a resposta do fundo); sem ela, o campo de triagem do
 * Kommo.
 */
export function devedorDoCard(card: CardComNotas): DevedorDaTriagem | null {
  for (const n of maisNovasPrimeiro(card.notas)) {
    const m = String(n.texto ?? '').match(RE_ENTE_DEVEDOR)
    // A LINHA ACABA NO PRÓXIMO RÓTULO quando a nota veio numa linha só ("Ente
    // Devedor: INSS Valor total atualizado R$ …").
    const nome = m?.[1].split(/\s+(?:valor|n[ºo°]\.?\s*processo|processo|cedente|nome)\b/i)[0].trim()
    if (nome) {
      const p = nome.match(/^(.*?)\s*\(([^()]*)\)\s*$/)
      return { nome: nomeLegivel((p ? p[1] : nome).trim() || nome), esfera: p ? p[2].trim().toLowerCase() || null : null }
    }
  }
  return devedorDaTriagem(card)
}
