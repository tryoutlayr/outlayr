import { useAtomSubscribe, useAtomValue } from "@effect/atom-react/Hooks";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useRef } from "react";

import type { Database } from "@/db/client";
import { accountBrandStates, addsAccount } from "@/domain/ori-plan";
import type { AccountBrandState, CompanyBrands, PlanReading } from "@/domain/ori-plan";
import type { UnsavedWork } from "@/domain/voice-review";
import type { Reviewed, VoicePhase } from "@/hooks/use-voice-entry";
import type { PlanStep } from "@/lib/cloud-ai";
import { brandPicturesAtom, companyBrandsAtom } from "@/state/account-brands";
import { logoDomainsKey } from "@/state/merchant-logos";

type Planned<Context> = Extract<VoicePhase<Context>, { kind: "planned" }>;

const NO_ANSWERS: CompanyBrands = new Map();
const NO_PLAN: readonly PlanStep[] = [];

/**
 * Looks up the companies behind the new accounts on screen, and says how each row stands. An answer reads the plan
 * again, under the brands picked by hand, so one that comes late never replaces what the person chose.
 */
export function useAccountBrands<Context>(
    db: Database,
    {
        readPlan,
        replacePlan,
        reviewed,
        saving,
        work,
    }: {
        readPlan: (planned: Planned<Context>) => PlanReading;
        replacePlan: (next: PlanReading, planned: Planned<Context>) => void;
        reviewed: Reviewed<Context> | null;
        saving: boolean;
        work: UnsavedWork | null;
    }
): ReadonlyMap<string, AccountBrandState> {
    const rows = work?.kind === "plan" ? work.rows.filter(addsAccount) : [];
    const plan = reviewed?.phase.kind === "planned" ? reviewed.phase.plan : NO_PLAN;
    const companies = logoDomainsKey(
        rows.flatMap(({ write: { brand, company, maybe } }) =>
            brand === null && maybe === null ? (company ?? []) : []
        )
    );
    const domains = logoDomainsKey(rows.flatMap(({ write: { brand, maybe } }) => (brand ?? maybe)?.domain ?? []));
    const lookups = companyBrandsAtom(db)(plan)(companies);
    const result = useAtomValue(lookups);
    const pictures = useAtomValue(brandPicturesAtom(domains));
    // Once each: a row that cannot take its answer, for a name already in use, stays on the list. Every render hears
    // that answer again, and reading the plan for it would cause the next render.
    const applied = useRef(NO_ANSWERS);

    useAtomSubscribe(
        lookups,
        (next) => {
            const planned = reviewed?.phase;
            // What is being saved is what was read when the button was tapped.
            if (saving || planned?.kind !== "planned" || !AsyncResult.isSuccess(next)) {
                return;
            }
            if (next.value === applied.current) {
                return;
            }
            applied.current = next.value;
            const isAnswered = planned.plan.some(
                (step) => step.do === "account" && step.company !== undefined && next.value.get(step.company)
            );
            if (isAnswered) {
                replacePlan(readPlan(planned), planned);
            }
        },
        { immediate: true }
    );

    return accountBrandStates(rows, { answers: AsyncResult.getOrElse(result, () => NO_ANSWERS), pictures });
}
