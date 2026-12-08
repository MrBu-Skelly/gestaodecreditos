// E-MAIL DAS TAREFAS (07/12/2026): o remetente, o nome no "De", a assinatura e a
// senha de app do Gmail dos e-mails que a IA redige nas Tarefas.
//
// Esta tela é só do administrador (a rota /configuracoes tem o guarda), e é só
// ele que grava (a policy de configuracao_email também exige admin). Os demais
// veem o remetente e a assinatura na própria janela do e-mail.
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { invokeFunction } from '@/lib/functions'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/Button'
import { Field, Input, Textarea } from '@/components/ui/Field'
import { Loading } from '@/components/ui/Table'
import { useToast } from '@/components/ui/Toast'
import { Aviso } from '@/components/operacional/Pecas'
import {
  ASSINATURA_PADRAO,
  assinaturaIncompleta,
  emailValido,
} from '../../../supabase/functions/_shared/emailDaTarefa.ts'
import { AvisoLeitura, CabecalhoSecao, CampoSegredo, DUAS_COLUNAS, GradeCampos, RodapeSecao, SeloIntegracao } from './comum'
import { configuradoDe, type ConsultaIntegracao } from './consultas'
import type { Pendencia } from './SecoesIntegracoes'

interface ConfiguracaoEmail {
  remetente: string
  remetente_nome: string
  assinatura: string
  atualizado_em: string | null
  atualizado_por: string | null
}

export function useConfiguracaoEmail() {
  return useQuery({
    queryKey: ['configuracao-email'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('configuracao_email')
        .select('remetente, remetente_nome, assinatura, atualizado_em, atualizado_por')
        .eq('id', 1)
        .maybeSingle()
      if (error) {
        // A tabela ainda não existe: a migração 0082 não rodou.
        if (/configuracao_email|schema cache|does not exist/i.test(error.message)) {
          throw new Error('A migração 0082 (e-mail das tarefas) ainda não foi aplicada no Supabase.')
        }
        throw new Error(error.message)
      }
      return (data as ConfiguracaoEmail | null) ?? null
    },
  })
}

