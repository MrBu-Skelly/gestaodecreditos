/**
 * O CRÉDITO QUE CHEGA DO PORTAL DO PARCEIRO (portal-criar-credito): o que é
 * aceito, para que funil vai, como o card e a nota saem, e o segredo do serviço.
 * Sem rede: o index.ts da função só faz as chamadas ao Kommo.
 */
import { describe, expect, it } from 'vitest'
import { FUNIL_RPV } from '@/lib/kommo'
import { FUNIL_PRECATORIO_INTERNO } from '../../../supabase/functions/_shared/trilhasDoPrecatorio.ts'
import {
  corpoDoCard,
  FUNIL_RPV_DO_PORTAL,
  lerCredito,
  OFICIO_MAX_BYTES,
  segredoConfere,
  textoDaNota,
  tituloDoCard,
} from '../../../supabase/functions/_shared/portalDoParceiro.ts'

const PDF = Buffer.from('%PDF-1.4\n% ofício de teste\n').toString('base64')

const corpo = (mudar: Record<string, unknown> = {}) => ({
  originador_chave: 'alfa-advocacia',
  escritorio_nome: 'Alfa Advocacia',
  tipo: 'RPV',
  natureza: 'principal',
  cedente_nome: '  Maria   da Silva ',
  cedente_documento: '529.982.247-25',
  numero_processo: '0000001-00.2025.4.06.3800',
  ente_devedor: 'União',
  valor_face: 96_400,
  enviado_por: 'parceiro@alfa.example',
  oficio: { nome: 'oficio.pdf', base64: PDF },
  ...mudar,
})

const credito = (mudar: Record<string, unknown> = {}) => {
  const lido = lerCredito(corpo(mudar))
  if (!lido.ok) throw new Error(`recusado: ${lido.campos.join(', ')}`)
  return lido.credito
}

describe('lerCredito', () => {
  it('aceita o crédito completo, com os espaços arrumados e o documento só em dígitos', () => {
    const c = credito()
    expect(c.cedenteNome).toBe('Maria da Silva')
    expect(c.cedenteDocumento).toBe('52998224725')
    expect(new TextDecoder().decode(c.oficio.bytes)).toMatch(/^%PDF-/)
  })

  it('aceita CNPJ', () => {
    expect(credito({ cedente_documento: '11.222.333/0001-81' }).cedenteDocumento).toBe('11222333000181')
  })

  it.each([
    ['originador_chave', { originador_chave: 'Alfa Advocacia' }],
    ['tipo', { tipo: 'Honorário' }],
    ['natureza', { natureza: 'sucumbenciais' }],
    ['cedente_nome', { cedente_nome: '   ' }],
    ['cedente_documento', { cedente_documento: '529.982.247-24' }],
    ['numero_processo', { numero_processo: '00000010020254063800' }],
    ['ente_devedor', { ente_devedor: '' }],
    ['valor_face', { valor_face: 19_999.99 }],
    ['valor_face', { valor_face: '96400' }],
    ['enviado_por', { enviado_por: undefined }],
    ['oficio', { oficio: { nome: 'oficio.pdf', base64: Buffer.from('não é pdf').toString('base64') } }],
    ['oficio', { oficio: { nome: 'oficio.pdf', base64: '%%%' } }],
    ['oficio', { oficio: undefined }],
  ])('recusa %s inválido', (campo, mudar) => {
    const lido = lerCredito(corpo(mudar))
    expect(lido.ok).toBe(false)
    if (!lido.ok) expect(lido.campos).toEqual([campo])
  })

  it('recusa o ofício acima de 10 MB sem decodificar', () => {
    const grande = 'A'.repeat(Math.ceil(OFICIO_MAX_BYTES / 3) * 4 + 4)
    const lido = lerCredito(corpo({ oficio: { nome: 'oficio.pdf', base64: grande } }))
    expect(lido.ok).toBe(false)
  })

  it('corpo vazio lista todos os campos, sem ecoar valor nenhum', () => {
    const lido = lerCredito(null)
    expect(lido.ok).toBe(false)
    if (!lido.ok) expect(lido.campos).toHaveLength(11)
  })
})

describe('o card', () => {
  it('o funil de RPV do portal é o mesmo da plataforma', () => {
    expect(FUNIL_RPV_DO_PORTAL).toBe(FUNIL_RPV)
  })

  it('RPV vai ao funil de RPV; precatório nasce no Interno', () => {
    expect(corpoDoCard(credito(), null)[0].pipeline_id).toBe(FUNIL_RPV)
    expect(corpoDoCard(credito({ tipo: 'Precatório' }), null)[0].pipeline_id).toBe(FUNIL_PRECATORIO_INTERNO)
  })

  it('título no padrão dos cards de hoje, face no preço, etiqueta do portal', () => {
    const [card] = corpoDoCard(credito(), null)
    expect(card.name).toBe('Alfa Advocacia - Maria da Silva')
    expect(tituloDoCard(credito())).toBe(card.name)
    expect(card.price).toBe(96_400)
    expect(card._embedded.tags).toEqual([{ name: 'Portal do Parceiro' }])
    expect(card).not.toHaveProperty('custom_fields_values')
  })

  it('com o campo na conta, a chave do escritório vai nele', () => {
    const [card] = corpoDoCard(credito(), 4242)
    expect(card.custom_fields_values).toEqual([{ field_id: 4242, values: [{ value: 'alfa-advocacia' }] }])
  })

  it('a nota leva os dados formatados e a natureza quando é honorário', () => {
    const nota = textoDaNota(credito({ tipo: 'Precatório', natureza: 'honorarios' }))
    expect(nota).toContain('Tipo: Precatório (honorários)')
    expect(nota).toContain('CPF/CNPJ: 529.982.247-25')
    expect(nota).toContain('Processo: 0000001-00.2025.4.06.3800')
    expect(nota).toMatch(/Valor de face informado: R\$\s96\.400,00/)
  })
})

describe('segredoConfere', () => {
  it('só o segredo certo passa; sem segredo no ambiente, nada passa', async () => {
    expect(await segredoConfere('s3gr3do', 's3gr3do')).toBe(true)
    expect(await segredoConfere('s3gr3dO', 's3gr3do')).toBe(false)
    expect(await segredoConfere(null, 's3gr3do')).toBe(false)
    expect(await segredoConfere('', '')).toBe(false)
    expect(await segredoConfere('qualquer', undefined)).toBe(false)
  })
})
