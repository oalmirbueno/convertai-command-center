import type { Database } from "@/integrations/supabase/types";

type Row<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];
export type Lead = Pick<Row<"commercial_leads">, "id" | "name" | "company" | "organization_id" | "won_client_id" | "stage" | "archived_at" | "origin" | "created_at" | "closed_at" | "monthly_value" | "one_off_value"> & { produto_slug: string | null; entrada_recebida: number | null };
export type Profile = Pick<Row<"profiles">, "id" | "company_name" | "full_name" | "plan_status" | "plan_name" | "plan_value" | "overdue_since" | "created_at" | "deleted_at">;
export type Billing = Pick<Row<"billing">, "id" | "client_id" | "status" | "amount" | "paid_amount" | "paid_date" | "due_date" | "created_at" | "type">;
export type Organization = Pick<Row<"commercial_organizations">, "id" | "name">;
export type Onboarding = Pick<Row<"client_onboarding_items">, "id" | "client_id" | "template_item_id" | "is_done" | "is_skipped" | "created_at" | "completed_at">;
export type Template = Pick<Row<"service_checklist_items">, "id" | "label">;

// Contratos já versionados nas migrations de 25/10 e 05/11 (comercial),
// 13/11 (produto) e produto-do-lead. Ainda ausentes do types.ts gerado.
export type Charge = { id: string; lead_id: string | null; plano: string; plano_nome: string; valor: number; nome: string; situacao: string; vencimento: string | null; paga_em: string | null; created_at: string };
export type Handoff = { id: string; lead_id: string; tipo: string; situacao: string; repassado_em: string | null; created_at: string };
export type Account = { id: string; client_id: string | null; nome: string; plano_id: string; estado: string; atrasada_desde: string | null; criado_em: string; crm_ativo: boolean; email_ativo: boolean };
export type Message = { id: string; lead_id: string; direcao: string; canal: string; enviada_em: string };

type ReadTable<R> = { Row: R; Insert: never; Update: never; Relationships: [] };
export type ReadDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & { Tables: Omit<Database["public"]["Tables"], "commercial_leads"> & {
    commercial_leads: ReadTable<Lead>;
    comercial_cobrancas: ReadTable<Charge>;
    commercial_handoffs: ReadTable<Handoff>;
    produto_contas: ReadTable<Account>;
    commercial_lead_messages: ReadTable<Message>;
    vendas_eventos: ReadTable<{ id: string }>;
    vendas_integracoes: ReadTable<{ id: string }>;
  } };
};

export interface Snapshot {
  leads: Lead[];
  profiles: Profile[];
  charges: Charge[];
  handoffs: Handoff[];
  accounts: Account[];
  billing: Billing[];
  organizations: Organization[];
  onboarding: Onboarding[];
  messages: Message[];
  templates: Template[];
  counts: { events: number | null; integrations: number | null };
  warnings: string[];
}

export type ColumnId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type Risk = "inadimplente" | "atraso" | "sem resposta";
export type SlaTone = "neutro" | "amarelo" | "vermelho";
export interface Card {
  id: string;
  column: ColumnId;
  originColumn: ColumnId | null;
  company: string;
  firstName: string;
  products: string[];
  plan: string;
  value: number | null;
  valueType: string;
  paidAt: string | null;
  origin: string;
  owner: "Almir";
  nextAction: string;
  since: string | null;
  sinceSource: string;
  sla: SlaTone;
  risks: Risk[];
  tags: string[];
  withoutLead: boolean;
  leadIds: string[];
  clientId: string | null;
  charges: Charge[];
  billing: Billing[];
  handoffs: Handoff[];
  leads: Lead[];
  onboarding: Onboarding[];
  progress: { done: number; total: number; skipped: number };
}
