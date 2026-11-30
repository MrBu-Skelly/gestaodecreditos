import React from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App'
import { AuthProvider } from './contexts/AuthContext'
import { ToastProvider } from './components/ui/Toast'
import { JanelaDeDescarte } from './components/layout/JanelaDeDescarte'
import { TituloDaAba } from './components/layout/TituloDaAba'
// TIPOGRAFIA DA CASA (refino visual, 30/11/2026): a Inter, uma família só, com
// o eixo óptico (opsz) — o desenho se ajusta ao tamanho: mais fechado no título,
// mais aberto no texto de 12px. VARIÁVEL e EMBUTIDA no bundle: um arquivo cobre
// todos os pesos, e nada depende de fonts.googleapis.com (o @import externo que
// havia aqui falhava em silêncio e derrubava o app no Segoe UI).
import '@fontsource-variable/inter/opsz.css'
import './index.css'
import { iniciarTema } from './lib/tema'

// O TEMA ESCOLHIDO (Claro, Escuro ou Do sistema). O script do index.html já pôs
// o atributo antes do primeiro desenho; daqui em diante quem cuida é o
// lib/tema.ts, que também acompanha a troca do sistema ao vivo.
iniciarTema()

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 30_000,
    },
  },
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <HashRouter>
        <AuthProvider>
          <ToastProvider>
            {/* O título da aba do navegador, em todo endereço (TituloDaAba). */}
            <TituloDaAba />
            <App />
            {/* "Descartar alterações?" de todas as telas (lib/descarte.ts). */}
            <JanelaDeDescarte />
          </ToastProvider>
        </AuthProvider>
      </HashRouter>
    </QueryClientProvider>
  </React.StrictMode>,
)
