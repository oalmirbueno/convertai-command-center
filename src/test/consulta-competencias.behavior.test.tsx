import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Consulta from "@/components/financeiro/ConsultaCompetencias";

afterEach(cleanup);
const base = {client_id:"a",client:{company_name:"Exemplo A"},amount:400,due_date:"2026-12-22",status:"pending",type:"renewal"};
const contas = [
  {...base,id:"1",status:"partial",paid_amount:100},
  {...base,id:"2",amount:300,status:"partial",paid_amount:100},
  {...base,id:"3",amount:200,description:"Plano vigente"},
  {...base,id:"4",type:"extra",amount:25,competencia:"2026-11-01",description:"Apoio"},
  {...base,id:"5",type:"one_off",due_date:"2027-01-02",description:"Evento"},
  {...base,id:"6",type:"ads_recharge",description:"Anúncio"},
  {...base,id:"7",client_id:"b",client:{company_name:"Exemplo B"},description:"Outro titular"},
  {...base,id:"8",type:"freela",description:"Freela"},
  {...base,id:"9",status:"paid",description:"Pago"},
  {...base,id:"10",currency:"USD",description:"Dólar"},
];
const parcela={...base,id:"p1",status:"partial",paid_amount:100,description:"Parcela"};
const projetos=[{client_id:"a",project:{name:"Site"},installments:[parcela,parcela]},
 {client_id:"b",project:{name:"Privado B"},installments:[{...parcela,id:"p2"}]}];
const dados={contas,projetos,hoje:"2027-01-02"};
function abrir(){fireEvent.click(screen.getByText("Saldos por competência"));}
it("separa serviços, mantém competência anterior e usa o vencimento para o atraso",()=>{
 render(<Consulta {...dados} titular="a"/>); abrir();
 for(const s of ["Mensalidades","Adicionais","Competência 11/2026","Competência 12/2026","Competência 01/2027"])expect(screen.getByText(s)).toBeTruthy();
 expect(screen.getAllByText("Avulsos e parcelas")).toHaveLength(2);
 expect(screen.getByText(/Apoio · Vencido · 22.12.2026/)).toBeTruthy();
 expect(screen.getByText(/Evento · Vence hoje/)).toBeTruthy();
});
it("usa apenas o saldo sucessor e a parcela líquida uma vez, sem somar o que vence hoje",()=>{
 render(<Consulta {...dados} titular="a"/>); abrir();
 expect(screen.getByText("Vencido até ontem").parentElement?.textContent?.includes("525,00")).toBeTruthy();
 fireEvent.click(screen.getByLabelText("Só atrasados"));
 expect(screen.queryByText(/Evento/)).toBeNull();
 expect(screen.getAllByText(/Site · Parcela/)).toHaveLength(1);
});
it("não mistura titulares nem mostra ações ou itens excluídos",()=>{
 render(<Consulta {...dados} titular="a"/>); abrir();
 expect(screen.queryByText(/Outro titular|Privado B|Anúncio|Freela|Dólar|Pago|Perdoar/)).toBeNull();
 expect(screen.queryByRole("button")).toBeNull();
 expect(screen.queryByRole("combobox")).toBeNull();
});
it("no admin espera escolha e troca o titular sem carregar o filtro anterior",()=>{
 render(<Consulta {...dados} admin/>); abrir();
 expect(screen.queryByText(/Plano vigente/)).toBeNull();
 const pick=screen.getByLabelText("Cliente da consulta");
 fireEvent.change(pick,{target:{value:"a"}});fireEvent.click(screen.getByLabelText("Só atrasados"));
 fireEvent.change(pick,{target:{value:"b"}});
 expect(screen.queryByText(/Plano vigente/)).toBeNull();
 expect(screen.getByText(/Privado B/)).toBeTruthy();
 expect((screen.getByLabelText("Só atrasados") as HTMLInputElement).checked).toBe(false);
});
it("não projeta avulso nem parcela inexistente",()=>{
 render(<Consulta {...dados} titular="a" hoje="2027-02-02"/>); abrir();
 expect(screen.queryByText("Competência 02/2027")).toBeNull();
 expect(screen.getByText("Vencido até ontem").parentElement?.textContent?.includes("925,00")).toBeTruthy();
});
it("na virada dezembro/janeiro transfere o avulso lançado sem replicar mensalidade",()=>{
 const tela=render(<Consulta {...dados} titular="a" hoje="2026-12-31"/>); abrir();
 const total=(label:string)=>screen.getByText(label).nextElementSibling?.textContent;
 expect(total("Próximo mês · 01/2027")).toContain("400,00");
 expect(total("A vencer neste mês · 12/2026")).toContain("0,00");
 tela.rerender(<Consulta {...dados} titular="a" hoje="2027-01-01"/>);
 expect(total("A vencer neste mês · 01/2027")).toContain("400,00");
 expect(total("Próximo mês · 02/2027")).toMatch(/^R\$\s0,00$/);
 expect(total("Vencido até ontem")).toContain("525,00");
});
it("não mostra saldos de outro titular durante troca do portal",()=>{
 const tela=render(<Consulta {...dados} titular="a"/>); abrir();
 tela.rerender(<Consulta {...dados} titular="b"/>);
 expect(screen.queryByText(/Plano vigente|Site · Parcela/)).toBeNull();
 expect(screen.getByText(/Privado B/)).toBeTruthy();
});
it("identifica homônimos no seletor da administração",()=>{
 render(<Consulta admin projetos={[]} contas={[{...base,id:"1"},{...base,id:"2",client_id:"b"}]}/>); abrir();
 expect(screen.getByText("Exemplo A · a")).toBeTruthy();
 expect(screen.getByText("Exemplo A · b")).toBeTruthy();
});
