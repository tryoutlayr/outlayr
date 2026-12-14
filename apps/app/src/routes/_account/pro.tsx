import { CampaignTags, CheckoutTrigger } from "@outlayr/backend/confect/checkout";
import { createFileRoute } from "@tanstack/react-router";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { Toast } from "panelui-web/toast";

import { Paywall } from "@/components/dashboard/paywall/paywall";
import { Param } from "@/components/dashboard/search-params";
import { pageHead } from "@/lib/route-title";

function optionalParam<S extends Schema.Constraint>(schema: S) {
    return Schema.optional(
        Schema.UndefinedOr(schema).pipe(Schema.catchDecoding(() => Effect.succeed(Option.some(undefined))))
    );
}

export const Route = createFileRoute("/_account/pro")({
    component: Pro,
    head: pageHead("settingsPlan"),
    validateSearch: Schema.toStandardSchemaV1(
        Schema.Struct({
            ...CampaignTags.fields,
            checkout: Schema.optional(Param),
            from: optionalParam(CheckoutTrigger),
            plan: optionalParam(Schema.Literals(["annual", "monthly"])),
            tier: optionalParam(Schema.Literals(["pro", "banking"])),
        })
    ),
});

function Pro() {
    const { checkout, from, plan, tier, ...campaign } = Route.useSearch();
    return (
        <Toast.Provider position="bottom-right">
            <Paywall
                checkout={checkout}
                entry={{
                    campaign,
                    from,
                    period: plan ?? "annual",
                    tier: tier === "banking" ? "pro_banking" : "pro",
                }}
            />
        </Toast.Provider>
    );
}
