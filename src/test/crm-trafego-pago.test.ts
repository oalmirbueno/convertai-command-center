import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { ehTrafegoPago, passaNoFiltroDeOrigem, rotuloDaOrigem } from "@/lib/comercial/trafegoPago";

describe("CRM: tráfego pago", () => {
  it("reconhece a origem, a campanha de anúncio e o clique do anúncio", () => {
    expect(ehTrafegoPago({ origin: "trafego_pago" })).toBe(true);
    expect(ehTrafegoPago({ origin: "meta" })).toBe(true);
    expect(ehTrafegoPago({ origin: "manual", ads_campaign_id: "120250438369020438" })).toBe(true);
    expect(ehTrafegoPago({ origin: "site", origem_clique: { fbclid: "x" } })).toBe(true);
    expect(ehTrafegoPago({ origin: "site", origem_clique: { utm_source: "instagram", utm_medium: "paid_social" } })).toBe(true);
    expect(ehTrafegoPago({ origin: "site", origem_clique: { utm_source: "instagram", utm_medium: "bio" } })).toBe(false);
    expect(ehTrafegoPago({ origin: "indicacao" })).toBe(false);
    expect(ehTrafegoPago({ origin: "maquina_de_leads", ads_campaign_id: "  " })).toBe(false);
  });
  it("filtra e dá nome às origens", () => {
    expect(passaNoFiltroDeOrigem({ origin: "meta" }, "pago")).toBe(true);
    expect(passaNoFiltroDeOrigem({ origin: "meta" }, "outras")).toBe(false);
    expect(passaNoFiltroDeOrigem({ origin: "manual" }, "todas")).toBe(true);
    expect(rotuloDaOrigem("trafego_pago")).toBe("Tráfego pago (anúncio)");
    expect(rotuloDaOrigem("maquina_de_leads")).toBe("Máquina de leads");
  });
});
