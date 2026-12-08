// Grava a SENHA DE APP do Gmail do remetente dos e-mails das tarefas. Exclusivo
// do admin. A senha fica em integracao_gmail_secret (sem acesso pelo cliente).
//
// ANTES DE GRAVAR, O LOGIN É TESTADO no SMTP do Gmail (porta 465) com o
// remetente de Configurações: senha errada, de outra conta ou colada pela
// metade é recusada AQUI, junto do campo, e não no primeiro envio de alguém.
//
// { senha }        grava (testando antes)
// { remover: true } apaga a senha — os envios param até gravar outra
// @deno-types="npm:@types/nodemailer@6.4.17"
import nodemailer from 'npm:nodemailer@6.9.16'
import { corsHeaders, jsonResponse } from '../_shared/cors.ts'
import { getCaller, isAdmin, serviceClient } from '../_shared/auth.ts'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const svc = serviceClient()
    const caller = await getCaller(req)
    if (!(await isAdmin(caller, svc))) {
      return jsonResponse({ error: 'Acesso restrito ao administrador.' }, 403)
    }

    const body = (await req.json().catch(() => ({}))) as { senha?: unknown; remover?: unknown }

    if (body.remover === true) {
      await svc.from('integracao_gmail_secret').delete().eq('id', 1)
      await marcar(svc, false)
      return jsonResponse({ ok: true })
    }

    // O Google mostra a senha de app em quatro grupos de quatro letras, com
    // espaços: o que vale são as 16 letras.
    const senha = String(body.senha ?? '').replace(/\s+/g, '')
    if (!/^[a-zA-Z]{16}$/.test(senha)) {
      return jsonResponse(
        {
          error:
            'A senha de app do Google tem 16 letras (ela aparece em quatro grupos de quatro). ' +
            'Não é a senha normal da conta: gere em myaccount.google.com/apppasswords.',
        },
        400,
      )
    }

    const { data: cfg } = await svc.from('configuracao_email').select('remetente').eq('id', 1).maybeSingle()
    const remetente = (cfg?.remetente as string | undefined)?.trim() || 'juridicocredijuris@gmail.com'

    const transporte = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: remetente, pass: senha },
      connectionTimeout: 20_000,
      greetingTimeout: 20_000,
      socketTimeout: 30_000,
    })
    try {
      await transporte.verify()
    } catch (e) {
      const err = e as { code?: string; responseCode?: number; message?: string }
      const recusada = err?.code === 'EAUTH' || err?.responseCode === 535
      return jsonResponse(
        {
          error: recusada
            ? `O Gmail recusou o login de ${remetente} com esta senha. Confira se a senha de app foi gerada ` +
              'nesta mesma conta (com a verificação em duas etapas ligada).'
            : `Não foi possível falar com o Gmail para testar a senha: ${err?.message ?? String(e)}`,
        },
        400,
      )
    } finally {
      transporte.close()
    }

    const { error } = await svc.from('integracao_gmail_secret').upsert(
      { id: 1, senha_app: senha, atualizado_em: new Date().toISOString(), atualizado_por: caller?.id ?? null },
      { onConflict: 'id' },
    )
    if (error) return jsonResponse({ error: error.message }, 400)
    await marcar(svc, true, remetente)

    return jsonResponse({ ok: true, remetente })
  } catch (err) {
    return jsonResponse({ error: (err as Error).message }, 500)
  }
})

/** Marca na config não secreta (a que a tela lê) se o Gmail está conectado, e de qual conta. */
async function marcar(svc: ReturnType<typeof serviceClient>, configurado: boolean, conta?: string) {
  const { data: integ } = await svc.from('integracoes').select('config').eq('servico', 'gmail').maybeSingle()
  const config = { ...(integ?.config ?? {}), configurado, conta: configurado ? conta ?? null : null }
  await svc.from('integracoes').upsert({ servico: 'gmail', config, ativo: configurado }, { onConflict: 'servico' })
}
