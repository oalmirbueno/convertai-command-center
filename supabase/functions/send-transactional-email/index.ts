import * as React from 'npm:react@18.3.1'
import { renderAsync } from 'npm:@react-email/components@0.0.22'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders as corsDoSupabase } from 'npm:@supabase/supabase-js@2/cors'
import { TEMPLATES } from '../_shared/transactional-email-templates/registry.ts'
import {
  EMAIL_FROM_DOMAIN,
  EMAIL_SITE_NAME,
} from '../_shared/email-config.ts'
import { vinculoMinimo, vinculoValido, type VinculoDaCobranca } from '../check-renewals/modulos/titulo-renovacao.ts'

// Lembrete de cobrança: só o servidor manda, sempre preso a um título
// (a fila confere o título de novo antes do Resend).
const TEMPLATE_COM_VINCULO = 'billing-reminder'
// O navegador guarda a resposta do preflight (OPTIONS) em vez de perguntar de novo a cada chamada.
const corsHeaders = { ...corsDoSupabase, 'Access-Control-Max-Age': '7200' }

const FROM_LOCAL_PART = "notify"

// Generate a cryptographically random 32-byte hex token
function generateToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

// Um message_id previsivel a partir da idempotencyKey: a mesma chave gera o
// mesmo id, e e o id (nao a chave crua) que entra no log e vai ao provedor.
// email_send_log.message_id e TEXT, entao o hex de 64 chars cabe inteiro.
async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

