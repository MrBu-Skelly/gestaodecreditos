// A linha resumida do card na Análise de crédito (refino visual, 30/11/2026):
// só leitura do que o card já traz — o valor e o devedor da triagem, a melhor
// cotação e a situação de cada fundo.
import { describe, it, expect } from 'vitest'
import {
  desagio,
  devedorDaTriagem,
  melhorCotacao,
  situacaoDosFundos,
  valorDaTriagem,
} from '@/lib/resumoDoCard'
import type { KommoLead } from '@/lib/types'

type Card = Pick<KommoLead, 'tags' | 'tags_em' | 'raw'>

const card = (campos: { field_name: string; values: { value: unknown }[] }[], tags: string[] = []): Card => ({
  tags,
  tags_em: null,
  raw: { custom_fields_values: campos },
})

describe('valorDaTriagem', () => {
  it('lê o campo numérico do Kommo', () => {
    expect(valorDaTriagem(card([{ field_name: 'Valor negociado (triagem)', values: [{ value: '214223.19' }] }]))).toBe(214223.19)
  })
  it('acha o campo sem ligar para caixa e acento', () => {
    expect(valorDaTriagem(card([{ field_name: 'VALOR NEGOCIADO (TRIAGEM)', values: [{ value: 1000 }] }]))).toBe(1000)
  })
  it('sem campo, vazio, zero ou texto: null', () => {
    expect(valorDaTriagem(card([]))).toBeNull()
    expect(valorDaTriagem({ raw: null })).toBeNull()
    expect(valorDaTriagem(card([{ field_name: 'Valor negociado (triagem)', values: [{ value: '' }] }]))).toBeNull()
    expect(valorDaTriagem(card([{ field_name: 'Valor negociado (triagem)', values: [{ value: '0' }] }]))).toBeNull()
    expect(valorDaTriagem(card([{ field_name: 'Valor negociado (triagem)', values: [{ value: 'a combinar' }] }]))).toBeNull()
  })
})

describe('devedorDaTriagem', () => {
  it('separa o nome da esfera e deixa o nome legível', () => {
    expect(devedorDaTriagem(card([{ field_name: 'Ente devedor (triagem)', values: [{ value: 'ESTADO DE GOIÁS (ESTADUAL/DIRETA)' }] }]))).toEqual({
      nome: 'Estado de Goiás',
      esfera: 'estadual/direta',
    })
  })
  it('mantém sigla em caixa alta', () => {
    expect(
      devedorDaTriagem(card([{ field_name: 'Ente devedor (triagem)', values: [{ value: 'INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS (FEDERAL/INDIRETA)' }] }]))?.nome,
    ).toBe('Instituto Nacional do Seguro Social - INSS')
  })
  it('o que já vem em caixa mista fica como está', () => {
    expect(devedorDaTriagem(card([{ field_name: 'Ente devedor (triagem)', values: [{ value: 'Estado De Goias (ESTADUAL/DIRETA)' }] }]))?.nome).toBe(
      'Estado De Goias',
    )
  })
  it('sem parêntese, sem esfera; sem campo, null', () => {
    expect(devedorDaTriagem(card([{ field_name: 'Ente devedor (triagem)', values: [{ value: 'União' }] }]))).toEqual({ nome: 'União', esfera: null })
    expect(devedorDaTriagem(card([]))).toBeNull()
  })
})

describe('melhorCotacao', () => {
  it('a maior proposta legível, em reais, e de qual fundo', () => {
    const c = card([
      { field_name: 'BTG', values: [{ value: 'R$ 284.542,58 / R$ 10.000,00' }] },
      { field_name: 'Precatur', values: [{ value: 'R$ 296.913,99 / Spread' }] },
    ])
    expect(melhorCotacao(c)).toEqual({ fundo: 'Precatur', reais: 296913.99 })
  })
  it('sem cotação com valor: null', () => {
    expect(melhorCotacao(card([]))).toBeNull()
    expect(melhorCotacao(card([{ field_name: 'BTG', values: [{ value: 'vão responder amanhã' }] }]))).toBeNull()
  })
})

describe('desagio', () => {
  it('é a fração que a proposta deixa de fora do valor', () => {
    expect(desagio(72, 100)).toBeCloseTo(0.28)
  })
  it('sem um dos dois: null', () => {
    expect(desagio(null, 100)).toBeNull()
    expect(desagio(72, null)).toBeNull()
    expect(desagio(72, 0)).toBeNull()
  })
})

describe('situacaoDosFundos', () => {
  it('todos os fundos, na ordem da casa, com a etiqueta de cada um', () => {
    const s = situacaoDosFundos(card([], ['Cotado BTG', 'Reprovado PJus', 'Enviado PrecPago', 'Erro Domus']))
    const porFundo = Object.fromEntries(s.map((x) => [x.fundo, x.situacao]))
    expect(porFundo.BTG).toBe('cotado')
    expect(porFundo.PJus).toBe('reprovado')
    expect(porFundo.PrecPago).toBe('enviado')
    expect(porFundo.Domus).toBe('erro')
    expect(s.every((x) => ['cotado', 'enviado', 'reprovado', 'erro', 'sem'].includes(x.situacao))).toBe(true)
  })
  it('sem etiqueta, "sem"', () => {
    expect(situacaoDosFundos(card([])).every((x) => x.situacao === 'sem')).toBe(true)
  })
})
