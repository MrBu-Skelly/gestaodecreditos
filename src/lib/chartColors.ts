import { useTema, type Tema } from './tema'

/**
 * Cores dos gráficos (Recharts), as da amostra aprovada (graficos.js e
 * estilo2.css, `--series-*`). Use estas constantes em vez de hex soltos.
 *
 * EM HEX, E NÃO EM VARIÁVEL CSS, porque o Recharts escreve a cor como ATRIBUTO
 * do SVG (`fill="…"`, `stroke="…"`), e atributo não resolve `var(--x)` em todo
 * navegador. Os neutros repetem os tokens de `src/index.css` (`--borda`,
 * `--borda-forte`, `--texto-3`, `--texto`, `--superficie`): mudou um token lá,
 * mude aqui também (o contraste.test.ts confere). Por isso há DUAS listas, a do
 * claro e a do escuro, e a tela pega a do tema que se vê por `useCoresDoGrafico`.
 *
 * AS SÉRIES SÃO UMA PALETA CATEGÓRICA validada para daltonismo, em ORDEM FIXA:
 * a primeira série de qualquer gráfico é sempre azul, a segunda laranja.
 */
export const CHART = {
  /** Série principal (barras/linhas) — `--series-1` da amostra. */
  primary: '#2a78d6',
  /** Segunda série — `--series-2`. */
  secondary: '#eb6834',
  /** Terceira série — `--series-3`. */
  accent: '#1baf7a',
  /** Grade — o token `--borda` (#e3e3de). */
  grid: '#e3e3de',
  /** Eixo de base — `--borda-forte` (#cfcfc8). */
  axis: '#cfcfc8',
  /** Rótulo de eixo e de barra — `--texto-3` (#5e6776). */
  label: '#5e6776',
  /** Valor em destaque (ponta da linha) e título da dica — `--texto` (#0f1720). */
  ink: '#0f1720',
  /** Contorno do ponto final da linha — `--superficie`. */
  surface: '#ffffff',
  /** Paleta categórica, na ordem fixa da amostra. */
  series: ['#2a78d6', '#eb6834', '#1baf7a'],
} as const

export type CoresDoGrafico = { [K in keyof typeof CHART]: (typeof CHART)[K] extends readonly string[] ? readonly string[] : string }

/** O mesmo, no modo escuro: `[data-theme="dark"]` de estilo2.css e os tokens escuros. */
export const CHART_ESCURO: CoresDoGrafico = {
  primary: '#3987e5',
  secondary: '#d95926',
  accent: '#199e70',
  grid: '#232c38', // --borda
  axis: '#313c4b', // --borda-forte
  label: '#8a94a3', // --texto-3
  ink: '#e6eaf0', // --texto
  surface: '#11161d', // --superficie
  series: ['#3987e5', '#d95926', '#199e70'],
}

export function coresDoGrafico(tema: Tema): CoresDoGrafico {
  return tema === 'escuro' ? CHART_ESCURO : CHART
}

/** As cores do gráfico no tema que se vê (troca junto com o botão da lua). */
export function useCoresDoGrafico(): CoresDoGrafico {
  return coresDoGrafico(useTema().tema)
}
