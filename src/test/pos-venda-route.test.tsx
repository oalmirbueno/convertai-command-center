import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import AdminComercial from "@/pages/AdminComercial";

const legacy = vi.hoisted(() => vi.fn(() => { throw new Error("Hook legado montado no pós-venda"); }));
vi.mock("@/hooks/useSupabaseData", () => ({ useClients: legacy, useTeamMembers: legacy }));
vi.mock("@/features/pos-venda/PosVenda", () => ({ default: () => <div>Conteúdo isolado de pós-venda</div> }));

describe("rota do Comercial", () => {
  it("abre /comercial/pos-venda pela aba sem montar consultas legadas", async () => {
    render(<MemoryRouter initialEntries={["/comercial/pos-venda"]}><Routes><Route path="/comercial/:aba" element={<AdminComercial />} /></Routes></MemoryRouter>);
    expect(await screen.findByText("Conteúdo isolado de pós-venda")).toBeVisible();
    expect(legacy).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Pós-venda" })).toHaveAttribute("aria-current", "page");
  });
});
