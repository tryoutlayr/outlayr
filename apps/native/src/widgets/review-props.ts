import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { inArray } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { Meta } from "@/data/app-meta-core";
import { transactionsRepo, reviewCountQuery, reviewQueueQuery } from "@/data/transactions-core";
import type { Database } from "@/db/client";
import { accounts, categories, transactions } from "@/db/schema";
import { transaction } from "@/db/transaction";
import { formatChargeDate } from "@/domain/dates";
import { entryTitle } from "@/domain/entry-title";
import { formatAmount } from "@/domain/money";
import type { TranslatableKey } from "@/i18n/catalog";
import type { Language } from "@/i18n/languages";
import { runtimeLanguage, translateIn } from "@/i18n/runtime";
import type { TranslationParams } from "@/i18n/translate";
import { DEEP_LINKS, transactionLink } from "@/lib/deep-links";

import { WIDGET_PALETTE } from "./palette";

/** More than any size shows: a confirmed row makes room for the next one before the app runs again. */
const REVIEW_LIMIT = 20;

export interface ReviewRowProps {
    amount: string;
    /** `pressId`, not the entry's own id, which is in `url`. */
    id: string;
    income: boolean;
    note: string;
    source: string;
    url: string;
}

export interface ReviewCountProps {
    action: string;
    label: string;
    url: string;
}

export interface ReviewCopy {
    confirm: string;
    confirmed: string;
    counts: ReviewCountProps[];
    empty: string;
    rows: ReviewRowProps[];
    title: string;
    total: number;
    url: string;
}

/**
 * A press can only store props, so confirmations wait here for the app. `pressed` counts only for the snapshot it was
 * made on: Android keeps it next to every later one.
 */
export interface ReviewPresses {
    batch: number;
    /** Presses that arrived while this snapshot was being built, still to be written to the ledger. */
    carried: string[];
    pressed?: { batch: number; ids: string[] };
}

export type ReviewWidgetProps = ReviewCopy & ReviewPresses & { chrome: typeof WIDGET_PALETTE };

interface ReviewTile<Content> {
    getTimeline: () => Promise<{ props: ReviewPresses }[]>;
    updateSnapshot: (props: Content & ReviewPresses) => void;
}

export class ReviewWidgetError extends Schema.TaggedError<ReviewWidgetError>()("ReviewWidgetError", {
    cause: Schema.Defect(),
}) {
    override get message(): string {
        return "Reading the review widget failed";
    }
}

const attempt = <A>(run: () => PromiseLike<A>) =>
    Effect.tryPromise({ catch: (cause) => new ReviewWidgetError({ cause }), try: run });

function pressedIds(snapshots: readonly ReviewPresses[]): string[] {
    return [
        ...new Set(
            snapshots.flatMap(({ batch, carried, pressed }) => (pressed?.batch === batch ? pressed.ids : carried))
        ),
    ];
}

async function readPresses<Content>(tile: ReviewTile<Content>) {
    const entries = await tile.getTimeline();
    return pressedIds(entries.map(({ props }) => props));
}

/** Names the amount that was on screen: one the bank corrects before the app files the press needs a new look. */
const pressId = (row: { amount: number; id: string }) => `${row.id}/${row.amount}`;

const fileConfirmed = (db: Database, pressed: readonly string[]) =>
    transaction(
        db,
        Effect.gen(function* file() {
            const ids = pressed.map((press) => press.slice(0, press.lastIndexOf("/")));
            const rows = yield* attempt(() =>
                db
                    .select({ amount: transactions.amount, id: transactions.id })
                    .from(transactions)
                    .where(inArray(transactions.id, ids))
            );
            const unchanged = rows.filter((row) => pressed.includes(pressId(row)));
            yield* transactionsRepo.markReviewed(
                db,
                unchanged.map(({ id }) => id)
            );
        }),
        (cause) => new ReviewWidgetError({ cause })
    );

