import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { Payment } from "./api";
import { movementsOf } from "./transform";
import type { Direction } from "./transform";

const PAID_AT = "2026-12-20T12:00:00.000-04:00";
const UPDATED_AT = "2026-12-22T12:00:00.000-04:00";

type Fields = Partial<Record<keyof typeof Payment.fields, unknown>>;

const decode = Schema.decodeUnknownOption(Payment);

const payment = (fields: Fields) =>
    decode({
        currency_id: "BRL",
        date_approved: PAID_AT,
        date_created: PAID_AT,
        date_last_updated: UPDATED_AT,
        id: 1,
        operation_type: "regular_payment",
        payer: { id: "999" },
        payment_type_id: "credit_card",
        statement_descriptor: "MERPAGO*CAFE",
        status: "approved",
        transaction_amount: 100,
        transaction_details: { net_received_amount: 95, total_paid_amount: 112.5 },
        ...fields,
    });

const read = (fields: Fields = {}, direction: Direction = "paid") =>
    movementsOf(Option.getOrThrow(payment(fields)), {
        accountId: "link",
        decimalsFor: (currency) => (currency === "CLP" ? 0 : 2),
        direction,
    });

const summary = (fields: Fields = {}, direction: Direction = "paid") =>
    read(fields, direction).map(({ kind, tx }) => [tx.id, kind, tx.amountMinor, tx.status]);

describe("Mercado Pago movements", () => {
    it("takes the sign and the amount from the search that listed the payment, not from its payer", () => {
        expect(summary()).toStrictEqual([["paid:1", "card", -11_250, "posted"]]);
        expect(summary({}, "received")).toStrictEqual([["received:1", "received", 9500, "posted"]]);
        expect(summary({ transaction_details: null })).toStrictEqual([["paid:1", "card", -10_000, "posted"]]);
        expect(summary({ transaction_details: { net_received_amount: 0 } }, "received")).toStrictEqual([
            ["received:1", "received", 10_000, "posted"],
        ]);
    });

    it("uses each currency's own decimals", () => {
        expect(summary({ currency_id: "CLP", transaction_amount: 4990, transaction_details: null })).toStrictEqual([
            ["paid:1", "card", -4990, "posted"],
        ]);
    });

    it("skips what never moved money and voids what was undone", () => {
        for (const status of ["rejected", "pending", "in_process", "authorized", "in_mediation"]) {
            expect(summary({ status })).toStrictEqual([]);
        }
        expect(summary({ operation_type: "account_fund" })).toStrictEqual([]);
        expect(summary({ operation_type: "card_validation" })).toStrictEqual([]);
        for (const status of ["cancelled", "charged_back"]) {
            expect(summary({ status })).toStrictEqual([
                ["paid:1", "card", -11_250, "void"],
                ["paid:1:refunded", "refund", 0, "void"],
            ]);
        }
    });

    it("files each listed refund against the payment it belongs to", () => {
        const refunds = [
            { amount: 25, date_created: UPDATED_AT, id: 7, status: "approved" },
            { amount: 10, date_created: UPDATED_AT, id: 8 },
        ];
        expect(summary({ refunds, transaction_amount_refunded: 35 })).toStrictEqual([
            ["paid:1", "card", -11_250, "posted"],
            ["paid:1:refund:7", "refund", 2500, "posted"],
            ["paid:1:refund:8", "refund", 1000, "posted"],
            ["paid:1:refunded", "refund", 0, "void"],
        ]);
    });

    it("files a refund the payment counts but does not list, and never more than was filed", () => {
        expect(summary({ status: "refunded" }, "received")).toStrictEqual([
            ["received:1", "received", 9500, "posted"],
            ["received:1:refunded", "refund", -9500, "posted"],
        ]);
    });

    it("takes back a refund that was reversed", () => {
        const refunds = [{ amount: 25, date_created: UPDATED_AT, id: 7, status: "rejected" }];
        expect(summary({ refunds, transaction_amount_refunded: 0 })).toStrictEqual([
            ["paid:1", "card", -11_250, "posted"],
            ["paid:1:refund:7", "refund", 0, "void"],
            ["paid:1:refunded", "refund", 0, "void"],
        ]);
    });

    it("voids a charged back payment together with its refunds", () => {
        const refunds = [{ amount: 25, id: 7 }];
        expect(
            summary({ refunds, status: "charged_back", transaction_amount_refunded: 25 }).map((entry) => entry.at(-1))
        ).toStrictEqual(["void", "void", "void"]);
    });

    it("names the merchant without the processor, then falls back", () => {
        const name = (fields: Fields, direction?: Direction) => read(fields, direction)[0]?.tx.description;
        const additional_info = { items: [{ title: null }, { title: "Empanada" }] };
        expect(name({})).toBe("CAFE");
        expect(name({ description: "Pedido 12", statement_descriptor: "MERCADOPAGO" })).toBe("Pedido 12");
        expect(name({ additional_info, description: null, statement_descriptor: null })).toBe("Empanada");
        expect(name({ description: 12, statement_descriptor: undefined })).toBe("Mercado Pago");
        expect(name({ description: "Pedido 12" }, "received")).toBe("Pedido 12");
    });

    it("refuses a payment whose money it cannot read", () => {
        expect(Option.isNone(payment({ currency_id: null }))).toBeTruthy();
        expect(Option.isNone(payment({ transaction_amount: "100" }))).toBeTruthy();
    });
});
