import { describe, expect, it, vi } from "vite-plus/test";

import { createMercadoPagoFinisher, parseMercadoPagoReturn } from "./mercado-pago-return";

describe("parseMercadoPagoReturn", () => {
    it("reads the code and state from the app return", () => {
        expect(parseMercadoPagoReturn("outlayr://mercadopago?code=abc123&state=state-1")).toStrictEqual({
            code: "abc123",
            kind: "code",
            state: "state-1",
        });
        expect(parseMercadoPagoReturn("/mercadopago?state=state-2&code=def456")).toStrictEqual({
            code: "def456",
            kind: "code",
            state: "state-2",
        });
    });

    it("treats a denied or incomplete return as a quiet cancel but still consumes it", () => {
        expect(parseMercadoPagoReturn("outlayr://mercadopago?error=denied&state=state-1")).toStrictEqual({
            kind: "canceled",
        });
        expect(parseMercadoPagoReturn("mercadopago?code=abc123")).toStrictEqual({ kind: "canceled" });
        expect(parseMercadoPagoReturn("outlayr://mercadopago")).toStrictEqual({ kind: "canceled" });
    });

    it("ignores links that are not the Mercado Pago return", () => {
        expect(parseMercadoPagoReturn("outlayr://budgets?code=abc&state=xyz")).toBeNull();
        expect(parseMercadoPagoReturn("/settings/integrations")).toBeNull();
        expect(parseMercadoPagoReturn("mercadopago/extra?code=abc&state=xyz")).toBeNull();
    });
});

describe("createMercadoPagoFinisher", () => {
    it("finishes one state once when both the browser result and the deep link report it", async () => {
        const finish = vi.fn(async () => {});
        const once = createMercadoPagoFinisher(finish);
        const first = once({ code: "abc123", state: "same-state" });
        const second = once({ code: "abc123", state: "same-state" });
        await Promise.all([first, second]);

        expect(finish).toHaveBeenCalledExactlyOnceWith({ code: "abc123", state: "same-state" });

        await once({ code: "def456", state: "other-state" });
        expect(finish).toHaveBeenCalledTimes(2);
    });

    it("keeps a failed finish from being called twice for the same state", async () => {
        const finish = vi.fn(async () => {
            throw new Error("finish failed");
        });
        const once = createMercadoPagoFinisher(finish);
        const first = once({ code: "abc123", state: "same-state" });
        const second = once({ code: "abc123", state: "same-state" });

        await expect(first).rejects.toThrow("finish failed");
        await expect(second).rejects.toThrow("finish failed");
        expect(finish).toHaveBeenCalledOnce();
    });
});