async function messageIdFromIdempotencyKey(key: string): Promise<string> {
  return await sha256Hex(`idempotency:${key}`)
}

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !supabaseServiceKey) {
    console.error('Missing required environment variables')
    return new Response(
      JSON.stringify({ error: 'Server configuration error' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  // verify_jwt authenticates the JWT at the gateway, but it does not authorize
  // who may use a service-role mailer. Internal functions call with the service
  // key; browser callers must be authenticated staff.
  const supabase = createClient(supabaseUrl, supabaseServiceKey)
  const bearerMatch = req.headers.get('Authorization')?.match(/^Bearer\s+(\S+)$/i)
  const callerToken = bearerMatch?.[1]

  // Internal cron/server path. On projects with rotated signing keys the vault
  // service-role JWT is a valid gateway JWT but is not string-equal to the
  // runtime SUPABASE_SERVICE_ROLE_KEY and resolves to no user, so the checks
  // below would reject it. A shared x-cron-secret authorizes those internal
  // callers without weakening the staff path for browser callers.
  const cronSecret = Deno.env.get('CRON_SECRET')?.trim()
  const internalCron = Boolean(
    cronSecret && req.headers.get('x-cron-secret')?.trim() === cronSecret,
  )

  if (!callerToken && !internalCron) {
    return new Response(
      JSON.stringify({ error: 'Unauthorized' }),
      {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  if (!internalCron && callerToken !== supabaseServiceKey) {
    const { data: callerData, error: callerError } = await supabase.auth.getUser(callerToken)
    if (callerError || !callerData.user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      )
    }

    const { data: isStaff, error: staffError } = await supabase.rpc('is_staff', {
      _user_id: callerData.user.id,
    })
    if (staffError) {
      console.error('Failed to authorize transactional email caller', {
        callerId: callerData.user.id,
        error: staffError,
      })
    }
    if (staffError || isStaff !== true) {
      return new Response(
        JSON.stringify({ error: 'Forbidden' }),
        {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      )
    }
  }

  // Parse request body
  let templateName: string
  let recipientEmail: string
  let idempotencyKey: string
  let messageId: string
  // So ha deduplicacao quando o chamador mandou a chave: sem ela o id e
  // aleatorio e cada chamada e um envio novo, como sempre foi.
  let callerProvidedKey = false
  let templateData: Record<string, any> = {}
  let vinculoBruto: unknown = undefined
  try {
    const body = await req.json()
    templateName = body.templateName || body.template_name
    recipientEmail = body.recipientEmail || body.recipient_email
    const rawKey = body.idempotencyKey ?? body.idempotency_key
    if (typeof rawKey === 'string' && rawKey.trim().length > 0 && rawKey.length <= 512) {
      idempotencyKey = rawKey.trim()
      messageId = await messageIdFromIdempotencyKey(idempotencyKey)
      callerProvidedKey = true
    } else {
      messageId = crypto.randomUUID()
      idempotencyKey = messageId
    }
    if (body.templateData && typeof body.templateData === 'object') {
      templateData = body.templateData
    }
    vinculoBruto = body.vinculo
  } catch {
    return new Response(
      JSON.stringify({ error: 'Invalid JSON in request body' }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  if (!templateName) {
    return new Response(
      JSON.stringify({ error: 'templateName is required' }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  // 0. billing-reminder: só cron interno ou chave de serviço, e só com o
  // vínculo mínimo do título. O valor e o vencimento do e-mail saem do
  // vínculo, para o texto bater com o que a fila vai conferir.
  let vinculo: VinculoDaCobranca | null = null
  if (templateName === TEMPLATE_COM_VINCULO) {
    const chamadaDeServidor = internalCron || callerToken === supabaseServiceKey
    if (!chamadaDeServidor) {
      return new Response(
        JSON.stringify({ error: 'Forbidden' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }
    if (!vinculoValido(vinculoBruto)) {
      return new Response(
        JSON.stringify({ error: 'vinculo is required for billing-reminder' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }
    vinculo = vinculoMinimo(vinculoBruto)
    templateData = {
      ...templateData,
      amount: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(vinculo.amount),
      dueDate: `${vinculo.due_date.slice(8, 10)}/${vinculo.due_date.slice(5, 7)}/${vinculo.due_date.slice(0, 4)}`,
    }
  }

  // 1. Look up template from registry (early — needed to resolve recipient)
  const template = TEMPLATES[templateName]

  if (!template) {
    console.error('Template not found in registry', { templateName })
    return new Response(
      JSON.stringify({
        error: `Template '${templateName}' not found. Available: ${Object.keys(TEMPLATES).join(', ')}`,
      }),
      {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  // Resolve effective recipient: template-level `to` takes precedence over
  // the caller-provided recipientEmail. This allows notification templates
  // to always send to a fixed address (e.g., site owner from env var).
  const effectiveRecipient = template.to || recipientEmail

  if (!effectiveRecipient) {
    return new Response(
      JSON.stringify({
        error: 'recipientEmail is required (unless the template defines a fixed recipient)',
      }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  // 1b. Deduplicacao pela idempotencyKey: se este message_id ja esta na fila
  // (pending) ou ja saiu (sent), devolve o id existente e nao enfileira de
  // novo. Falha ao consultar nao bloqueia o envio: registra e segue.
  if (callerProvidedKey) {
    const { data: existingSend, error: dedupError } = await supabase
      .from('email_send_log')
      .select('status')
      .eq('message_id', messageId)
      .in('status', ['pending', 'sent'])
      .limit(1)
      .maybeSingle()

    if (dedupError) {
      console.error('Idempotency lookup failed; proceeding without dedup', {
        code: dedupError.code,
        messageId,
      })
    } else if (existingSend) {
      console.log('Transactional email deduplicated', {
        messageId,
        templateName,
        status: existingSend.status,
      })
      return new Response(
        JSON.stringify({
          success: true,
          queued: false,
          deduplicated: true,
          message_id: messageId,
          status: existingSend.status,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      )
    }
  }

  // 2. Check suppression list (fail-closed: if we can't verify, don't send)
  const { data: suppressed, error: suppressionError } = await supabase
    .from('suppressed_emails')
    .select('id')
    .eq('email', effectiveRecipient.toLowerCase())
    .maybeSingle()

  if (suppressionError) {
    console.error('Suppression check failed — refusing to send', {
      code: suppressionError.code,
      messageId,
    })
    return new Response(
      JSON.stringify({ error: 'Failed to verify suppression status' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  if (suppressed) {
    // Log the suppressed attempt
    await supabase.from('email_send_log').insert({
      message_id: messageId,
      template_name: templateName,
      recipient_email: effectiveRecipient,
      status: 'suppressed',
    })

    console.log('Email suppressed', { messageId, templateName })
    return new Response(
      JSON.stringify({ success: false, reason: 'email_suppressed' }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  // 3. Get or create unsubscribe token (one token per email address)
  const normalizedEmail = effectiveRecipient.toLowerCase()
  let unsubscribeToken: string

  // Check for existing token for this email
  const { data: existingToken, error: tokenLookupError } = await supabase
    .from('email_unsubscribe_tokens')
    .select('token, used_at')
    .eq('email', normalizedEmail)
    .maybeSingle()

  if (tokenLookupError) {
    console.error('Token lookup failed', {
      code: tokenLookupError.code,
      messageId,
    })
    await supabase.from('email_send_log').insert({
      message_id: messageId,
      template_name: templateName,
      recipient_email: effectiveRecipient,
      status: 'failed',
      error_message: 'Failed to look up unsubscribe token',
    })
    return new Response(
      JSON.stringify({ error: 'Failed to prepare email' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  if (existingToken && !existingToken.used_at) {
    // Reuse existing unused token
    unsubscribeToken = existingToken.token
  } else if (!existingToken) {
    // Create new token — upsert handles concurrent inserts gracefully
    unsubscribeToken = generateToken()
    const { error: tokenError } = await supabase
      .from('email_unsubscribe_tokens')
      .upsert(
        { token: unsubscribeToken, email: normalizedEmail },
        { onConflict: 'email', ignoreDuplicates: true }
      )

    if (tokenError) {
      console.error('Failed to create unsubscribe token', {
        error: tokenError,
      })
      await supabase.from('email_send_log').insert({
        message_id: messageId,
        template_name: templateName,
        recipient_email: effectiveRecipient,
        status: 'failed',
        error_message: 'Failed to create unsubscribe token',
      })
      return new Response(
        JSON.stringify({ error: 'Failed to prepare email' }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      )
    }

    // If another request raced us, our upsert was silently ignored.
    // Re-read to get the actual stored token.
    const { data: storedToken, error: reReadError } = await supabase
      .from('email_unsubscribe_tokens')
      .select('token')
      .eq('email', normalizedEmail)
      .maybeSingle()

    if (reReadError || !storedToken) {
      console.error('Failed to read back unsubscribe token after upsert', {
        code: reReadError?.code,
        messageId,
      })
      await supabase.from('email_send_log').insert({
        message_id: messageId,
        template_name: templateName,
        recipient_email: effectiveRecipient,
        status: 'failed',
        error_message: 'Failed to confirm unsubscribe token storage',
      })
      return new Response(
        JSON.stringify({ error: 'Failed to prepare email' }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      )
    }
    unsubscribeToken = storedToken.token
  } else {
    // Token exists but is already used — email should have been caught by suppression check above.
    // This is a safety fallback; log and skip sending.
    console.warn('Unsubscribe token already used but email not suppressed', {
      messageId,
    })
    await supabase.from('email_send_log').insert({
      message_id: messageId,
      template_name: templateName,
      recipient_email: effectiveRecipient,
      status: 'suppressed',
      error_message:
        'Unsubscribe token used but email missing from suppressed list',
    })
    return new Response(
      JSON.stringify({ success: false, reason: 'email_suppressed' }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    )
  }

  // 4. Render React Email template to HTML and plain text
  const html = await renderAsync(
    React.createElement(template.component, templateData)
  )
  const plainText = await renderAsync(
    React.createElement(template.component, templateData),
    { plainText: true }
  )

  // Resolve subject — supports static string or dynamic function
  const resolvedSubject =
    typeof template.subject === 'function'
      ? template.subject(templateData)
      : template.subject

  // 5. Enqueue the pre-rendered email for async processing by the dispatcher.
  // The dispatcher (process-email-queue) handles sending, retries, and rate-limit backoff.

  // Log pending BEFORE enqueue so we have a record even if enqueue crashes
  await supabase.from('email_send_log').insert({
    message_id: messageId,
    template_name: templateName,
    recipient_email: effectiveRecipient,
    status: 'pending',
  })

  const { error: enqueueError } = await supabase.rpc('enqueue_email', {
    queue_name: 'transactional_emails',
    payload: {
      message_id: messageId,
      to: effectiveRecipient,
      from: `${EMAIL_SITE_NAME} <${FROM_LOCAL_PART}@${EMAIL_FROM_DOMAIN}>`,
      sender_domain: EMAIL_FROM_DOMAIN,
      subject: resolvedSubject,
      html,
      text: plainText,
      purpose: 'transactional',
      label: templateName,
      idempotency_key: idempotencyKey,
      unsubscribe_token: unsubscribeToken,
      queued_at: new Date().toISOString(),
      ...(vinculo ? { vinculo } : {}),
    },
  })

  if (enqueueError) {
    console.error('Failed to enqueue email', {
      code: enqueueError.code,
      templateName,
      messageId,
    })

    await supabase.from('email_send_log').insert({
      message_id: messageId,
      template_name: templateName,
      recipient_email: effectiveRecipient,
      status: 'failed',
      error_message: 'Failed to enqueue email',
    })

    return new Response(JSON.stringify({ error: 'Failed to enqueue email' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }

  console.log('Transactional email enqueued', { messageId, templateName })

  // Nudge the dispatcher immediately with the service role so delivery never
  // depends on the pg_cron job being alive. If the nudge fails, the message
  // stays queued and the cron (when healthy) still picks it up: no loss.
  //
  // O chamador NAO espera o despachante: a chamada sai em segundo plano com
  // limite de 3 s. Quem processa a fila inteira e o process-email-queue; o
  // que importa aqui e so acordar ele. EdgeRuntime.waitUntil, quando existe,
  // mantem a promessa viva depois da resposta.
  const nudgeDispatcher = async () => {
    try {
      const nudge = await fetch(
        `${Deno.env.get('SUPABASE_URL')}/functions/v1/process-email-queue`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
            'Content-Type': 'application/json',
            // A chave de serviço do runtime não é JWT com role service_role
            // nas chaves novas: sem o segredo interno o despachante devolvia
            // 403 a cada e-mail (a fila só andava pelo cron).
            ...(cronSecret ? { 'x-cron-secret': cronSecret } : {}),
          },
          body: JSON.stringify({ trigger: 'post-enqueue', queue: 'transactional_emails' }),
          signal: AbortSignal.timeout(3_000),
        },
      )
      console.log('Dispatcher nudge status', { status: nudge.status, messageId })
    } catch (nudgeError) {
      console.error('Dispatcher nudge failed or timed out; queue retains the message', {
        messageId,
        error: nudgeError instanceof Error ? nudgeError.message : 'unknown',
      })
    }
  }
  const nudgePromise = nudgeDispatcher()
  const edgeRuntime = (globalThis as {
    EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void }
  }).EdgeRuntime
  edgeRuntime?.waitUntil?.(nudgePromise)

  return new Response(
    JSON.stringify({ success: true, queued: true, message_id: messageId }),
    {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  )
})
