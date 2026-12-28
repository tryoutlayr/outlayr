import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import { describe, expect, it } from "vite-plus/test";

import type { OpenScreen } from "@/lib/cloud-ai";

import { readTermParams } from "./installment-link";
import { openHref } from "./ori-open";

const LEDGER = {
    accounts: [
        { currency: "USD", id: "bank", kind: "asset", name: "Banesco" },
        { currency: "USD", id: "card", kind: "liability", name: "Banesco" },
        { currency: "USD", id: "cashea", kind: "liability", name: "Cashea" },
    ],
    categories: [
        { id: "salary", income: true, name: "Hogar" },
        { id: "home", income: false, name: "Hogar" },
    ],
    now: new Date(2026, 8, 3, 15),
    zone: DEVICE_ZONE,
};
const UNSAID = {
    amount: null,
    categoryName: null,
    count: null,
    currency: null,
    date: null,
    each: null,
    every: null,
    name: null,
    upfront: null,
};

const paramsOf = (purchase: Partial<OpenScreen["purchase"]>, accountName: string | null = null) => {
    const href = openHref({ accountName, purchase: { ...UNSAID, ...purchase }, screen: "newInstallments" }, LEDGER);
    if (href === null || typeof href === "string") {
        throw new Error("Expected a link with params");
    }
    return href.params ?? {};
};

describe("the purchase Ori heard", () => {
    it("reaches the sheet with everything that was said", () => {
        const params = paramsOf(
            {
                amount: 300,
                categoryName: "Hogar",
                count: 6,
                currency: "USD",
                date: "2026-08-30",
                each: 52.5,
                every: "days14",
                name: "TV",
                upfront: { share: 0.4 },
            },
            "cashea"
        );
        const day = new Date(2026, 7, 30, 12).getTime();
        expect(params).toMatchObject({
            accountId: "cashea",
            amount: "300",
            categoryId: "home",
            currency: "USD",
            day: String(day),
            name: "TV",
        });
        expect(readTermParams(params)).toStrictEqual({
            count: 6,
            each: 52.5,
            every: "days14",
            upfront: { share: 0.4 },
        });
    });

    it("says nothing about what was not said, and keeps an upfront of zero apart from that", () => {
        expect(paramsOf({ name: "TV" }, "Klarna")).toStrictEqual({ name: "TV" });
        expect(readTermParams(paramsOf({ name: "TV" }))).toStrictEqual({});
        expect(readTermParams(paramsOf({ upfront: { amount: 0 } }))).toStrictEqual({ upfront: { amount: 0 } });
    });

    it("picks the card over the bank account of the same name", () => {
        expect(paramsOf({}, "Banesco")).toStrictEqual({ accountId: "card" });
    });

    it("drops terms no plan can hold", () => {
        for (const count of ["0", "49", "2.5", "-3", "six"]) {
            expect(readTermParams({ count })).toStrictEqual({});
        }
        expect(readTermParams({ each: "0", every: "daily", upfront: "-5", upfrontShare: "1.5" })).toStrictEqual({});
    });
});
