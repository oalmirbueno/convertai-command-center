import { Painel, juntar, texto } from "@/components/sistema";
import {
  chaveDaCampanha, dataEmBrasilia, motivoDaLeitura, rotuloDaLeitura, semConfirmacao,
  type CampanhaLida, type ContaLida,
} from "@/lib/leituraDeAnuncios";

/**
 * Por que uma campanha não conta como ativa: a leitura de cada conta, com a
 * data da última coleta e o último status visto. A conta desligada aparece
 * mesmo sem campanha, porque a lista sai das contas, e não das campanhas.
 */
export default function LeituraDasContas({ contas, campanhas, agora, nomeDoCliente }: {
  contas: readonly ContaLida[];
  campanhas: readonly CampanhaLida[];
  agora: number;
  /** Só na visão de todos os clientes. */
  nomeDoCliente?: (clientId: string) => string;
}) {
  const perdidas = semConfirmacao(campanhas, agora);
  const linhas = contas.map((conta) => ({
    conta,
    campanhas: perdidas.filter((c) => c.client_id === conta.client_id && c.external_account_id === conta.external_account_id),
  }));
  // Na visão geral só entra quem precisa de atenção; as contas em dia viram um número.
  const visiveis = nomeDoCliente ? linhas.filter((l) => l.conta.estado !== "valida" || l.campanhas.length > 0) : linhas;
  const emDia = linhas.length - visiveis.length;
  if (linhas.length === 0) return null;

  return (
    <Painel semEspaco className="mt-3 overflow-hidden" titulo="Leitura das contas">
      <ul className="min-w-0 divide-y divide-border" aria-label="Leitura das contas de anúncio">
        {visiveis.map(({ conta, campanhas: daConta }) => {
          const quando = dataEmBrasilia(conta.ultima_coleta_em);
          return (
            <li key={`${conta.client_id}:${conta.external_account_id}`} className="min-w-0 px-4 py-2.5" data-leitura-da-conta={conta.estado}>
              <p className="flex min-w-0 items-center text-[13px]">
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                  {nomeDoCliente && <>{nomeDoCliente(conta.client_id)} · </>}
                  {/* Conta desligada fica sem nome: a tela não mostra dado de conta que não é mais lida. */}
                  {conta.estado === "coleta_desligada" ? "Conta de anúncios desligada" : conta.display_name || "Conta de anúncios"}
                </span>
                <span className={juntar("ml-2 shrink-0", conta.estado === "valida" ? "text-muted-foreground" : "font-medium text-warning")}>
                  {rotuloDaLeitura(conta.estado)}
                </span>
              </p>
              <p className={juntar(texto.auxiliar, "mt-0.5")}>
                {motivoDaLeitura(conta.estado)} {quando ? `Última coleta válida em ${quando} (Brasília).` : "Nenhuma coleta válida registrada."}
              </p>
              {daConta.map((c) => {
                const visto = dataEmBrasilia(c.updated_at);
                return (
                  <p key={chaveDaCampanha(c)} className={juntar(texto.auxiliar, "mt-0.5 break-words")}>
                    {c.name || c.campaign_id}: último status visto Ativa{visto ? ` em ${visto} (Brasília)` : ", sem data"}. Não confirmado agora.
                  </p>
                );
              })}
            </li>
          );
        })}
        {emDia > 0 && (
          <li className={juntar(texto.auxiliar, "px-4 py-2.5")}>
            {emDia} {emDia === 1 ? "conta com leitura válida" : "contas com leitura válida"}
          </li>
        )}
      </ul>
    </Painel>
  );
}
