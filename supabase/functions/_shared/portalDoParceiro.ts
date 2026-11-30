// O PORTAL DO PARCEIRO ESCREVE AQUI: as regras da `portal-criar-credito`.
//
// O Portal do Parceiro (repositório Portal-do-Parceiro/portal-parceiro) não toca
// no Kommo: ele chama a função, com um segredo de serviço, e a função cria o card
// como a equipe criaria — funil pelo tipo, título "<escritório> - <cedente>",
// campo `portal_escritorio`, nota com os dados e o ofício anexado. O contrato
// está em docs/contrato-sistema-gestao.md do portal, seção 4.
//
// MÓDULO PURO — sem `npm:` e sem `Deno.` —, então o vitest alcança tudo o que
// decide alguma coisa; o index.ts da função só faz as chamadas ao Kommo.

import { FUNIL_PRECATORIO_INTERNO } from './trilhasDoPrecatorio.ts'
import { formatarDocumento } from './oficioDoCredito.ts'
import { cnpjComDvValido, cpfComDvValido } from './qualificacaoDoCedente.ts'

/**
 * O funil de RPV. O mesmo número de `FUNIL_RPV` em src/lib/kommo.ts — que não
 * pode ser importado daqui (a Edge Function não alcança src/); um teste confere
 * que os dois não divergem.
 */
export const FUNIL_RPV_DO_PORTAL = 13901939

/**
 * O PRECATÓRIO NASCE NO INTERNO. É a trilha que a tela abre por padrão
 * (`SUBDIVISAO_PADRAO`); mandar ao Externo (fundos) é decisão da análise, que
 * move o card depois. O parceiro não sabe, na hora de subir, qual das duas é.
 */
export const FUNIL_DO_TIPO = { RPV: FUNIL_RPV_DO_PORTAL, Precatório: FUNIL_PRECATORIO_INTERNO } as const
export type TipoDoCredito = keyof typeof FUNIL_DO_TIPO

/**
 * HONORÁRIO NÃO É FUNIL, É NATUREZA. O ofício diz "RPV – honorários
 * sucumbenciais" ou "precatório de honorários" (`NaturezaDoBeneficio` em
 * oficioDoCredito.ts): o crédito vai ao funil do tipo, e a natureza vai na nota.
 */
export type NaturezaDoCredito = 'principal' | 'honorarios'

/** O nome do campo de texto que guarda a chave do escritório no card (a view 0079 lê por ele). */
export const CAMPO_ESCRITORIO = 'portal_escritorio'

/** A face mínima da política comercial 2/2026 (portal, migração 0005). */
export const FACE_MINIMA = 20_000

/** O ofício passa inteiro pela memória da função: um PDF, até 10 MB. */
export const OFICIO_MAX_BYTES = 10 * 1024 * 1024

export interface CreditoDoPortal {
  /** A chave (slug) do escritório no portal: vai para o campo `portal_escritorio`. */
  originadorChave: string
  /** O nome do escritório como a equipe o reconhece: vai no título do card. */
  escritorioNome: string
  tipo: TipoDoCredito
  natureza: NaturezaDoCredito
  cedenteNome: string
  /** Só dígitos, CPF ou CNPJ com o dígito verificador conferido. */
  cedenteDocumento: string
  numeroProcesso: string
  enteDevedor: string
  valorFace: number
  oficio: { nome: string; bytes: Uint8Array }
  /** O e-mail de quem subiu no portal: vai no rodapé da nota. */
  enviadoPor: string
}

export type Leitura = { ok: true; credito: CreditoDoPortal } | { ok: false; campos: string[] }

const texto = (v: unknown, max: number) => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''
  return s && s.length <= max ? s : null
}

