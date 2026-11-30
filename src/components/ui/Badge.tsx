import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

type Tone =
  | 'gray'
  | 'green'
  | 'red'
  | 'yellow'
  | 'blue'
  | 'purple'
  | 'orange'
  // TRÊS TONS SEM SIGNIFICADO PRÓPRIO, para quando o que se colore é uma
  // etiqueta livre — o nome que o comercial deu à tag do Kommo, por exemplo.
  // Ali a cor não diz nada sobre estado; ela só precisa DISTINGUIR, e três
  // matizes não bastavam para meia dúzia de etiquetas.
  | 'teal'
  | 'pink'
  | 'indigo'
  /**
   * @deprecated Apelido de `yellow` (as mesmas classes). Código novo usa
   * `yellow` (auditoria visual, C6); fica para nada quebrar.
   */
  | 'amber'
  // PREENCHIDOS. Os sete tons acima são todos fundo pálido, e numa tela onde
  // vários campos viram selo eles acabam se parecendo — foi o que aconteceu com
  // espécie do requisitório e instrumento, os dois em azul e violeta. Estes dois
  // se distinguem por FORMA, não por matiz: fundo cheio se separa de qualquer
  // selo pálido mesmo em cor parecida. Reservados para a espécie.
  | 'tealSolid'
  | 'indigoSolid'

type Size = 'md' | 'sm'

// OS TONS QUE DIZEM ESTADO são tokens (os `.pill-*` da amostra: neutro, ok, aviso,
// ruim). Os de etiqueta livre — azul, violeta, laranja, verde-água, rosa, anil —
// são os TONS CATEGÓRICOS (`tom-*`): só distinguem um nome de outro. No claro
// valem exatamente as cores de antes (`.pill-tom-*`, estilo5.css); no escuro, a
// versão própria que a amostra traz. Ver index.css.
// O REFINO VISUAL (30/11/2026, aprovado pelo dono): UMA COR, UM SENTIDO.
//
// - OS TONS DE ESTADO (cinza, verde, vermelho, amarelo) continuam pálidos e
//   coloridos: eles DIZEM alguma coisa (cotado, reprovado, atenção).
// - OS TONS CATEGÓRICOS (azul, violeta, laranja, verde-água, rosa, anil e os
//   dois preenchidos da espécie) só DISTINGUEM um nome de outro — tribunal,
//   etiqueta livre, espécie. Antes eram selos inteiros coloridos, e a tela
//   virava um arco-íris em que cor nenhuma queria dizer nada. Agora são o selo
//   NEUTRO com uma bolinha da cor: a distinção continua, o ruído sai.
const tones: Record<Tone, string> = {
  gray: 'bg-superficie-3 text-texto-2 ring-transparent',
  green: 'bg-sucesso-fundo text-sucesso ring-transparent',
  red: 'bg-perigo-fundo text-perigo ring-transparent',
  yellow: 'bg-aviso-fundo text-aviso ring-transparent',
  amber: 'bg-aviso-fundo text-aviso ring-transparent',
  // O AZUL É O INFORMATIVO, e não um categórico (revisão de 30/11/2026): é o tom
  // do "Enviado ‹fundo›" (aguardando o fundo), e no selo neutro ele perdia o
  // sentido de "em andamento".
  blue: 'bg-info-fundo text-info ring-transparent',
  purple: 'bg-superficie text-texto-2 ring-borda-forte before:bg-tom-violeta-ponto',
  orange: 'bg-superficie text-texto-2 ring-borda-forte before:bg-tom-laranja-ponto',
  teal: 'bg-superficie text-texto-2 ring-borda-forte before:bg-tom-agua-cheio',
  pink: 'bg-superficie text-texto-2 ring-borda-forte before:bg-tom-rosa-ponto',
  indigo: 'bg-superficie text-texto-2 ring-borda-forte before:bg-tom-anil-cheio',
  // A ESPÉCIE (RPV, precatório) se distinguia por forma, com fundo cheio. Agora
  // é o mesmo selo neutro, com a bolinha e o texto principal (um pouco mais
  // forte que a etiqueta livre): continua sendo o selo que se acha primeiro.
  tealSolid: 'bg-superficie text-texto ring-borda-forte before:bg-tom-agua-cheio',
  indigoSolid: 'bg-superficie text-texto ring-borda-forte before:bg-tom-anil-cheio',
}

/** Os tons que levam a bolinha da cor (os categóricos). */
const COM_PONTO: ReadonlySet<Tone> = new Set([
  'purple', 'orange', 'teal', 'pink', 'indigo', 'tealSolid', 'indigoSolid',
])

// `md` COM 20PX DE ALTURA FIXA, 8px de lado e SEM QUEBRAR LINHA (auditoria
// visual, §0.8): o `px-2.5 py-1` de antes (7,5/3px) ficava fora da grade, e o
// selo quebrava em duas linhas nas tabelas a 1280px.
const sizes: Record<Size, string> = {
  md: 'h-[20px] px-s2 text-xs',
  sm: 'px-s1.5 py-s0.5 text-xs leading-none',
}

export function Badge({
  tone = 'gray',
  size = 'md',
  children,
  className,
}: {
  tone?: Tone
  size?: Size
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        // CANTO DE 4PX E PESO MÉDIO (refino visual): a pílula redonda e o
        // negrito faziam cada selo parecer um botão.
        'inline-flex items-center whitespace-nowrap rounded-selo font-medium ring-1 ring-inset',
        COM_PONTO.has(tone) &&
          "gap-s1.5 before:h-[6px] before:w-[6px] before:shrink-0 before:rounded-full before:content-['']",
        sizes[size],
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}