export function SecaoEmail({ gmail, pendencia }: { gmail: ConsultaIntegracao; pendencia: Pendencia }) {
  const qc = useQueryClient()
  const toast = useToast()
  const { profile } = useAuth()
  const cfg = useConfiguracaoEmail()

  const [remetente, setRemetente] = useState('')
  const [nome, setNome] = useState('')
  const [assinatura, setAssinatura] = useState('')
  const [senha, setSenha] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [salvandoSenha, setSalvandoSenha] = useState(false)
  const [versaoSegredo, setVersaoSegredo] = useState(0)

  useEffect(() => {
    if (!cfg.data) return
    setRemetente(cfg.data.remetente)
    setNome(cfg.data.remetente_nome)
    setAssinatura(cfg.data.assinatura)
  }, [cfg.data])

  const conectado = configuradoDe(gmail.data)
  const contaDaSenha = (gmail.data?.config as { conta?: string | null } | null | undefined)?.conta ?? null
  const remetenteSalvo = cfg.data?.remetente ?? ''
  const senhaDeOutraConta = conectado && !!contaDaSenha && contaDaSenha.toLowerCase() !== remetenteSalvo.toLowerCase()

  async function salvar() {
    const r = remetente.trim()
    if (!emailValido(r)) {
      toast.error('Informe um e-mail de remetente válido.')
      return
    }
    if (!assinatura.trim()) {
      toast.error('A assinatura não pode ficar vazia.')
      return
    }
    setSalvando(true)
    try {
      const { error } = await supabase
        .from('configuracao_email')
        .update({
          remetente: r,
          remetente_nome: nome.trim(),
          assinatura: assinatura.trim(),
          atualizado_em: new Date().toISOString(),
          atualizado_por: profile?.nome || profile?.email || null,
        })
        .eq('id', 1)
      if (error) throw new Error(error.message)
      await qc.invalidateQueries({ queryKey: ['configuracao-email'] })
      void qc.invalidateQueries({ queryKey: ['email-tarefa-contexto'] })
      pendencia(false)
      toast.success(
        conectado && r.toLowerCase() !== (contaDaSenha ?? remetenteSalvo).toLowerCase()
          ? 'Salvo. O remetente mudou: informe a senha de app da nova conta para os envios voltarem a funcionar.'
          : 'Remetente e assinatura salvos.',
      )
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSalvando(false)
    }
  }

  async function salvarSenha() {
    if (!senha.trim()) {
      toast.error('Cole a senha de app do Gmail.')
      return
    }
    setSalvandoSenha(true)
    try {
      const r = await invokeFunction<{ ok: boolean; remetente: string }>('salvar-senha-gmail', { senha })
      setSenha('')
      setVersaoSegredo((v) => v + 1)
      await qc.invalidateQueries({ queryKey: ['integracoes', 'gmail'] })
      void qc.invalidateQueries({ queryKey: ['email-tarefa-contexto'] })
      pendencia(false)
      toast.success(`Gmail conectado: o login de ${r.remetente} foi testado e funcionou.`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSalvandoSenha(false)
    }
  }

  return (
    <>
      <CabecalhoSecao
        titulo="E-mail das tarefas"
        apoio="O remetente e a assinatura dos e-mails que a IA redige nas Tarefas, para a serventia ou o gabinete. Só o administrador altera; a equipe vê os dois na janela do e-mail."
        direita={
          <SeloIntegracao error={gmail.error} configurado={conectado} rotuloOk="Gmail conectado" rotuloSem="Gmail não conectado" />
        }
      />
      {cfg.error ? (
        <Aviso tom="perigo" className="mb-s4">
          {(cfg.error as Error).message}
        </Aviso>
      ) : null}
      <AvisoLeitura error={gmail.error} />

      {cfg.isLoading ? (
        <Loading />
      ) : (
        <>
          <GradeCampos>
            <Field label="Remetente" hint="A conta do Gmail de onde os e-mails saem.">
              <Input value={remetente} onChange={(e) => setRemetente(e.target.value)} inputMode="email" disabled={!cfg.data} />
            </Field>
            <Field label='Nome no "De"' hint="Aparece ao lado do endereço. Vazio = só o endereço.">
              <Input value={nome} onChange={(e) => setNome(e.target.value)} disabled={!cfg.data} />
            </Field>
            <Field
              label="Assinatura"
              className={DUAS_COLUNAS}
              hint={`Vai no fim de todo e-mail, logo abaixo do "Atenciosamente,". Padrão: ${ASSINATURA_PADRAO}`}
            >
              <Textarea value={assinatura} onChange={(e) => setAssinatura(e.target.value)} rows={3} disabled={!cfg.data} />
            </Field>
          </GradeCampos>
          {cfg.data && assinaturaIncompleta(assinatura) ? (
            <Aviso tom="aviso" className="mt-s3">
              A assinatura ainda tem a UF ou o número da OAB em branco — os e-mails sairão assim até você completar.
            </Aviso>
          ) : null}
          {cfg.data?.atualizado_por ? (
            <p className="mt-s2 text-xs text-texto-3">
              Alterado por {cfg.data.atualizado_por}
              {cfg.data.atualizado_em ? ` em ${new Date(cfg.data.atualizado_em).toLocaleString('pt-BR')}` : ''}.
            </p>
          ) : null}
          <RodapeSecao>
            <Button onClick={salvar} loading={salvando} disabled={!cfg.data}>
              Salvar remetente e assinatura
            </Button>
          </RodapeSecao>

          <h3 className="font-display mt-s6 mb-s2 text-base font-semibold text-texto">Conexão com o Gmail</h3>
          <p className="mb-s3 text-corpo text-texto-2">
            O envio usa uma <strong>senha de app</strong> da conta do remetente (não a senha normal). Na conta{' '}
            <strong>{remetenteSalvo || 'do remetente'}</strong>: ligue a verificação em duas etapas, gere a senha em{' '}
            <a
              href="https://myaccount.google.com/apppasswords"
              target="_blank"
              rel="noreferrer"
              className="text-marca-texto underline underline-offset-2"
            >
              myaccount.google.com/apppasswords
            </a>{' '}
            e cole aqui as 16 letras. O login é testado antes de gravar.
          </p>
          {senhaDeOutraConta ? (
            <Aviso tom="aviso" className="mb-s3">
              A senha gravada é de {contaDaSenha}, mas o remetente agora é {remetenteSalvo}. Informe a senha de app da nova
              conta — até lá, o envio falha.
            </Aviso>
          ) : null}
          <GradeCampos>
            <CampoSegredo
              key={versaoSegredo}
              rotulo="Senha de app do Gmail"
              configurado={conectado}
              lido={!gmail.error}
              dicaConfigurado={contaDaSenha ? `Conectada à conta ${contaDaSenha}. Preencha apenas para substituir.` : 'Já configurada. Preencha apenas para substituir.'}
              dicaNovo="16 letras, geradas em myaccount.google.com/apppasswords."
              valor={senha}
              aoMudar={setSenha}
            />
          </GradeCampos>
          <RodapeSecao>
            <Button onClick={salvarSenha} loading={salvandoSenha} disabled={!cfg.data}>
              Testar e salvar a senha
            </Button>
          </RodapeSecao>
        </>
      )}
    </>
  )
}
