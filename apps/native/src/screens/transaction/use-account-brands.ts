import { useAtomSubscribe, useAtomValue } from "@effect/atom-react/Hooks";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useRef } from "react";

import type { Database } from "@/db/client";
import { accountBrandStates, addsAccount } from "@/domain/ori-plan";
import type { AccountBrandState, CompanyBrands, PlanRow } from "@/domain/ori-plan";
import type { PlanStep } from "@/lib/cloud-ai";
import { brandPicturesAtom, companyBrandsAtom } from "@/state/account-brands";
import { logoDomainsKey } from "@/state/merchant-logos";

const NO_ANSWERS: CompanyBrands = new Map();

/**
 * Looks up the companies behind the new accounts on screen, and says how each row stands. An answer reads the plan
 * again, under the brands picked by hand, so one that comes late never replaces what the person chose.
 */
export function useAccountBrands(
    db: Database,
    {
        reread,
        rows,
        saving,
        steps,
    }: {
        reread: () => void;
        rows: readonly PlanRow[];
        saving: boolean;
        /** The plan the rows were read from: the same one until it says something else. */
        steps: readonly PlanStep[];
    }
): ReadonlyMap<string, AccountBrandState> {
    const accounts = rows.filter(addsAccount);
    const companies = logoDomainsKey(
        accounts.flatMap(({ write: { brand, company, maybe } }) =>
            brand === null && maybe === null ? (company ?? []) : []
        )
    );
    const domains = logoDomainsKey(accounts.flatMap(({ write: { brand, maybe } }) => (brand ?? maybe)?.domain ?? []));
    const lookups = companyBrandsAtom(db)(steps)(companies);
    const result = useAtomValue(lookups);
    const pictures = useAtomValue(brandPicturesAtom(domains));
    // Once each: a row that cannot take its answer, for a name already in use, stays on the list. Every render hears
    // that answer again, and reading the plan for it would cause the next render.
    const applied = useRef(NO_ANSWERS);

    useAtomSubscribe(
        lookups,
        (next) => {
            // What is being saved is what was read when the button was tapped.
            if (saving || !AsyncResult.isSuccess(next) || next.value === applied.current) {
                return;
            }
            applied.current = next.value;
            const isAnswered = steps.some(
                (step) => step.do === "account" && step.company !== undefined && next.value.get(step.company)
            );
            if (isAnswered) {
                reread();
            }
        },
        { immediate: true }
    );

    return accountBrandStates(rows, { answers: AsyncResult.getOrElse(result, () => NO_ANSWERS), pictures });
}
