import { useEffect, useRef } from "react";

/**
 * Janela (pop-up) grande e centralizada, com fundo escurecido. Fecha pelo X do
 * conteúdo, por Esc ou clicando fora. O conteúdo rola só por dentro (o fundo e o
 * canvas ficam parados). Usada para a etapa, o menu de etapas e o resumo: nada
 * abre na lateral.
 */
interface Props {
  rotulo: string;
  onFechar: () => void;
  larga?: boolean;
  dados?: Record<string, string>;
  children: React.ReactNode;
}

export default function Janela({ rotulo, onFechar, larga, dados, children }: Props) {
  const caixa = useRef<HTMLDivElement>(null);
  const fechar = useRef(onFechar);
  fechar.current = onFechar;
  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    caixa.current?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape" && e.key !== "Esc") return;
      // Uma prévia em tela grande aberta dentro da janela fecha primeiro.
      if (document.querySelector("[data-previa-em-tela-grande]")) return;
      e.preventDefault();
      e.stopPropagation();
      fechar.current();
    };
    window.addEventListener("keydown", tecla, true);
    return () => { window.removeEventListener("keydown", tecla, true); anterior?.focus?.(); };
  }, []);
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[#111]/30 p-3 backdrop-blur-[3px] sm:p-5"
      onPointerDown={(e) => { if (e.target === e.currentTarget) fechar.current(); }}
      data-janela-sobreposicao=""
    >
      <div
        ref={caixa}
        role="dialog"
        aria-modal="true"
        aria-label={rotulo}
        tabIndex={-1}
        className={`flex h-[88dvh] max-h-[88dvh] w-[90vw] flex-col overflow-hidden rounded-[28px] border border-white/70 bg-white/[0.92] text-[#111] shadow-[0_40px_120px_-30px_rgba(17,17,17,.55)] outline-none backdrop-blur-2xl ${larga ? "max-w-[1720px]" : "max-w-[860px]"}`}
        data-janela=""
        {...dados}
      >
        {children}
      </div>
    </div>
  );
}
