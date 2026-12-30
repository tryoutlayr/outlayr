import { useState } from "react";

import type { OriChange, OriDraft } from "@/components/ori/ori-chat-props";
import { amountsOf, detailOf, problemText, rowName } from "@/components/ori/plan-wording";
import { useLedgerZone } from "@/data/ledger-zone";
import { readOriPlanLedger } from "@/data/ori-plan-ledger";
import { usePendingDeletes } from "@/data/use-deferred-delete";
import { useInsightsCalendar } from "@/data/use-insights";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { pendingCategoryFor } from "@/domain/category-presets";
import { formatRelativeDay } from "@/domain/dates";
import type { Brand } from "@/domain/ori-brand";
import { proposalOf } from "@/domain/ori-chat";
import type { WaitingChange } from "@/domain/ori-chat";
import { draftRows, draftSave, stillSuggested } from "@/domain/ori-draft";
import type { DraftRow, ReviewedByKey } from "@/domain/ori-draft";
import {
    filingKey,
    isChosen,
    resolveOriPlan,
    standingChoices,
    toggled,
    withBrand,
    withCompanyBrands,
} from "@/domain/ori-plan";
import type { Filing, OriPlanInput, PlanBrands, PlanChoices, PlanWrite } from "@/domain/ori-plan";
import { foldName, resolveVoiceDraft, spokenDateToLocal } from "@/domain/voice-entry";
import type { ResolvedVoiceEntry } from "@/domain/voice-entry";
import { applyVoiceCorrections } from "@/domain/voice-review";
import type { VoiceCorrections, VoiceEntryCorrections, VoiceTransferCorrections } from "@/domain/voice-review";
import { useProLocked } from "@/hooks/use-pro-locked";
import { useLanguage, useTranslation } from "@/i18n/context";
import { companyBrands } from "@/lib/company-brand";

import { useResolvedPhase } from "./use-resolved-phase";

/** An expense or income of a change: one already in the ledger, or a new one as far as it has arrived. */
export type SeenEntry =
    | { id: string; kind: "saved" }
    | ({ kind: "new" } & Pick<ResolvedVoiceEntry, "categoryId" | "domain" | "merchant" | "pendingCategory">);

/** What the screen adds: `company`, `guess`, and what a single change opens. */
export interface OriDraftChange extends Omit<OriChange, "company" | "edit" | "fields" | "guess"> {
    changeId: string;
    /** Null for what is not an expense or income. */
    entry: SeenEntry | null;
    /** What a save would write, for its logo. Null while it arrives and when it cannot be saved. */
    write: PlanWrite | null;
}

const isGain = (write: PlanWrite) => {
    if (write.do === "add") {
        return write.draft.kind === "entry" && write.draft.income;
    }
    if (write.do === "delete" || write.do === "edit") {
        return write.item.kind === "entry" && write.item.income;
    }
    return write.do === "addAccount" && write.kind === "asset";
};

function entryOf(write: PlanWrite | null): SeenEntry | null {
    return (write?.do === "edit" || write?.do === "delete") && write.item.kind === "entry"
        ? { id: write.item.id, kind: "saved" }
        : null;
}

const sameMoney = (a: OriChange["money"], b: OriChange["money"]) =>
    a?.amount === b?.amount && a?.currency === b?.currency;

