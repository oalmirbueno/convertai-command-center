import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CompanyAvatar, greeting } from "@/features/pos-venda/BoardUi";

describe("apresentação do pós-venda", () => {
  it.each([
    ["2026-12-10T03:00:00Z", "Bom dia"],
    ["2026-12-10T14:59:00Z", "Bom dia"],
    ["2026-12-10T15:00:00Z", "Boa tarde"],
    ["2026-12-10T20:59:00Z", "Boa tarde"],
    ["2026-12-10T21:00:00Z", "Boa noite"],
    ["2026-12-11T02:59:00Z", "Boa noite"],
  ])("saudação usa São Paulo para %s", (now, expected) => {
    expect(greeting(Date.parse(now))).toBe(expected);
  });
  it("avatar tem iniciais determinísticas e não repete o nome para leitor de tela", () => {
    const { rerender } = render(<CompanyAvatar name="Empresa fictícia" />);
    const avatar = screen.getByText("EF");
    const tone = avatar.className;
    expect(avatar).toHaveAttribute("aria-hidden", "true");
    rerender(<CompanyAvatar name="Empresa fictícia" />);
    expect(screen.getByText("EF").className).toBe(tone);
  });
});
