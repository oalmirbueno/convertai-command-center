import { useState } from "react";
import { saldoDaCobranca, saldoDaParcela } from "@/lib/clientes/situacaoDaCobranca";
import { todayBR } from "@/lib/dateBR";

type Saldo = {
  id: string; amount: number; paid_amount?: number | null; status: string;
  due_date: string; description?: string | null; competencia?: string | null;
  perdao_id?: string | null; currency?: string | null;
};
type Titular = {client_id: string | null; client?: {company_name?: string | null; full_name?: string | null} | null};
type Dados = {
  contas: (Saldo & Titular & {type: string})[];
  projetos: (Titular & {project?: {name?: string} | null; installments?: Saldo[] | null})[];
  hoje?: string;
} & ({admin: true; titular?: never} | {admin?: false; titular: string});
const dinheiro = (c: number) => (c / 100).toLocaleString("pt-BR", {style:"currency",currency:"BRL"});
const mes = (s: string) => s.slice(5,7) + "/" + s.slice(0,4);
const grupos = ["Mensalidades", "Adicionais", "Avulsos e parcelas"] as const;
type Linha = { id:string; nome:string; grupo:typeof grupos[number]; competencia:string; vence:string; valor:number };

export default function ConsultaCompetencias(props: Dados) {
  const {contas, projetos, hoje = todayBR()} = props;
  const [selecionado, selecionar] = useState("");
  const [atrasos, filtrar] = useState(false);
  const opcoes = new Map<string,string>();
  if (props.admin) for (const c of [...contas,...projetos]) {
    if (c.client_id) opcoes.set(c.client_id, c.client?.company_name || c.client?.full_name || opcoes.get(c.client_id) || "Sem nome");
  }
  const cliente = props.admin ? (opcoes.has(selecionado) ? selecionado : "") : props.titular;
  const nomes = [...opcoes.values()];
  const [ano, numero] = hoje.split("-").map(Number);
  const atual = hoje.slice(0,7);
  const proximo = new Date(Date.UTC(ano, numero, 1)).toISOString().slice(0,7);
  const linhas = new Map<string,Linha>();
  function incluir(s:Saldo, parcela:boolean, grupo:Linha["grupo"], nome:string) {
    // Uma baixa parcial em billing deixa um sucessor pendente. Na parcela, o saldo fica na própria linha.
    if (s.perdao_id || (s.currency && s.currency !== "BRL")) return;
    const valor = Math.round(100 * (parcela ? saldoDaParcela(s) : saldoDaCobranca(s)));
    if (!(valor > 0)) return;
    const id = (parcela ? "p:" : "b:") + s.id;
    linhas.set(id,{id,nome,grupo,valor,vence:s.due_date,competencia:(s.competencia || s.due_date).slice(0,7)});
  }
  if (cliente) {
    for (const c of contas) {
      if (c.client_id !== cliente || ["freela","ads_recharge"].includes(c.type)) continue;
      const grupo = ["renewal","plan_renewal"].includes(c.type) ? grupos[0] : c.type === "extra" ? grupos[1] : grupos[2];
      incluir(c,false,grupo,c.description || grupo);
    }
    for (const p of projetos) if (p.client_id === cliente) {
      for (const s of p.installments || []) incluir(s,true,grupos[2],[p.project?.name,s.description || "Parcela"].filter(Boolean).join(" · "));
    }
  }
  const todas = [...linhas.values()].sort((a,b)=>a.competencia.localeCompare(b.competencia)||a.vence.localeCompare(b.vence));
  const vencidas = todas.filter(l=>l.vence < hoje);
  const visiveis = atrasos ? vencidas : todas;
  const soma = (itens: Linha[]) => dinheiro(itens.reduce((n,l)=>n+l.valor,0));
  const noMes = (m: string) => todas.filter(l=>l.vence >= hoje && l.vence.startsWith(m));
  return <details className="rounded-2xl border border-border bg-card p-4">
    <summary className="cursor-pointer font-semibold">Saldos por competência</summary>
    <p className="my-2 text-sm text-muted-foreground">Somente saldos lançados em reais. Sem previsões, recargas ou serviços freelance. Quando falta a competência, usamos o mês do vencimento.{props.admin && " Esta consulta inclui todas as marcas e períodos do cliente."}</p>
    {props.admin && <select aria-label="Cliente da consulta" className="max-w-full rounded-lg border bg-background p-2" value={selecionado} onChange={e=>{selecionar(e.target.value);filtrar(false);}}>
      <option value="">Selecione um cliente</option>
      {[...opcoes].sort((a,b)=>a[1].localeCompare(b[1])).map(([id,nome])=><option key={id} value={id}>{nomes.indexOf(nome) === nomes.lastIndexOf(nome) ? nome : nome + " · " + id.slice(-8)}</option>)}
    </select>}
    {cliente && <>
      <div className="my-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-muted p-4">
          <span className="text-sm">Vencido até ontem</span>
          <strong className="block text-xl tabular-nums text-destructive">{soma(vencidas)}</strong>
        </div>
        {[atual, proximo].map(m=><div key={m} className="rounded-xl bg-muted p-4">
          <span className="text-sm">{m===atual ? "A vencer neste mês" : "Próximo mês"} · {mes(m)}</span>
          <strong className="block text-xl tabular-nums">{soma(noMes(m))}</strong>
        </div>)}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <strong>Por competência</strong>
        <label><input type="checkbox" checked={atrasos} onChange={e=>filtrar(e.target.checked)}/> Só atrasados</label>
      </div>
      {!visiveis.length && <p>Nenhum saldo nos lançamentos filtrados.</p>}
      {[...new Set(visiveis.map(l=>l.competencia))].map(m=><section className="mt-4 border-t pt-3" key={m}>
        <h3 className="font-semibold">Competência {mes(m)}</h3>
        {grupos.map(g=>{
          const itens = visiveis.filter(l=>l.competencia===m && l.grupo===g);
          return itens.length ? <div key={g} className="mt-3">
            <h4 className="text-sm font-medium text-muted-foreground">{g}</h4>
            {itens.map(l=><div key={l.id} className="flex flex-wrap justify-between gap-2 py-1 text-sm">
              <span className="min-w-0 break-words">{l.nome} · {l.vence<hoje?"Vencido":l.vence===hoje?"Vence hoje":"A vencer"} · {l.vence.slice(0,10).split("-").reverse().join("/")}</span>
              <strong className="tabular-nums">{dinheiro(l.valor)}</strong>
            </div>)}
          </div> : null;
        })}
      </section>)}
    </>}
  </details>;
}