/** The changes that wait to be saved, as today's ledger reads them, with what the person set by hand. */
export function useOriDraft(
    db: Database,
    {
        context,
        photos,
        waiting,
        working,
    }: {
        context: OriPlanInput["context"];
        photos: ReadonlySet<string>;
        waiting: readonly WaitingChange[];
        working: boolean;
    }
) {
    const { language } = useLanguage();
    const t = useTranslation();
    const zone = useLedgerZone(db);
    const nowMs = useNow();
    const calendar = useInsightsCalendar(db);
    const pending = usePendingDeletes();
    const locked = useProLocked();
    const [revision, reread] = useState(0);
    const [reviewed, setReviewed] = useState<ReviewedByKey>(new Map());
    const [brands, setBrands] = useState<PlanBrands>(new Map());
    const [choices, setChoices] = useState<PlanChoices>(new Map());

    const whole = waiting.filter(({ step }) => step !== null);
    const last = whole.at(-1);
    // Read once for each reply, so its rows stay put while more of them arrive.
    const ledger = useResolvedPhase(last === undefined ? null : `${last.turn}:${revision}`, (reply) => {
        const now = new Date();
        return reply === null ? null : { now, read: readOriPlanLedger(db, now, pending) };
    });
    const signature = [revision, last?.turn, ...whole.map(({ id }) => id)].join(",");
    // Without the revision: the companies are looked up once for each plan, and their answers read it again.
    const steps = useResolvedPhase(whole.map(({ id }) => id).join(","), () => whole.flatMap(({ step }) => step ?? []));
    const resolved = useResolvedPhase(signature, () => {
        if (ledger === null) {
            return null;
        }
        const { now, read } = ledger;
        const plan = withCompanyBrands(steps, companyBrands);
        return {
            bases: new Map(
                whole.flatMap(({ id, step }) =>
                    step?.do === "add"
                        ? [
                              [
                                  id,
                                  resolveVoiceDraft({ ...context, draft: step.draft, now, zone: calendar.zone }),
                              ] as const,
                          ]
                        : []
                )
            ),
            reading: resolveOriPlan({ calendar, context, language, ledger: read, locked, now, plan }),
        };
    });
    const rows = resolved === null ? [] : draftRows({ ...resolved, brands, photos, reviewed, waiting: whole });
    const listed = rows.map(({ row }) => row);
    const standing = standingChoices(listed, choices);

    // A reply that fails or is stopped leaves the changes as they were, so nothing is carried over before it ends well.
    const settledReviews = rows.flatMap(({ change, reviewed: read }) =>
        read === null ? [] : [[change.key, read] as const]
    );
    if (!working && settledReviews.some(([key, read]) => reviewed.get(key)?.id !== read.id)) {
        setReviewed(new Map([...reviewed, ...settledReviews]));
    }

    const dayOf = (date: Date) => formatRelativeDay(date, new Date(nowMs), language, zone);
    // A change that still needs an answer, such as its account, has no write yet, but its step tells what it is.
    const deletes = rows.length > 0 && rows.every(({ change, row }) => (row.write ?? change.step)?.do === "delete");
    const wording = { dayOf, db, deletes, t };
    const alone = waiting.length === 1 && rows.length <= 1;

    const rowOf = ({ change, reviewed: read, row }: DraftRow): OriDraftChange => {
        const { problem, write } = row;
        const spoken = change.step === null ? null : proposalOf(change.step, context.currency).money;
        const read_ = read === null ? null : applyVoiceCorrections(read.base, read.corrections);
        const amounts = write === null ? [] : amountsOf(write);
        const unread =
            read_ === null ? spoken : { amount: read_.amount > 0 ? read_.amount : null, currency: read_.currency };
        const money = amounts.at(-1) ?? unread;
        const earlier = change.before === null ? null : proposalOf(change.before, context.currency).money;
        const moved = change.touched && earlier !== null && !sameMoney(earlier, spoken) ? earlier : null;
        return {
            before: amounts.length > 1 ? (amounts[0] ?? null) : moved,
            changeId: change.id,
            checked: alone ? null : isChosen(row, standing),
            detail: write === null ? "" : detailOf(write, wording),
            entry: read_?.kind === "entry" ? { ...read_, kind: "new" } : entryOf(write),
            gain: write !== null && isGain(write),
            key: row.key,
            money,
            name: rowName(row, t),
            problem:
                problem === null ? null : { fixable: problem.kind === "needsCategory", text: problemText(problem, t) },
            touched: change.touched,
            write,
        };
    };

    /** A single new change while its fields come in. Each one shows as soon as nothing can move it. */
    const arrivingOf = ({ fields, id, key, touched }: WaitingChange): OriDraftChange[] => {
        if (fields === null) {
            return [];
        }
        const {
            accountName,
            amount,
            categoryName,
            currency,
            date,
            fromAccountName,
            income,
            kind,
            merchant,
            toAccountName,
        } = fields;
        const kinds = {
            entry: income === undefined ? null : t(income ? "common.income" : "common.expense"),
            transfer: t("transfers.title"),
        };
        const legs = [fromAccountName, toAccountName].filter(Boolean).join(" → ");
        const filed = categoryName ? foldName(categoryName) : null;
        const category = context.categories.find(
            ({ income: gains, name }) => gains === (income === true) && foldName(name ?? "") === filed
        );
        return [
            {
                before: null,
                changeId: id,
                checked: null,
                detail: [
                    kind === undefined ? null : kinds[kind],
                    accountName,
                    categoryName,
                    date === undefined ? null : dayOf(spokenDateToLocal(date, new Date(nowMs), zone)),
                ]
                    .filter(Boolean)
                    .join(" · "),
                entry:
                    kind === "entry"
                        ? {
                              categoryId: category?.id ?? null,
                              domain: null,
                              kind: "new",
                              merchant: merchant ?? "",
                              pendingCategory:
                                  categoryName && category === undefined
                                      ? pendingCategoryFor(categoryName, null)
                                      : null,
                          }
                        : null,
                gain: income === true,
                key,
                money:
                    currency === undefined ? null : { amount: amount ?? null, currency: currency ?? context.currency },
                name: merchant?.trim() || legs || null,
                problem: null,
                touched,
                write: null,
            },
        ];
    };

    const changes = [...rows.map(rowOf), ...waiting.filter(({ step }) => step === null).flatMap(arrivingOf)];
    const draft =
        changes.length === 0
            ? null
            : ({ asks: deletes ? "delete" : "save", changes, settled: !working } satisfies Pick<
                  OriDraft,
                  "asks" | "settled"
              > & {
                  changes: readonly OriDraftChange[];
              });

    const correct = (key: string, change: (corrections: VoiceCorrections) => VoiceCorrections) => {
        const read = rows.find(({ row }) => row.key === key)?.reviewed;
        if (read !== undefined && read !== null && !working) {
            setReviewed((before) => {
                const latest = before.get(key) ?? read;
                return new Map(before).set(key, { ...latest, corrections: change(latest.corrections) });
            });
        }
    };

    const [only] = rows;
    const single = alone && !working && only !== undefined && only.reviewed !== null ? only.reviewed : null;
    return {
        brandRow: (key: string, brand: Brand | null) => {
            if (resolved !== null) {
                setBrands((before) => withBrand({ ...resolved.reading, rows: listed }, before, key, brand));
            }
        },
        draft,
        editEntry: (key: string, patch: VoiceEntryCorrections) =>
            correct(key, (corrections) => ({ ...corrections, entry: { ...corrections.entry, ...patch } })),
        /** Every new entry of the same place, as one answer settles them all. */
        fileLike: (unfiled: ResolvedVoiceEntry, category: Filing) => {
            for (const { problem, key } of listed) {
                if (problem?.kind === "needsCategory" && filingKey(problem.draft) === filingKey(unfiled)) {
                    correct(key, (corrections) => ({ ...corrections, entry: { ...corrections.entry, category } }));
                }
            }
        },
        editTransfer: (key: string, patch: VoiceTransferCorrections) =>
            correct(key, (corrections) => ({ ...corrections, transfer: { ...corrections.transfer, ...patch } })),
        locked,
        /** After a save that found the ledger changed. */
        reread: () => reread((count) => count + 1),
        rows,
        /** `brand` is the answer Save itself gives to the one brand it asks about. */
        save: (answer?: { brand: Brand; key: string }) => {
            if (answer === undefined || resolved === null) {
                return draftSave(rows, choices);
            }
            const picked = withBrand({ ...resolved.reading, rows: listed }, brands, answer.key, answer.brand);
            return draftSave(draftRows({ ...resolved, brands: picked, photos, reviewed, waiting: whole }), choices);
        },
        /** The one new entry or transfer on screen, for the rows that edit it. */
        single:
            single === null || only === undefined
                ? null
                : {
                      carries: only.carries,
                      changeId: only.change.id,
                      draft: applyVoiceCorrections(single.base, single.corrections),
                      key: only.row.key,
                      /** The accounts of a transfer as they were said, for one the ledger does not have. */
                      said: single.draft.kind === "transfer" ? single.draft : null,
                      suggested: stillSuggested(single),
                  },
        /** The plan as it was said, the same one until another change arrives. */
        steps,
        toggle: (key: string) => setChoices((before) => toggled(listed, standingChoices(listed, before), key)),
    };
}
