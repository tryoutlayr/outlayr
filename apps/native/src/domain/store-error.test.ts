import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import { PurchasesError } from "@/lib/revenuecat";
import { RevenueCatError } from "@/lib/revenuecat-service";

import { readErrorLink, storeErrorCodesOf } from "./store-error";

const codesOf = (error: unknown) => Option.map(readErrorLink(error), storeErrorCodesOf);

describe("storeErrorCodesOf", () => {
    it("digs RevenueCat's codes and Play's billing code out of the wrapped native error", () => {
        const native = Object.assign(new Error("There was a problem with the store."), {
            code: "2",
            userInfo: {
                readableErrorCode: "STORE_PROBLEM",
                underlyingErrorMessage:
                    "DebugMessage: Billing service unavailable on device.. ErrorCode: BILLING_UNAVAILABLE.",
            },
        });
        const error = new RevenueCatError({
            cause: new PurchasesError({ cause: native }),
            message: "RevenueCat could not load offerings",
            operation: "offerings",
        });
        expect(codesOf(error)).toStrictEqual(
            Option.some({
                plans_error_code: "2",
                plans_error_name: "STORE_PROBLEM",
                plans_error_tag: "RevenueCatError",
                plans_store_code: "BILLING_UNAVAILABLE",
            })
        );
    });
});