const CNJ = /^\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}$/
const CHAVE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function base64ParaBytes(b64: string): Uint8Array | null {
  try {
    const bin = atob(b64)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

/** Um PDF começa com "%PDF-": a extensão no nome não basta. */
const ehPdf = (b: Uint8Array) => b.length > 5 && String.fromCharCode(...b.subarray(0, 5)) === '%PDF-'

/**
 * Lê o corpo da chamada. Devolve os campos com problema (os nomes do contrato),
 * nunca o valor recebido: o corpo tem CPF e não vai para log nem resposta.
 */
export function lerCredito(corpo: unknown): Leitura {
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as Record<string, unknown>
  const campos: string[] = []

  const originadorChave = typeof c.originador_chave === 'string' && CHAVE.test(c.originador_chave) ? c.originador_chave : null
  if (!originadorChave) campos.push('originador_chave')
  const escritorioNome = texto(c.escritorio_nome, 120)
  if (!escritorioNome) campos.push('escritorio_nome')
  const tipo = c.tipo === 'RPV' || c.tipo === 'Precatório' ? c.tipo : null
  if (!tipo) campos.push('tipo')
  const natureza = c.natureza === 'principal' || c.natureza === 'honorarios' ? c.natureza : null
  if (!natureza) campos.push('natureza')
  const cedenteNome = texto(c.cedente_nome, 200)
  if (!cedenteNome) campos.push('cedente_nome')
  const doc = typeof c.cedente_documento === 'string' ? c.cedente_documento.replace(/\D/g, '') : ''
  const docOk = doc.length === 11 ? cpfComDvValido(doc) : doc.length === 14 ? cnpjComDvValido(doc) : false
  if (!docOk) campos.push('cedente_documento')
  const numeroProcesso = typeof c.numero_processo === 'string' && CNJ.test(c.numero_processo.trim()) ? c.numero_processo.trim() : null
  if (!numeroProcesso) campos.push('numero_processo')
  const enteDevedor = texto(c.ente_devedor, 160)
  if (!enteDevedor) campos.push('ente_devedor')
  const valorFace = typeof c.valor_face === 'number' && Number.isFinite(c.valor_face) ? c.valor_face : NaN
  if (!(valorFace >= FACE_MINIMA) || valorFace > 1e12) campos.push('valor_face')
  const enviadoPor = texto(c.enviado_por, 200)
  if (!enviadoPor) campos.push('enviado_por')

  const of = (c.oficio && typeof c.oficio === 'object' ? c.oficio : {}) as Record<string, unknown>
  const nome = texto(of.nome, 180)
  // O base64 de 10 MB tem ~13,4 MB: corta antes de decodificar
  const b64 = typeof of.base64 === 'string' && of.base64.length <= Math.ceil(OFICIO_MAX_BYTES / 3) * 4 ? of.base64 : null
  const bytes = b64 ? base64ParaBytes(b64) : null
  if (!nome || !bytes || !ehPdf(bytes) || bytes.length > OFICIO_MAX_BYTES) campos.push('oficio')

  if (campos.length) return { ok: false, campos }
  return {
    ok: true,
    credito: {
      originadorChave: originadorChave!,
      escritorioNome: escritorioNome!,
      tipo: tipo!,
      natureza: natureza!,
      cedenteNome: cedenteNome!,
      cedenteDocumento: doc,
      numeroProcesso: numeroProcesso!,
      enteDevedor: enteDevedor!,
      valorFace,
      oficio: { nome: nome!.replace(/[\\/:*?"<>|]/g, '-'), bytes: bytes! },
      enviadoPor: enviadoPor!,
    },
  }
}

/** "Alfa Advocacia - Maria da Silva": o mesmo padrão dos cards de hoje (a view lê o prefixo). */
export const tituloDoCard = (c: CreditoDoPortal) => `${c.escritorioNome} - ${c.cedenteNome}`

const REAIS = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** A nota com os dados, como o comercial escreveria: a análise lê daqui sem ninguém redigitar. */
export function textoDaNota(c: CreditoDoPortal): string {
  return [
    'Crédito recebido pelo Portal do Parceiro.',
    '',
    `Escritório: ${c.escritorioNome}`,
    `Tipo: ${c.tipo}${c.natureza === 'honorarios' ? ' (honorários)' : ''}`,
    `Cedente: ${c.cedenteNome}`,
    `CPF/CNPJ: ${formatarDocumento(c.cedenteDocumento)}`,
    `Processo: ${c.numeroProcesso}`,
    `Ente devedor: ${c.enteDevedor}`,
    `Valor de face informado: ${REAIS.format(c.valorFace)}`,
    `Ofício: ${c.oficio.nome} (anexo)`,
  ].join('\n')
}

/** O autor da nota: quem subiu, pelo portal. */
export const autorDaNota = (c: CreditoDoPortal) => `${c.enviadoPor} (Portal do Parceiro)`

/** O corpo do POST /leads. Sem o id do campo (conta sem ele), o card nasce só com o título. */
export function corpoDoCard(c: CreditoDoPortal, idDoCampoEscritorio: number | null) {
  return [
    {
      name: tituloDoCard(c),
      price: Math.round(c.valorFace),
      pipeline_id: FUNIL_DO_TIPO[c.tipo],
      ...(idDoCampoEscritorio
        ? { custom_fields_values: [{ field_id: idDoCampoEscritorio, values: [{ value: c.originadorChave }] }] }
        : {}),
      _embedded: { tags: [{ name: 'Portal do Parceiro' }] },
    },
  ]
}

/**
 * O segredo confere, em tempo constante: compara os SHA-256 dos dois, byte a
 * byte, sem sair no primeiro diferente. Segredo vazio no ambiente recusa tudo.
 */
export async function segredoConfere(recebido: string | null, esperado: string | undefined): Promise<boolean> {
  if (!esperado || !recebido) return false
  const enc = new TextEncoder()
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(recebido)),
    crypto.subtle.digest('SHA-256', enc.encode(esperado)),
  ])
  const x = new Uint8Array(a)
  const y = new Uint8Array(b)
  let diferenca = 0
  for (let i = 0; i < x.length; i++) diferenca |= x[i] ^ y[i]
  return diferenca === 0
}