/** Writes what was confirmed on the home screen, then publishes what is left. A failure keeps the tile as it is. */
export const publishReview = Effect.fn("Widgets.publishReview")(function* publishReview<Content extends object, E>(
    db: Database,
    tile: ReviewTile<Content>,
    build: Effect.Effect<Content, E>,
    now: Date
) {
    const settled = yield* attempt(() => readPresses(tile));
    if (settled.length > 0) {
        yield* fileConfirmed(db, settled);
    }
    const content = yield* build;
    // iOS can suspend the app up to here and resume it after another press, which this write would erase.
    yield* attempt(async () => {
        const late = await readPresses(tile);
        const carried = late.filter((id) => !settled.includes(id));
        tile.updateSnapshot({ ...content, batch: now.getTime(), carried });
    });
});

export const loadReview = Effect.fn("Widgets.loadReview")(function* loadReview(db: Database, zone: LedgerZone) {
    const meta = yield* Effect.all({
        access: Meta.get(db, "autologAccess"),
        currency: Meta.get(db, "currency"),
        debts: Meta.get(db, "notificationDebts"),
        held: Meta.get(db, "autologWaiting"),
        showCents: Meta.get(db, "showCents"),
    });
    const rows = yield* attempt(() => reviewQueueQuery(db).limit(REVIEW_LIMIT));
    const [counted] = yield* attempt(() => reviewCountQuery(db, []));
    const accountRows = yield* attempt(() => db.select({ id: accounts.id, name: accounts.name }).from(accounts));
    const categoryRows = yield* attempt(() => db.select({ id: categories.id, name: categories.name }).from(categories));
    return {
        ...meta,
        accountNames: new Map(accountRows.map(({ id, name }) => [id, name])),
        categoryNames: new Map(categoryRows.map(({ id, name }) => [id, name])),
        rows,
        total: counted?.waiting ?? 0,
        zone,
    };
});

export type ReviewFigures = Effect.Success<ReturnType<typeof loadReview>>;

export function reviewCopy(figures: ReviewFigures, now: Date, language: Language = runtimeLanguage()): ReviewCopy {
    const t = (key: TranslatableKey, params?: TranslationParams) => translateIn(language, key, params);
    const { access, accountNames, categoryNames, currency, debts, held, rows, showCents, total, zone } = figures;
    const counts: ReviewCountProps[] = [];
    if (held.length > 0) {
        // Only Pro can add a held payment, so Free gets the offer the Log makes.
        const open = access === "open";
        counts.push({
            action: t(open ? "log.autolog.choose" : "log.autolog.seePro"),
            label: t("log.autolog.notAdded", { count: held.length }),
            url: open ? DEEP_LINKS.heldPayments : DEEP_LINKS.autologPro,
        });
    }
    if (debts.length > 0) {
        counts.push({
            action: String(debts.length),
            label: t("debts.title"),
            url: DEEP_LINKS.pushedDebts,
        });
    }
    return {
        confirm: t("log.row.confirm"),
        confirmed: t("log.widget.confirmed"),
        counts,
        empty: t("log.widget.allReviewed"),
        rows: rows.map((row) => {
            // A date, not "2h ago": nothing redraws the tile as time passes.
            const when = formatChargeDate(row.date, now, language, zone);
            const account = row.accountId ? accountNames.get(row.accountId) : undefined;
            const amount = formatAmount(row.amount, row.currency ?? currency, showCents, language);
            return {
                amount: row.income ? `+${amount}` : amount,
                id: pressId(row),
                income: row.income,
                note: entryTitle(
                    { categoryName: row.categoryId ? categoryNames.get(row.categoryId) : null, ...row },
                    t
                ),
                source: account ? `${account} · ${when}` : when,
                url: transactionLink(row.id),
            };
        }),
        title: t("log.review.sheetTitle"),
        total,
        url: DEEP_LINKS.review,
    };
}

export const buildReviewProps = Effect.fn("Widgets.buildReviewProps")(function* buildReviewProps(
    db: Database,
    now: Date,
    zone: LedgerZone = DEVICE_ZONE
) {
    return { chrome: WIDGET_PALETTE, ...reviewCopy(yield* loadReview(db, zone), now) };
});
