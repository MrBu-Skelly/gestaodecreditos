import { describe, it, expect } from 'vitest'
import { agruparSemPrazo, contarPorResponsavel, grupoSemPrazo } from '../prazoDasTarefas'

describe('grupoSemPrazo', () => {
  it('corta em 7 e 30 dias', () => {
    expect(grupoSemPrazo(-3)).toBe('recentes')
    expect(grupoSemPrazo(0)).toBe('recentes')
    expect(grupoSemPrazo(7)).toBe('recentes')
    expect(grupoSemPrazo(8)).toBe('no_mes')
    expect(grupoSemPrazo(30)).toBe('no_mes')
    expect(grupoSemPrazo(31)).toBe('antigas')
  })
})

describe('agruparSemPrazo', () => {
  const hoje = '2026-12-07'
  const t = (id: number, d: string | null) => ({ id, d })
  it('separa pela idade, a mais nova primeiro, e a sem data vai para as antigas', () => {
    const g = agruparSemPrazo(
      [t(1, '2026-12-01'), t(2, '2026-12-06 10:00:00'), t(3, '2026-11-20'), t(4, null), t(5, '2026-09-01'), t(6, '2026-10-01')],
      hoje,
      (x) => x.d,
    )
    expect(g.recentes.map((x) => x.id)).toEqual([2, 1])
    expect(g.no_mes.map((x) => x.id)).toEqual([3])
    expect(g.antigas.map((x) => x.id)).toEqual([6, 5, 4])
  })
})

describe('contarPorResponsavel', () => {
  it('conta cada pessoa uma vez por tarefa, da que mais tem para a que menos tem', () => {
    const r = contarPorResponsavel([
      { responsaveis: ['NATÁLIA', 'LEONARDO'] },
      { responsaveis: ['NATÁLIA', 'NATÁLIA'] },
      { responsaveis: ['ANTÔNIO'] },
      { responsaveis: null },
    ])
    expect(r).toEqual([
      { nome: 'NATÁLIA', qtd: 2 },
      { nome: 'ANTÔNIO', qtd: 1 },
      { nome: 'LEONARDO', qtd: 1 },
    ])
  })
})
