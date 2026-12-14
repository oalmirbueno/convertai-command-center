import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cabecalhosDoEmailInterno } from "./modulos/email-interno.ts";
import { corpoDoLembrete, executarCiclo, type StatusDoLembrete } from "./modulos/ciclo.ts";
import type { PerfilDaCobranca, VinculoDaCobranca } from "./modulos/titulo-renovacao.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Max-Age": "7200",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const CRON_SECRET =
    Deno.env.get("CRON_SECRET") ??
    Deno.env.get("OPS_WEBHOOK_SECRET") ?? "";
  const provided =
    req.headers.get("x-cron-secret") ??
    req.headers.get("x-webhook-secret") ?? "";
  if (!CRON_SECRET || provided !== CRON_SECRET) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Todo admin humano (antes: um só, sorteado por get_admin_user_id, que
    // caía no admin temporário e deixava o dono sem o aviso). Robô e conta
    // apagada ficam de fora.
    const { data: adminRoles } = await supabase
      .from("user_roles")
      .select("user_id")
      .eq("role", "admin");
    const adminIdsBrutos = Array.from(new Set(((adminRoles as { user_id: string }[] | null) ?? []).map((r) => r.user_id)));
    const { data: adminProfiles } = adminIdsBrutos.length
      ? await supabase.from("profiles").select("id, email, deleted_at").in("id", adminIdsBrutos)
      : { data: [] as { id: string; email: string | null; deleted_at: string | null }[] };
    const adminIds = ((adminProfiles as { id: string; email: string | null; deleted_at: string | null }[] | null) ?? [])
      .filter((p) => !p.deleted_at && !/^n8n@/i.test(p.email ?? ""))
      .map((p) => p.id);
    if (adminIds.length === 0) {
      return new Response(JSON.stringify({ error: "No admin found" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const today = new Date();
    const todayStr = today.toISOString().split("T")[0];

    // Lembrete ao cliente, sempre preso a um título (vínculo mínimo). O
    // send-transactional-email só aceita o vínculo do cron interno e a fila
    // confere o título de novo antes do Resend.
    const sendBillingEmail = async (
      c: PerfilDaCobranca,
      vinculo: VinculoDaCobranca,
      status: StatusDoLembrete,
      milestone: string,
      extra: Record<string, unknown>
    ) => {
      if (!c.email) return;
      try {
        // x-cron-secret: sem ele o send-transactional-email devolvia 401
        // e o lembrete ao cliente não saía (ver modulos/email-interno.ts).
        const { error: envioErro } = await supabase.functions.invoke("send-transactional-email", {
          headers: cabecalhosDoEmailInterno(),
          body: corpoDoLembrete(c, vinculo, status, milestone, extra),
        });
        if (envioErro) console.warn("billing email failed", c.id, envioErro.message);
      } catch (e) {
        console.warn("billing email failed", c.id, e);
      }
    };

    // O que já foi avisado hoje, por pessoa: rodar duas vezes no mesmo dia
    // não repete o aviso.
    const { data: existingNotifs } = await supabase
      .from("notifications")
      .select("user_id, message")
      .in("user_id", adminIds)
      .eq("notification_type", "billing")
      .gte("created_at", todayStr + "T00:00:00Z");

    const existingMessages = new Set(
      ((existingNotifs as { user_id: string; message: string }[] | null) || []).map((n) => `${n.user_id}|${n.message}`)
    );

    const notifications: Array<Record<string, string>> = [];
    const avisarAdmins = (message: string, link: string) => {
      for (const adminId of adminIds) {
        const chave = `${adminId}|${message}`;
        if (existingMessages.has(chave)) continue;
        existingMessages.add(chave);
        notifications.push({ user_id: adminId, message, notification_type: "billing", link });
      }
    };

    const resultado = await executarCiclo({
      supabase,
      agora: today,
      enviarEmail: sendBillingEmail,
      avisarAdmins: (mensagem, link) => avisarAdmins(mensagem, link),
      registrar: (msg, dados) => console.warn(msg, dados ?? {}),
    });

    if (notifications.length > 0) {
      await supabase.from("notifications").insert(notifications);
    }

    return new Response(
      JSON.stringify({
        sent: notifications.length,
        upcoming: resultado.upcoming,
        expired: resultado.expired,
        paused_projects: resultado.paused_projects,
        skipped: resultado.ignorados,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
