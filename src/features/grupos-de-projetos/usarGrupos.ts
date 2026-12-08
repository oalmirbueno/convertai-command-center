import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { textoDoErro } from "@/lib/mesa/api";
import { apagarGrupo, criarGrupo, criarSugeridos, moverVarios, registrarSemente, registroVazio, renomearGrupo, type GrupoSugerido, type ResultadoDaOperacao } from "./modelo";
import { atualizarRegistro, chaveDosGrupos, lerRegistro } from "./repositorio";
import type { RegistroDeGrupos } from "./tipos";

/** Sem o provedor de login (telas de teste, vitrines) ninguém é admin: a lista só mostra. */
function usePapelAdmin(): boolean {
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useAuth().profile?.role === "admin";
  } catch {
    return false;
  }
}

/**
 * Os grupos na tela: lê o registro (React Query), mostra na hora e grava em seguida.
 * Só admin altera: para os outros `podeEditar` é falso e as ações recusam sem tocar no banco.
 * Cada ação devolve o texto do erro (ou null quando deu certo) para a janela mostrar junto do campo.
 */
export function useGrupos() {
  const podeEditar = usePapelAdmin();
  const cliente = useQueryClient();
  const q = useQuery({ queryKey: chaveDosGrupos, queryFn: lerRegistro, staleTime: 30_000 });
  const registro: RegistroDeGrupos = q.data ?? registroVazio();

  const aplicar = useCallback(
    async (operacao: (r: RegistroDeGrupos) => ResultadoDaOperacao, sucesso?: string): Promise<string | null> => {
      if (!podeEditar) return "Só admin altera os grupos.";
      const anterior = (cliente.getQueryData(chaveDosGrupos) as RegistroDeGrupos | undefined) ?? registroVazio();
      const teste = operacao(anterior);
      if (teste.erro) return teste.erro;
      cliente.setQueryData(chaveDosGrupos, teste.registro);
      try {
        const gravado = await atualizarRegistro((r) => operacao(r).registro);
        cliente.setQueryData(chaveDosGrupos, gravado);
        if (sucesso) toast.success(sucesso);
        return null;
      } catch (e) {
        cliente.setQueryData(chaveDosGrupos, anterior);
        const frase = textoDoErro(e, "Não consegui salvar os grupos agora.");
        toast.error("Não deu para salvar os grupos", { description: frase });
        return frase;
      }
    },
    [cliente, podeEditar],
  );

  return {
    registro,
    podeEditar,
    carregando: q.isLoading,
    erro: q.isError ? textoDoErro(q.error, "Não consegui ler os grupos agora.") : null,
    recarregar: () => void q.refetch(),
    criar: (nome: string) => aplicar((r) => criarGrupo(r, nome), "Grupo criado"),
    renomear: (id: string, nome: string) => aplicar((r) => renomearGrupo(r, id, nome), "Grupo renomeado"),
    apagar: (id: string) => aplicar((r) => apagarGrupo(r, id), "Grupo apagado: os projetos foram para Sem grupo"),
    mover: (itens: string[], grupoId: string | null) => aplicar((r) => moverVarios(r, itens, grupoId)),
    criarSugeridos: (sugeridos: GrupoSugerido[]) => aplicar((r) => ({ registro: criarSugeridos(r, sugeridos) }), "Grupos sugeridos criados"),
    registrarSemente: (produtoId: string, projetoId: string, grupoId: string) =>
      aplicar((r) => {
        const rs = registrarSemente(r, produtoId, projetoId);
        return moverVarios(rs, [projetoId], grupoId);
      }),
  };
}

export type Grupos = ReturnType<typeof useGrupos>;
