import {beforeEach,describe,it,expect,vi} from 'vitest';
import {comercialEntradaNova,comercialCobrar} from '../../supabase/functions/mcp-server/modulos/comercial-fechar';
const fake=vi.hoisted(()=>({from:vi.fn(),pix:vi.fn(),chave:vi.fn()}));
vi.mock('../../supabase/functions/mcp-server/modulos/aceleriq-read-services.ts',()=>({db:()=>fake,isUuid:()=>true,READ_LIMITS:{queryTimeoutMs:100}}));
vi.mock('../../supabase/functions/_shared/chaves.ts',()=>({chave:fake.chave}));
vi.mock('../../supabase/functions/_shared/comercial-asaas.ts',()=>({planoPorId:()=>({id:'legado',mensal:1}),documentoValido:()=>true,criarCobrancaPix:fake.pix}));
vi.mock('../../supabase/functions/_shared/comercial-voz.ts',()=>({}));
vi.mock('../../supabase/functions/_shared/comercial-agenda.ts',()=>({}));
const ctx={dataScope:{unrestricted:true}} as never;
const whatsapp='00000000000';
const lead={whatsapp,id:'exemplo',qualificacao:{rota_v4:'rotas-v4/1'}};
const resultado={lead_id:null,criado:false,so_registrar:true,motivo:'v4_revisao_interna'};
describe('WhatsApp comercial em simulação sem transporte',()=>{
 beforeEach(()=>{vi.clearAllMocks()});
 it('com novo número e marcador V4 não cria lead por telefone',async()=>{
  for(const numero of [whatsapp,'00111111111']){
   expect(await comercialEntradaNova({whatsapp:numero,anuncio:{rota_v4:'growth.improviso'}},ctx)).toEqual(resultado);
  }
  expect(fake.from).not.toHaveBeenCalled();
 });
 it('mesmo telefone com legado e V4 não atribui nem mistura',async()=>{
  fake.from.mockReturnValue({select(){return this},ilike(){return this},is(){return this},limit:()=>({data:[{whatsapp,id:'legado'},lead]})});
  expect(await comercialEntradaNova({whatsapp},ctx)).toEqual(resultado);
  expect(fake.from).toHaveBeenCalledTimes(1);
 });
 it.each([false,true])('não usa preço ou desconto do legado, com_desconto=%s',async com_desconto=>{
  fake.from.mockReturnValue({select(){return this},eq(){return this},maybeSingle:()=>({data:lead})});
  await expect(comercialCobrar({lead_id:lead.id,plano:'legado',documento:'sintetico',nome:'Teste',com_desconto},ctx)).rejects.toThrow('V4');
  expect(fake.from).toHaveBeenCalledTimes(1);
  expect(fake.pix).not.toHaveBeenCalled();
  expect(fake.chave).not.toHaveBeenCalled();
 });
});

import {classificarEntradaV4,qualificacaoComRotaV4,montarMarcadorV4,qualificacaoDoRetorno,ROTAS_V4} from '@/lib/comercial/rotasV4';

it('formulário manual com outro telefone e outro ângulo preserva a primeira rota em todos os doze casos',()=>{
 for(const r of ROTAS_V4){
  const outra=ROTAS_V4.find(x=>x.oferta===r.oferta&&x.angulo!==r.angulo)!;
  const origem=montarMarcadorV4(r.id,'site')!;
  const q=qualificacaoComRotaV4({},origem,{empresa:'exemplo',necessidade:'novo portal'});
  const anterior={id:'teste',company:'Exemplo',whatsapp:'00000000000',qualificacao:q};
  const entrada={company:'Exemplo',whatsapp:'00111111111',necessidade:'Novo portal',rota:outra.id};
  const decisao=classificarEntradaV4(entrada,[anterior]);
  expect(decisao.tipo).toBe('retorno');
  const volta=montarMarcadorV4(outra.id,'indicacao')!;
  expect(qualificacaoDoRetorno(q,volta)).toMatchObject({rota_v4:origem,rota_v4_ultima:volta});
  expect(classificarEntradaV4({...entrada,whatsapp:anterior.whatsapp,necessidade:'trocar marca'},[anterior]).tipo).toBe('nova');
 }
});
