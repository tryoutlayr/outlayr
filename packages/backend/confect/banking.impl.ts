import { Ref } from "@confect/core";
import type { Cursor } from "@confect/core";
import type { Document, QueryInitializer } from "@confect/server";
import type { PatchValue } from "@confect/server/DatabaseWriter";
import { Workpool } from "@convex-dev/workpool";
import type {
    BankingError,
    BankingProviderName,
    BankAccount,
    BankAccountStatus,
    BankBalance,
    BankLinkIntent,
    BankTransaction,
    Institution,
} from "@outlayr/banking/provider";
import { isPerson, toAccountKind } from "@outlayr/money/account-kind";
import { decimalsFor } from "@outlayr/money/currency";
import { entryRow } from "@outlayr/money/entry-row";
import { DAY_MS, dayStart, isoDay, wallMidnight, zoneCalendar } from "@outlayr/money/ledger-zone";
import type { OffsetAt } from "@outlayr/money/ledger-zone";
import { containsTokens } from "@outlayr/money/match-card-account";
import { merchantKey } from "@outlayr/money/merchant-key";
import type { RateLookup } from "@outlayr/money/rates";
import { roundMoney } from "@outlayr/money/round";
import { legColumns } from "@outlayr/money/transfer-row";
import { ConvexError } from "convex/values";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { components } from "../convex/_generated/api";
import type { QueryCtx as ConvexQueryCtx } from "../convex/_generated/server";
import type { AccountsDoc, BankAccountsDoc, BankEntriesDoc, TransactionsDoc } from "./_generated/docs";
import type { Id } from "./_generated/id";
import type databaseSchema from "./_generated/schema";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import {
    ActionCtx,
    DatabaseReader,
    DatabaseWriter,
    MutationCtx,
    MutationRunner,
    QueryCtx,
    QueryRunner,
    Scheduler,
} from "./_generated/services";
import accountsTable from "./_generated/tables/accounts";
import bankAccountsTable from "./_generated/tables/bankAccounts";
import bankEntriesTable from "./_generated/tables/bankEntries";
import bankHoldersTable from "./_generated/tables/bankHolders";
import bankInstitutionLogosTable from "./_generated/tables/bankInstitutionLogos";
import bankInstitutionsTable from "./_generated/tables/bankInstitutions";
import bankInstitutionSyncsTable from "./_generated/tables/bankInstitutionSyncs";
import categoriesTable from "./_generated/tables/categories";
import convertedPaymentsTable from "./_generated/tables/convertedPayments";
import syncStateTable from "./_generated/tables/syncState";
import transactionsTable from "./_generated/tables/transactions";
import transfersTable from "./_generated/tables/transfers";
import bankGrantsSpec from "./bankGrants.spec";
import { bankEntryKey, configuredClients, isAlreadyDisconnected, isBankRow, toBankEntry } from "./banking";
import type { BankEntry } from "./banking";
import spec, { ClaimPass } from "./banking.spec";
import type { RowPass } from "./banking.spec";
import { PURGE_BATCH } from "./lib/account";
import { optionalUserId, requireUserId } from "./lib/auth";
import { authUserById, sessionUser } from "./lib/authUser";
import { scheduleBudgetAlertCheck } from "./lib/budgetAlerts";
import { convexSiteUrl } from "./lib/config";
import { dieAsConvexError, providerFailure } from "./lib/convexError";
import { editedLocally, restoreStamp, surveyRead } from "./lib/entryEdits";
import type { SurveyReads } from "./lib/entryEdits";
import { categoryMemory, createCategory } from "./lib/filingCategory";
import type { FilingCategory, Remembered } from "./lib/filingCategory";
import { BANK_DEVICE_ID, EMAIL_DEVICE_ID } from "./lib/filingDevices";
import { outboundHttp } from "./lib/http";
import { scheduleCellRefresh } from "./lib/ledgerCells";
import { latestSubscriber, refreshMirror } from "./lib/refreshMirror";
import { refsTo } from "./lib/refsTo";
import { alertReviewQueue } from "./lib/reviewAlert";
import { needsReview } from "./lib/reviewPush";
import { sameMerchant } from "./lib/sameMerchant";
import { refuseWhileDeleting, seqCounter } from "./lib/syncGuards";
import { emitEntriesFiled } from "./lib/webhookEvents";
import type { FiledEntry } from "./lib/webhookEvents";
import { fold, keyedLocalId, MEMORY_WINDOW } from "./mcpEntries";
import { setting, zoneOffset } from "./mcpLedger.impl";
import { bankingEndedAt, hasBanking, planMark } from "./revenuecat";
import revenuecatSpec from "./revenuecat.spec";

const refs = refsTo({
    bankGrants: bankGrantsSpec,
    banking: spec,
    revenuecat: revenuecatSpec,
});

type Entitled = Parameters<typeof hasBanking>[0];

const WRITE_CHUNK = 100;
const LAPSED_SCAN = 25;
// Stripe charges per successful balance refresh, so one account has at most one a day however often asked.
const BALANCE_REFRESH_MS = DAY_MS;
// Matches the action time limit, so a crashed pull blocks its account for one run at most.
const PULL_LEASE_MS = 10 * 60 * 1000;
const LINK_SPAN_MS = 4 * DAY_MS;
const EXACT_SPAN_MS = 3 * DAY_MS;
const LINK_AMOUNT_EPSILON = 0.005;
// A card payment posts on both sides within a couple of days; the statement lag never reaches a week.
const CARD_PAYMENT_SPAN_MS = 3 * DAY_MS;
// Suggestions only look back far enough to cover a statement cycle; anything older is history.
const CARD_PAYMENT_WINDOW_MS = 45 * DAY_MS;
// A packed account still yields its suggestions: the 45-day window and this cut bound the read.
const CARD_PAYMENT_ROWS = 200;
const CARD_PAYMENT_BANKS = 20;
const CARD_PAYMENT_LIMIT = 20;
// Every paired leg, however old: a transfer the user moved may carry a leg posted well before the snapshot.
const TRANSFER_LEG_ROWS = 500;
// A page files 100 entries, so each may read only a few rows' link status before the index-read budget runs out.
const LINK_READS_PER_ENTRY = 8;
// Rows read around one Mercado Pago entry; a busier stretch, like a shop's sales, files it without a match.
const WALLET_LINK_ROWS = 200;
// Banks take up to a week to post a pending charge, and may then report it on the later day.
const SETTLE_SPAN_MS = 7 * DAY_MS;
// How far back a new link's whole history reaches even on an account too quiet to show it. Plaid's first batch alone
// covers 30 days; Stripe promises no minimum, so there only a charge it reports proves the reach.
const SHORTEST_HISTORY_MS: Partial<Record<BankingProviderName, number>> = { plaid: 30 * DAY_MS };
// Ledger rows and transfers one batch may read to match a first history. A row can cost a look for its record, and
// Convex allows a function 4096 index reads, so a busier batch is filed without a match.
const LEFT_ROWS = 2000;
// Plaid usually has a new link's whole history within minutes.
const RELINK_WAIT_MS = DAY_MS;
const MINUTE_MS = 60 * 1000;
// How long a continued account, or a first history over an unlinked bank's entries, keeps asking, once an hour, when
// that wait did not bring the whole history.
const RELINK_RETRY_MS = DAY_MS;
// The passes half a history can answer: "unproven" needs all of it, to see an equal charge the other way.
const SURE_PASSES = ["kept", "same"] as const;
const SUBSCRIPTION_PRICE_BAND = { max: 2, min: 0.5 } as const;
const INSTITUTION_PAGE = 200;
const INSTITUTION_SEARCH_LIMIT = 50;
const REGION_ROWS = 20;
const POPULAR_ROWS = 8;
const CATCH_ALL_LIMIT = 20;
// Builds that omit `providers` predate Plaid, so they still see only Stripe.
const DEFAULT_PROVIDERS: readonly BankingProviderName[] = ["stripe"];
const SEARCH_MAX_LENGTH = 100;
const SEARCH_MAX_TERMS = 16;
const WHITESPACE = /\s+/;
// One bank sign-in's rows are few; this bounds the sibling read without cutting a real connection short.
const CONNECTION_ROWS = 100;
const ENDED_CONNECTION = { connection: undefined, grant: undefined, releasing: undefined };
const LOGO_PREFIX = "data:";
// Base64 images are large, so each mutation carries a small batch well under the argument limit.
const LOGO_BATCH = 50;

// One slot keeps a deploy's sync and the nightly one from overlapping; retries ride out a busy database.
const bankSyncPool = new Workpool(components.bankSyncPool, {
    defaultRetryBehavior: { base: 2, initialBackoffMs: 60_000, maxAttempts: 3 },
    maxParallelism: 1,
    retryActionsByDefault: true,
});

type Configured = Effect.Success<ReturnType<typeof configuredClients>>[number];

const getById = <A>(effect: Effect.Effect<A, Document.DocumentDecodeError | QueryInitializer.GetByIdFailure>) =>
    effect.pipe(Effect.catchTags({ GetByIdFailure: () => Effect.succeed(null) }));

const getByIndex = <A>(effect: Effect.Effect<A, Document.DocumentDecodeError | QueryInitializer.GetByIndexFailure>) =>
    effect.pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));

// Every provider call takes the row's credential with its id; old rows have none, which providers that use ids ignore.
const accountRef = Effect.fn("Banking.accountRef")(function* accountRef(row: {
    readonly accountId: string;
    readonly grant?: string | null;
}) {
    const { runQuery } = yield* QueryRunner;
    const sealed = row.grant ?? null;
    return {
        grant: sealed === null ? null : yield* runQuery(refs.internal.bankGrants.open, { sealed }).pipe(Effect.orDie),
        id: row.accountId,
    };
});

// Convex search rejects a query with more than 16 terms.
const boundSearch = (query: string) =>
    query.trim().slice(0, SEARCH_MAX_LENGTH).split(WHITESPACE).slice(0, SEARCH_MAX_TERMS).join(" ");

// Region only decides what ranks first: a stable partition keeps the search's own relevance order otherwise.
export const rankInstitutions = <Row extends { readonly country: string }>(
    rows: readonly Row[],
    region: string | null
): Row[] => {
    if (region === null) {
        return [...rows];
    }
    const local = rows.filter((row) => row.country === region);
    return [...local, ...rows.filter((row) => row.country !== region)];
};

// Round-robin keeps every wanted provider visible in a page one provider could otherwise fill.
const interleave = <Row>(pages: readonly (readonly Row[])[]): Row[] => {
    const merged: Row[] = [];
    const longest = Math.max(0, ...pages.map((page) => page.length));
    for (let index = 0; index < longest; index += 1) {
        for (const page of pages) {
            const row = page[index];
            if (row !== undefined) {
                merged.push(row);
            }
        }
    }
    return merged;
};

export const logoHash = (data: string) => {
    let hash = 0x81_1c_9d_c5;
    for (let index = 0; index < data.length; index += 1) {
        // oxlint-disable-next-line no-bitwise -- FNV-1a is defined over XOR and an unsigned multiply.
        hash ^= data.codePointAt(index) ?? 0;
        hash = Math.imul(hash, 0x01_00_01_93);
    }
    // oxlint-disable-next-line no-bitwise -- an unsigned cast keeps the hex stable across runs.
    return (hash >>> 0).toString(16).padStart(8, "0");
};

const decodedLogo = (logo: string) => {
    const comma = logo.indexOf(",");
    if (comma === -1) {
        return null;
    }
    const [contentType, encoding] = logo.slice(LOGO_PREFIX.length, comma).split(";");
    if (contentType === undefined || !contentType.startsWith("image/") || encoding !== "base64") {
        return null;
    }
    const data = logo.slice(comma + 1);
    return data === "" ? null : { contentType, data };
};

export interface InstitutionLogo {
    readonly contentType: string;
    readonly data: string;
    readonly externalId: string;
    readonly hash: string;
}

// The served URL stands in for the image, so search and the sync never carry megabytes of base64 in a row.
export const planLogos = (
    institutions: readonly Institution[],
    provider: BankingProviderName,
    siteUrl: string | null
) => {
    const logos = new Map<string, InstitutionLogo>();
    const rewritten = institutions.map((institution) => {
        const { logo } = institution;
        if (siteUrl === null || logo === null || !logo.startsWith(LOGO_PREFIX)) {
            return institution;
        }
        const decoded = decodedLogo(logo);
        if (decoded === null) {
            return institution;
        }
        const hash = logoHash(decoded.data);
        if (!logos.has(institution.id)) {
            logos.set(institution.id, { ...decoded, externalId: institution.id, hash });
        }
        return {
            ...institution,
            logo: `${siteUrl}/banking/logos/${provider}/${encodeURIComponent(institution.id)}?v=${hash}`,
        };
    });
    return { institutions: rewritten, logos: [...logos.values()] };
};

// A stored hash that matches means the bytes never changed, so the sync writes no image for it.
export const changedLogos = (
    logos: readonly InstitutionLogo[],
    stored: readonly { readonly externalId: string; readonly hash: string }[]
) => {
    const known = new Map(stored.map((row) => [row.externalId, row.hash]));
    return logos.filter((logo) => known.get(logo.externalId) !== logo.hash);
};

// Snapshots arrive out of order, so a late or null one must not erase a balance that is newer than it.
export const nextBalance = (
    stored: BankBalance | null,
    incoming: BankBalance | null,
    access: { readonly balances: boolean; readonly status: BankAccountStatus }
): BankBalance | null => {
    if (access.status === "disconnected" || !access.balances) {
        return null;
    }
    if (incoming === null) {
        return stored;
    }
    if (stored === null) {
        return incoming;
    }
    return incoming.asOf >= stored.asOf ? incoming : stored;
};

// The opening balance that makes the account's derived balance land on the bank's figure; null when it counts another
// currency, since converting here would pick a rate the ledger never stored.
export const openingFromBank = ({
    balance,
    currency,
    history,
}: {
    readonly balance: BankBalance;
    readonly currency: string;
    readonly history: number;
}): number | null => {
    if (balance.currency !== currency) {
        return null;
    }
    const digits = decimalsFor(currency);
    const target = balance.currentMinor / 10 ** digits;
    return roundMoney(target - history, digits);
};

type InstitutionDoc = Document.Document<typeof databaseSchema, "bankInstitutions">;

const institutionView = (row: InstitutionDoc) => ({
    catchAll: row.catchAll,
    country: row.country,
    id: row._id,
    logo: row.logo,
    name: row.name,
    provider: row.provider,
});

const accessForUser = Effect.fn("Banking.accessForUser")(function* accessForUser(
    ctx: Entitled,
    userId: string,
    configured: readonly Configured[]
) {
    if (configured.length === 0) {
        return "unavailable" as const;
    }
    return (yield* hasBanking(ctx, userId)) ? ("allowed" as const) : ("plan" as const);
});

const bankingUser = Effect.fn("Banking.user")(function* bankingUser() {
    const ctx = yield* ActionCtx;
    const user = yield* Effect.promise(() => sessionUser(ctx));
    return user && user.isAnonymous !== true ? { email: user.email, id: String(user._id) } : null;
});

const deletingAccount = (userId: string) =>
    refuseWhileDeleting(userId).pipe(
        Effect.as(false),
        Effect.catchTags({ AccountDeleting: () => Effect.succeed(true) })
    );

// A synthetic transfer keeps the ledger's own date, but the bank may post its leg another day, so the comparison
// needs the bank's date for each leg. Every paired leg is read, however old, because the user may have moved the
// transfer across the snapshot. A full page means a leg may be missing, and the caller refuses the comparison.
const transferLegsFor = Effect.fn("Banking.transferLegsFor")(function* transferLegsFor(
    bankAccountId: Id<"bankAccounts">
) {
    const reader = yield* DatabaseReader;
    const entries = yield* reader
        .table(bankEntriesTable)
        .index("by_bankAccountId_and_transferId", (q) => q.eq("bankAccountId", bankAccountId).gte("transferId", ""))
        .take(TRANSFER_LEG_ROWS);
    const legs: { convertedDate: number; date: number; transferId: string }[] = [];
    let complete = entries.length < TRANSFER_LEG_ROWS;
    for (const entry of entries) {
        if (entry.transferId === undefined) {
            continue;
        }
        // Without the conversion date a moved transfer can't be told from an unmoved one, so refuse the comparison.
        if (entry.pairedDate === undefined) {
            complete = false;
            continue;
        }
        legs.push({
            convertedDate: entry.pairedDate,
            date: entry.postedAt ?? entry.date,
            transferId: entry.transferId,
        });
    }
    return { complete, legs: legs.sort((left, right) => left.date - right.date) };
});

type LapsedRow = BankAccountsDoc & { readonly lapsedAt: number | null };

const isLapsed = <Row extends BankAccountsDoc>(row: Row): row is LapsedRow & Row => row.lapsedAt !== undefined;

// What the policy promises: 12 months after the plan ended.
const keptUntil = (lapsedAt: number) =>
    DateTime.toEpochMillis(DateTime.add(DateTime.makeUnsafe(lapsedAt), { months: 12 }));

// What a lapsed account needs now: its records deleted, its clock moved, or nothing (null).
const lapsedStep = (
    row: LapsedRow,
    access: "allowed" | "plan" | "unavailable",
    endedAt: number | null,
    now: number
) => {
    // No provider set up says nothing about the plan.
    if (access === "unavailable") {
        return null;
    }
    let lapsedAt: number | null = null;
    if (access === "plan") {
        // A plan that came back and ended between two sweeps left only its end date behind.
        lapsedAt = row.lapsedAt === null ? now : Math.max(row.lapsedAt, endedAt ?? 0);
        if (keptUntil(lapsedAt) <= now) {
            return "delete";
        }
    }
    return lapsedAt === row.lapsedAt ? null : { lapsedAt };
};

// Whether the provider may still have to end this account's connection.
const mayHoldConnection = (row: BankAccountsDoc) => !isLapsed(row) || row.releasing === true;

const overviewFor = Effect.fn("Banking.overviewFor")(function* overviewFor(ctx: ConvexQueryCtx, userId: string) {
    const configured = yield* configuredClients();
    const reader = yield* DatabaseReader;
    const rows = yield* reader
        .table(bankAccountsTable)
        .index("by_userId", (q) => q.eq("userId", userId))
        .collect();
    const access = yield* accessForUser(ctx, userId, configured);
    const bankRows = rows.filter(isBankRow);
    const linked = bankRows.filter((row) => !isLapsed(row));
    const accounts = yield* Effect.all(
        linked.map((row) =>
            Effect.gen(function* accountView() {
                const balance = row.balance ?? null;
                const pending = yield* reader
                    .table(bankEntriesTable)
                    .index("by_bankAccountId_and_status", (q) => q.eq("bankAccountId", row._id).eq("status", "pending"))
                    .collect();
                // A charge pending at the snapshot posts later with its original date, so the ledger total
                // already counts it while the bank's posted figure still leaves it out.
                let postedLater: readonly BankEntriesDoc[] = [];
                if (balance !== null) {
                    const posted = yield* reader
                        .table(bankEntriesTable)
                        .index("by_bankAccountId_and_postedAt", (q) =>
                            q.eq("bankAccountId", row._id).gt("postedAt", balance.asOf)
                        )
                        .collect();
                    postedLater = posted.filter((entry) => entry.status === "posted");
                }
                const transferLegs = balance === null ? { complete: true, legs: [] } : yield* transferLegsFor(row._id);
                return {
                    balance,
                    balances: row.balances ?? false,
                    filedSeq: row.filedSeq ?? null,
                    filesInto: row.filesInto ?? null,
                    id: row._id,
                    institution: row.institution,
                    kind: row.kind,
                    last4: row.last4,
                    linkedAt: row.linkedAt,
                    name: row.name,
                    pendingIds: [...pending, ...postedLater].map((entry) => entry.localId),
                    provider: row.provider,
                    pulledAt: row.pulledAt ?? null,
                    status: row.status,
                    transactionsAsOf: row.transactionsAsOf ?? null,
                    transferLegs: transferLegs.legs,
                    transferLegsComplete: transferLegs.complete,
                };
            })
        ),
        { concurrency: "unbounded" }
    );
    return {
        access,
        accounts,
        balancesOpenAt: 0,
        lapsed: bankRows.filter(isLapsed).map((row) => ({
            deletesAt: access === "allowed" || row.lapsedAt === null ? null : keptUntil(row.lapsedAt),
            id: row._id,
            institution: row.institution,
            kind: row.kind,
            last4: row.last4,
            name: row.name,
        })),
    };
});

const overview = FunctionImpl.make(
    spec,
    "overview",
    Effect.fn("Banking.overview")(
        function* overview() {
            const ctx = yield* QueryCtx;
            const userId = yield* requireUserId(ctx);
            return yield* overviewFor(ctx, userId);
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const overviewV2 = FunctionImpl.make(
    spec,
    "overviewV2",
    Effect.fn("Banking.overviewV2")(function* overviewV2() {
        const ctx = yield* QueryCtx;
        const userId = yield* optionalUserId(ctx);
        if (userId === null) {
            return null;
        }
        return yield* overviewFor(ctx, userId);
    }, Effect.orDie)
);

const refreshBalances = FunctionImpl.make(
    spec,
    "refreshBalances",
    Effect.fn("Banking.refreshBalances")(
        function* refreshBalances() {
            const ctx = yield* MutationCtx;
            const userId = yield* requireUserId(ctx);
            if (yield* deletingAccount(userId)) {
                return 0;
            }
            const configured = yield* configuredClients();
            if ((yield* accessForUser(ctx, userId, configured)) !== "allowed") {
                return 0;
            }
            const reader = yield* DatabaseReader;
            const writer = yield* DatabaseWriter;
            const scheduler = yield* Scheduler;
            const now = yield* Clock.currentTimeMillis;
            const rows = yield* reader
                .table(bankAccountsTable)
                .index("by_userId", (q) => q.eq("userId", userId))
                .collect();
            let scheduled = 0;
            for (const row of rows) {
                if (!isBankRow(row) || row.status !== "active" || row.balances !== true) {
                    continue;
                }
                if (row.balanceRequestedAt !== undefined && now - row.balanceRequestedAt < BALANCE_REFRESH_MS) {
                    continue;
                }
                yield* writer.table(bankAccountsTable).patch(row._id, { balanceRequestedAt: now });
                yield* scheduler.runAfter(Duration.zero, refs.internal.banking.requestBalance, { id: row._id });
                scheduled += 1;
            }
            return scheduled;
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const searchInstitutions = FunctionImpl.make(
    spec,
    "searchInstitutions",
    Effect.fn("Banking.searchInstitutions")(
        function* searchInstitutions({ providers, q: query, region }) {
            const ctx = yield* QueryCtx;
            yield* requireUserId(ctx);
            const reader = yield* DatabaseReader;
            const country = region === null ? null : region.trim().toUpperCase();
            const wanted = [...new Set(providers ?? DEFAULT_PROVIDERS)];
            const catchAllPages: (readonly InstitutionDoc[])[] = [];
            for (const provider of wanted) {
                catchAllPages.push(
                    yield* reader
                        .table(bankInstitutionsTable)
                        .index("by_retired_and_catchAll_and_provider", (range) =>
                            range.eq("retired", false).eq("catchAll", true).eq("provider", provider)
                        )
                        .take(CATCH_ALL_LIMIT)
                );
            }
            const catchAllRows = interleave(catchAllPages).slice(0, CATCH_ALL_LIMIT);
            const text = boundSearch(query);
            let rows: readonly InstitutionDoc[] = [];
            if (text !== "") {
                const localPages: (readonly InstitutionDoc[])[] = [];
                if (country !== null) {
                    for (const provider of wanted) {
                        localPages.push(
                            yield* reader
                                .table(bankInstitutionsTable)
                                .search("search_name", (search) =>
                                    search
                                        .search("name", text)
                                        .eq("retired", false)
                                        .eq("catchAll", false)
                                        .eq("provider", provider)
                                        .eq("country", country)
                                )
                                .take(REGION_ROWS)
                        );
                    }
                }
                const local = interleave(localPages).slice(0, REGION_ROWS);
                const globalPages: (readonly InstitutionDoc[])[] = [];
                for (const provider of wanted) {
                    globalPages.push(
                        yield* reader
                            .table(bankInstitutionsTable)
                            .search("search_name", (search) =>
                                search
                                    .search("name", text)
                                    .eq("retired", false)
                                    .eq("catchAll", false)
                                    .eq("provider", provider)
                            )
                            .take(INSTITUTION_SEARCH_LIMIT)
                    );
                }
                const localIds = new Set(local.map((row) => row._id));
                rows = [
                    ...local,
                    ...interleave(globalPages)
                        .filter((row) => !localIds.has(row._id))
                        .slice(0, INSTITUTION_SEARCH_LIMIT),
                ];
            } else if (country !== null) {
                const regionalPages: (readonly InstitutionDoc[])[] = [];
                for (const provider of wanted) {
                    regionalPages.push(
                        yield* (
                            reader
                                .table(bankInstitutionsTable)
                                .index(
                                    "by_retired_and_provider_and_country_and_popularity",
                                    (range) =>
                                        range.eq("retired", false).eq("provider", provider).eq("country", country),
                                    "desc"
                                )
                                // Catch-all rows share the country, so leave room for them before the cut.
                                .take(POPULAR_ROWS + catchAllRows.length)
                        )
                    );
                }
                rows = interleave(regionalPages)
                    .filter((row) => !row.catchAll)
                    .slice(0, POPULAR_ROWS);
            }
            return [...rows.map(institutionView), ...rankInstitutions(catchAllRows, country).map(institutionView)];
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const linkFailure = (recoveryErrors: boolean | undefined) => (error: BankingError) => {
    const failure = Effect.fail(error);
    return recoveryErrors ? providerFailure(error, failure) : failure;
};

const startLink = FunctionImpl.make(
    spec,
    "startLink",
    Effect.fn("Banking.startLink")(
        function* startLink({ institution: institutionId, language, platform, recoveryErrors, repair }) {
            const { runMutation } = yield* MutationRunner;
            const { runQuery } = yield* QueryRunner;
            const user = yield* bankingUser();
            if (user === null) {
                return { kind: "unavailable" as const };
            }
            const institution = yield* runQuery(refs.internal.banking.institutionFor, { id: institutionId });
            if (institution === null || institution.retired) {
                return { kind: "retired" as const };
            }
            const repaired = repair === null ? null : yield* runQuery(refs.internal.banking.pullTarget, { id: repair });
            // A repair can only heal the account it names: another provider's institution would start a fresh link.
            if (
                repair !== null &&
                (repaired === null || repaired.userId !== user.id || repaired.provider !== institution.provider)
            ) {
                return { kind: "failed" as const };
            }
            const configured = yield* configuredClients();
            const match = configured.find(({ name }) => name === institution.provider);
            if (match === undefined) {
                return { kind: "unavailable" as const };
            }
            const access = yield* accessForUser(yield* ActionCtx, user.id, configured);
            if (access !== "allowed") {
                return { kind: access };
            }
            const existing = yield* runQuery(refs.internal.banking.holderFor, {
                provider: match.name,
                userId: user.id,
            });
            if (existing.kind === "deleting") {
                return { kind: "failed" as const };
            }
            let holder: string;
            if (existing.kind === "holder") {
                ({ holder } = existing);
            } else {
                const created = yield* match.client
                    .createHolder({ email: user.email, id: user.id })
                    .pipe(Effect.catchTags({ BankingError: linkFailure(recoveryErrors) }));
                const saved = yield* runMutation(refs.internal.banking.saveHolder, {
                    holder: created,
                    provider: match.name,
                    userId: user.id,
                });
                if (saved.kind === "deleting") {
                    yield* match.client
                        .forgetUser(user.id, [created])
                        .pipe(
                            Effect.catchCause((cause) =>
                                Console.warn("[banking] could not forget a holder created during deletion", cause)
                            )
                        );
                    return { kind: "failed" as const };
                }
                ({ holder } = saved);
            }
            let intent: BankLinkIntent | null = null;
            if (repaired !== null) {
                intent = repaired.status === "active" ? "balances" : "access";
            }
            const repairRef = repaired === null ? null : yield* accountRef(repaired);
            const session = yield* match.client
                .startLink({
                    balances: true,
                    holder,
                    institution: institution.institution,
                    language: language ?? "en",
                    platform: platform ?? "web",
                    repair: repairRef,
                })
                .pipe(Effect.catchTags({ BankingError: linkFailure(recoveryErrors) }));
            // Decide the intent now: a webhook can reactivate the account before finishLink reads it,
            // which would hide a reconnect.
            if (intent !== null && repair !== null) {
                const saved = yield* runMutation(refs.internal.banking.saveLinkIntent, {
                    intent,
                    provider: match.name,
                    repair,
                    sessionId: session.id,
                    userId: user.id,
                });
                if (!saved) {
                    return { kind: "failed" as const };
                }
            }
            yield* runMutation(refs.internal.banking.countInstitutionUse, { id: institutionId });
            return { ...session, provider: match.name };
        },
        Effect.provide(outboundHttp),
        Effect.catchTags({
            BankingError: (error) =>
                Console.warn("[banking] link start failed", error).pipe(Effect.as({ kind: "failed" as const })),
        }),
        Effect.orDie
    )
);

const finishLink = FunctionImpl.make(
    spec,
    "finishLink",
    Effect.fn("Banking.finishLink")(
        function* finishLink({ completion, provider, recoveryErrors, repair, sessionId }) {
            const { runMutation } = yield* MutationRunner;
            const { runQuery } = yield* QueryRunner;
            const user = yield* bankingUser();
            if (user === null) {
                return { kind: "unavailable" as const };
            }
            const configured = yield* configuredClients();
            const access = yield* accessForUser(yield* ActionCtx, user.id, configured);
            if (access !== "allowed") {
                return { kind: access };
            }
            const match = configured.find(({ name }) => name === provider);
            if (match === undefined) {
                return { kind: "unavailable" as const };
            }
            const existing = yield* runQuery(refs.internal.banking.holderFor, { provider, userId: user.id });
            if (existing.kind !== "holder") {
                return { kind: "failed" as const };
            }
            const started =
                repair === null
                    ? null
                    : yield* runQuery(refs.internal.banking.linkIntentFor, {
                          provider,
                          sessionId,
                          userId: user.id,
                      });
            const target = repair === null ? null : yield* runQuery(refs.internal.banking.pullTarget, { id: repair });
            // Refuse before the exchange, or a missing or foreign target would save its accounts as a fresh link.
            if (repair !== null && (target === null || target.userId !== user.id || target.provider !== provider)) {
                return { kind: "failed" as const };
            }
            const repairRef = target === null ? null : yield* accountRef(target);
            const linked = yield* match.client
                .finishLink({
                    completion,
                    holder: existing.holder,
                    repair: repairRef,
                    sessionId,
                })
                .pipe(Effect.catchTags({ BankingError: linkFailure(recoveryErrors) }));
            const { accounts, grant } = linked;
            const [first] = accounts;
            const saved = yield* runMutation(refs.internal.banking.saveAccounts, {
                accounts,
                grant,
                provider,
                repair: repairRef !== null,
                userId: user.id,
            }).pipe(
                // A billed connection whose rows never saved has no owner left to unlink it from the app.
                Effect.catchCause((cause) =>
                    Effect.suspend(() => {
                        if (grant === null || repairRef !== null || first === undefined) {
                            return Effect.failCause(cause);
                        }
                        return match.client.disconnect({ grant, id: first.id }).pipe(
                            Effect.catchCause((failure) =>
                                Console.warn("[banking] could not release a link whose save failed", failure)
                            ),
                            Effect.andThen(Effect.failCause(cause))
                        );
                    })
                )
            );
            // A refused save means deletion began, so a just-billed Item must not outlive the failed link.
            if (saved.kind === "refused") {
                if (grant !== null && repairRef === null && first !== undefined) {
                    yield* match.client
                        .disconnect({ grant, id: first.id })
                        .pipe(
                            Effect.catchCause((failure) =>
                                Console.warn("[banking] could not release a refused link", failure)
                            )
                        );
                }
                return { kind: "failed" as const };
            }
            const after = repair === null ? null : yield* runQuery(refs.internal.banking.pullTarget, { id: repair });
            // The intent recorded at start decides what repaired means, since saveAccounts refreshes status after it.
            const repaired =
                repair === null ||
                (started !== null &&
                    started.repair === repair &&
                    target !== null &&
                    after !== null &&
                    target.userId === user.id &&
                    target.provider === provider &&
                    after.status === "active" &&
                    (started.intent === "access" || after.balances));
            return { added: saved.added, kind: "linked" as const, repaired };
        },
        Effect.provide(outboundHttp),
        Effect.catchTags({
            BankingError: (error) =>
                Console.warn("[banking] link finish failed", error).pipe(Effect.as({ kind: "failed" as const })),
        }),
        Effect.orDie
    )
);

const unlink = FunctionImpl.make(
    spec,
    "unlink",
    Effect.fn("Banking.unlink")(
        function* unlink({ id, onlyIfLapsed, recoveryErrors }) {
            const { runMutation } = yield* MutationRunner;
            const { runQuery } = yield* QueryRunner;
            const user = yield* bankingUser();
            if (user === null) {
                return false;
            }
            const target = yield* runQuery(refs.internal.banking.pullTarget, { id });
            if (target === null || target.userId !== user.id) {
                return false;
            }
            // A connection shared with a row that stays linked must not be ended at the provider.
            const last = yield* runMutation(refs.internal.banking.detachAccount, {
                accountId: target.accountId,
                id,
                linkSeq: target.linkSeq,
                onlyIfLapsed,
            });
            if (last === null && onlyIfLapsed === true) {
                return yield* Effect.die(new ConvexError({ code: "BANK_LINKED_AGAIN" }));
            }
            if (last !== true) {
                return last === false;
            }
            const configured = yield* configuredClients();
            const match = configured.find(({ name }) => name === target.provider);
            if (match === undefined) {
                return false;
            }
            const disconnected = yield* match.client.disconnect(yield* accountRef(target)).pipe(
                Effect.catchTags({ BankingError: linkFailure(recoveryErrors) }),
                Effect.as(true),
                Effect.catchTags({
                    BankingError: (error) =>
                        isAlreadyDisconnected(error)
                            ? Effect.succeed(true)
                            : Console.warn("[banking] disconnect failed", error).pipe(Effect.as(false)),
                })
            );
            if (!disconnected) {
                return false;
            }
            return yield* runMutation(refs.internal.banking.removeAccount, {
                accountId: target.accountId,
                id,
                linkSeq: target.linkSeq,
            });
        },
        Effect.provide(outboundHttp),
        Effect.orDie
    )
);

const accessFor = FunctionImpl.make(
    spec,
    "accessFor",
    Effect.fn("Banking.accessFor")(function* accessFor({ userId }) {
        const configured = yield* configuredClients();
        return yield* accessForUser(yield* QueryCtx, userId, configured);
    }, Effect.orDie)
);

const holderFor = FunctionImpl.make(
    spec,
    "holderFor",
    Effect.fn("Banking.holderFor")(function* holderFor({ provider, userId }) {
        if (yield* deletingAccount(userId)) {
            return { kind: "deleting" as const };
        }
        const row = yield* getByIndex(
            (yield* DatabaseReader).table(bankHoldersTable).get("by_userId_and_provider", userId, provider)
        );
        return row === null ? { kind: "none" as const } : { holder: row.holder, kind: "holder" as const };
    }, Effect.orDie)
);

const deleting = FunctionImpl.make(
    spec,
    "deleting",
    Effect.fn("Banking.deleting")(function* deleting({ userId }) {
        return yield* deletingAccount(userId);
    }, Effect.orDie)
);

const holdersOf = FunctionImpl.make(
    spec,
    "holdersOf",
    Effect.fn("Banking.holdersOf")(function* holdersOf({ userId }) {
        const rows = yield* (yield* DatabaseReader)
            .table(bankHoldersTable)
            .index("by_userId_and_provider", (q) => q.eq("userId", userId))
            .collect();
        return rows.map(({ holder, provider }) => ({ holder, provider }));
    }, Effect.orDie)
);

const saveHolder = FunctionImpl.make(
    spec,
    "saveHolder",
    Effect.fn("Banking.saveHolder")(function* saveHolder({ holder, provider, userId }) {
        if (yield* deletingAccount(userId)) {
            return { kind: "deleting" as const };
        }
        // A completed deletion clears the job's userId, so only the missing auth record still marks the user gone.
        const ctx = yield* MutationCtx;
        const authUser = yield* Effect.promise(() => authUserById(ctx, userId));
        if (authUser === null) {
            return { kind: "deleting" as const };
        }
        const reader = yield* DatabaseReader;
        const existing = yield* getByIndex(
            reader.table(bankHoldersTable).get("by_userId_and_provider", userId, provider)
        );
        if (existing !== null) {
            return { holder: existing.holder, kind: "saved" as const };
        }
        yield* (yield* DatabaseWriter).table(bankHoldersTable).insert({ holder, provider, userId });
        return { holder, kind: "saved" as const };
    }, Effect.orDie)
);

const saveLinkIntent = FunctionImpl.make(
    spec,
    "saveLinkIntent",
    Effect.fn("Banking.saveLinkIntent")(function* saveLinkIntent({ intent, provider, repair, sessionId, userId }) {
        if (yield* deletingAccount(userId)) {
            return false;
        }
        const row = yield* getByIndex(
            (yield* DatabaseReader).table(bankHoldersTable).get("by_userId_and_provider", userId, provider)
        );
        if (row === null) {
            return false;
        }
        yield* (yield* DatabaseWriter).table(bankHoldersTable).patch(row._id, {
            pendingLink: { intent, repair, sessionId },
        });
        return true;
    }, Effect.orDie)
);

const linkIntentFor = FunctionImpl.make(
    spec,
    "linkIntentFor",
    Effect.fn("Banking.linkIntentFor")(function* linkIntentFor({ provider, sessionId, userId }) {
        const row = yield* getByIndex(
            (yield* DatabaseReader).table(bankHoldersTable).get("by_userId_and_provider", userId, provider)
        );
        const pending = row?.pendingLink ?? null;
        // A second sign-in replaces the first, so only the session that started this link speaks for it.
        if (pending === null || pending.sessionId !== sessionId) {
            return null;
        }
        return { intent: pending.intent, repair: pending.repair };
    }, Effect.orDie)
);

const dropHolders = FunctionImpl.make(
    spec,
    "dropHolders",
    Effect.fn("Banking.dropHolders")(function* dropHolders({ userId }) {
        const reader = yield* DatabaseReader;
        const writer = yield* DatabaseWriter;
        const rows = yield* reader
            .table(bankHoldersTable)
            .index("by_userId_and_provider", (q) => q.eq("userId", userId))
            .collect();
        for (const row of rows) {
            yield* writer.table(bankHoldersTable).delete(row._id);
        }
        return null;
    }, Effect.orDie)
);

// Account deletion keeps these rows until `forgetBankUser` has read their grants, then clears them here.
const dropAccounts = FunctionImpl.make(
    spec,
    "dropAccounts",
    Effect.fn("Banking.dropAccounts")(function* dropAccounts({ userId }) {
        const writer = yield* DatabaseWriter;
        const rows = yield* (yield* DatabaseReader)
            .table(bankAccountsTable)
            .index("by_userId", (q) => q.eq("userId", userId))
            .take(PURGE_BATCH);
        for (const row of rows) {
            yield* writer.table(bankAccountsTable).delete(row._id);
        }
        return rows.length < PURGE_BATCH;
    }, Effect.orDie)
);

const displayNameOf = (account: { institution: string; last4: string | null; name: string }) => {
    const name = account.name.trim();
    const institution = account.institution.trim();
    const prefix = institution === "" || fold(name).includes(fold(institution)) ? "" : `${institution} `;
    const suffix = account.last4 === null ? "" : ` ••${account.last4}`;
    return `${prefix}${name}${suffix}`.trim();
};

// A bank account names the account, never the card network, so only its own name files into a ledger account:
// sharing an issuer is not sharing an account, and an ambiguous match is worse than a new one. A ledger account a
// live feed already files into is left out: a second feed would refile its overlapping history under its own keys.
const matchLedgerAccount = (
    account: BankAccount,
    ledger: readonly AccountsDoc[],
    fed: ReadonlySet<string>
): string | null => {
    const display = displayNameOf(account);
    const suffix = account.last4 === null ? "" : ` ••${account.last4}`;
    const withoutSuffix = suffix === "" ? display : display.slice(0, -suffix.length);
    const keys = new Set([merchantKey(account.name), merchantKey(withoutSuffix), merchantKey(display)]);
    keys.delete("");
    const last4 = account.last4 === null ? "" : merchantKey(account.last4);
    const matches = new Set<string>();
    for (const row of ledger) {
        // Archived accounts are not part of the wallet the phone matches against either.
        if (isPerson(row) || (row.archivedAt ?? null) !== null || fed.has(row.localId)) {
            continue;
        }
        const key = merchantKey(row.name);
        if (keys.has(key) || (last4 !== "" && containsTokens(key, last4))) {
            matches.add(row.localId);
        }
    }
    const [only] = matches;
    return matches.size === 1 && only !== undefined ? only : null;
};

const filesIntoFor = Effect.fn("Banking.filesIntoFor")(function* filesIntoFor(
    userId: string,
    provider: BankingProviderName,
    account: BankAccount,
    ledger: readonly AccountsDoc[],
    fed: ReadonlySet<string>,
    currency: string,
    seq: number,
    sortOrder: number,
    now: number
) {
    const display = displayNameOf(account);
    const matched = matchLedgerAccount(account, ledger, fed);
    if (matched !== null) {
        return { created: false, filesInto: matched };
    }
    const localId = yield* keyedLocalId(userId, `bank-account:${provider}:${account.id}`);
    const known = yield* getByIndex(
        (yield* DatabaseReader).table(accountsTable).get("by_user_and_localId", userId, localId)
    );
    if (known !== null) {
        return { created: false, filesInto: known.deletedAt === null ? localId : null };
    }
    yield* (yield* DatabaseWriter).table(accountsTable).insert({
        currency,
        customColor: null,
        dateCreated: now,
        deletedAt: null,
        deviceId: BANK_DEVICE_ID,
        emoji: null,
        icon: null,
        imageColor: null,
        imageKey: null,
        initialBalance: 0,
        initialBalanceDate: now,
        initialBalanceUsd: 0,
        kind: account.kind === "credit" ? "liability" : "asset",
        localId,
        name: display,
        seq,
        sortOrder,
        updatedAt: now,
        userId,
    });
    return { created: true, filesInto: localId };
});

// Sets the opening balance from the bank, once, and only on the account the server made for it. It waits for a
// history the provider refreshed at or after the snapshot and for a completed backfill, since charges arriving
// later would land outside an opening that already absorbed them.
const anchorOpening = Effect.fn("Banking.anchorOpening")(function* anchorOpening(id: Id<"bankAccounts">) {
    const reader = yield* DatabaseReader;
    const row = yield* getById(reader.table(bankAccountsTable).get(id));
    const balance = row?.balance ?? null;
    const filesInto = row?.filesInto ?? null;
    if (
        row === null ||
        row.anchoredAt !== undefined ||
        row.status !== "active" ||
        row.historyComplete === false ||
        balance === null ||
        row.cursor === undefined ||
        row.transactionsAsOf === undefined ||
        row.transactionsAsOf < balance.asOf ||
        filesInto === null
    ) {
        return null;
    }
    const account = yield* getByIndex(reader.table(accountsTable).get("by_user_and_localId", row.userId, filesInto));
    const created = yield* keyedLocalId(row.userId, `bank-account:${row.provider}:${row.openedAs ?? row.accountId}`);
    // A matched account or one already funded is the user's own, so its opening is theirs; stop looking at it.
    if (account !== null && (account.localId !== created || account.initialBalance !== 0)) {
        yield* (yield* DatabaseWriter)
            .table(bankAccountsTable)
            .patch(id, { anchoredAt: yield* Clock.currentTimeMillis });
        return null;
    }
    // The entries read below are this card's alone, so skip reading them for a balance that can never apply.
    if (account === null || account.deletedAt !== null || account.currency !== balance.currency) {
        return null;
    }
    const entries = yield* reader
        .table(bankEntriesTable)
        .index("by_bankAccountId", (q) => q.eq("bankAccountId", id))
        .collect();
    let history = 0;
    for (const entry of entries) {
        const postedAt = entry.postedAt ?? entry.date;
        if (entry.status !== "posted" || postedAt > balance.asOf) {
            continue;
        }
        const ledger = yield* getByIndex(
            reader.table(transactionsTable).get("by_user_and_localId", row.userId, entry.localId)
        );
        if (ledger === null) {
            continue;
        }
        // The bank counted even a row the user deleted, and its own amount is what the balance covered.
        history += (entry.income ?? ledger.income) ? entry.amount : -entry.amount;
    }
    const opening = openingFromBank({
        balance,
        currency: account.currency,
        history,
    });
    if (opening === null) {
        return null;
    }
    const now = yield* Clock.currentTimeMillis;
    const counter = yield* seqCounter(row.userId);
    const assignedSeq = counter.nextSeq;
    yield* (yield* DatabaseWriter).table(accountsTable).patch(account._id, {
        initialBalance: opening,
        initialBalanceUsd: null,
        seq: assignedSeq,
        // One tick past the row's copy: a device's offline edit is newer, an untouched copy is not.
        updatedAt: account.updatedAt + 1,
    });
    yield* counter.advanceTo(assignedSeq + 1);
    yield* (yield* DatabaseWriter).table(bankAccountsTable).patch(id, { anchoredAt: now, filedSeq: assignedSeq });
    return null;
});

type AccountIdentity = Pick<BankAccount, "institution" | "kind" | "last4">;

// A live feed claims its ledger account, so another feed with the same name and mask gets its own.
const fedAccounts = (rows: readonly BankAccountsDoc[]) =>
    new Set(rows.map((row) => row.filesInto ?? null).filter((filesInto) => filesInto !== null));

const looksLike = (left: AccountIdentity, right: AccountIdentity) =>
    left.last4?.length === 4 &&
    left.last4 === right.last4 &&
    left.kind === right.kind &&
    left.institution === right.institution;

// The ended rows a fresh link continues, by the provider's new account id. A persistent id decides where both sides
// have one. Otherwise the bank, kind and last four digits must name one row and one linked account: two real
// accounts can share all three, and a wrong guess would file one account's charges into the other.
const endedRowsFor = (
    accounts: readonly BankAccount[],
    rows: readonly BankAccountsDoc[],
    fed: ReadonlySet<string>
): ReadonlyMap<string, BankAccountsDoc> => {
    const continued = new Map<string, BankAccountsDoc>();
    const known = new Set(rows.map((row) => row.accountId));
    const proven = new Set(accounts.map((account) => account.persistentId).filter((id) => id !== undefined));
    for (const account of accounts) {
        if (known.has(account.id) || account.status === "disconnected") {
            continue;
        }
        const { persistentId } = account;
        const named = persistentId === undefined ? [] : rows.filter((row) => row.persistentId === persistentId);
        const isProven = named.length > 0;
        const candidates = isProven
            ? named
            : rows.filter(
                  (row) =>
                      looksLike(row, account) &&
                      (row.persistentId === undefined || (persistentId === undefined && !proven.has(row.persistentId)))
              );
        const isRivaled = accounts.some(
            (other) =>
                other.id !== account.id && (isProven ? other.persistentId === persistentId : looksLike(other, account))
        );
        const [only] = candidates;
        if (only === undefined || candidates.length > 1 || isRivaled || only.status !== "disconnected") {
            continue;
        }
        // It came back under its own id, so this one only looks like it.
        if (accounts.some((other) => other.id === only.accountId)) {
            continue;
        }
        // Another live feed took over its ledger account, and the two would file the same stretch twice.
        if (fed.has(only.filesInto ?? "")) {
            continue;
        }
        continued.set(account.id, only);
    }
    return continued;
};

// The provider's word that the history is whole can get lost, and nothing else may ask again.
const pullAfterWait = Effect.fn("Banking.pullAfterWait")(function* pullAfterWait(
    id: Id<"bankAccounts">,
    relinkedAt: number
) {
    yield* (yield* Scheduler).runAfter(Duration.millis(RELINK_WAIT_MS + MINUTE_MS), refs.internal.banking.pull, {
        id,
        relinkedAt,
    });
});

const continueRow = Effect.fn("Banking.continueRow")(function* continueRow(
    ended: BankAccountsDoc,
    accountId: string,
    now: number
) {
    // The cursor and the lease belong to the old link: a new history starts from its beginning, and a pull still
    // running on the old account must not write here.
    yield* (yield* DatabaseWriter).table(bankAccountsTable).patch(ended._id, {
        accountId,
        cursor: undefined,
        // Its records speak for its past, so nothing in the ledger is matched without one.
        firstHistoryAt: undefined,
        historyComplete: undefined,
        lapsedAt: undefined,
        openedAs: ended.openedAs ?? ended.accountId,
        pullAgain: undefined,
        pullLease: undefined,
        releasing: undefined,
        relinkedAt: now,
        transactionsAsOf: undefined,
    });
    yield* pullAfterWait(ended._id, now);
});

// A ledger account that was already there may hold entries an unlinked bank left without a record.
const startFirstHistory = Effect.fn("Banking.startFirstHistory")(function* startFirstHistory(
    id: Id<"bankAccounts">,
    linked: Effect.Success<ReturnType<typeof filesIntoFor>>,
    now: number
) {
    if (linked.created || linked.filesInto === null) {
        return;
    }
    yield* (yield* DatabaseWriter).table(bankAccountsTable).patch(id, { firstHistoryAt: now });
    yield* pullAfterWait(id, now);
});

// Ends a connection whose row gives up its key now. The job holds the only copy, so it asks for about a week.
const releaseLater = Effect.fn("Banking.releaseLater")(function* releaseLater(
    row: BankAccountsDoc & { readonly provider: BankingProviderName }
) {
    const ctx = yield* MutationCtx;
    yield* Effect.promise(() =>
        bankSyncPool.enqueueAction(
            ctx,
            Ref.getFunctionReference(refs.internal.banking.releaseLink),
            { accountId: row.accountId, grant: row.grant ?? null, provider: row.provider },
            { retry: { base: 3, initialBackoffMs: MINUTE_MS, maxAttempts: 10 } }
        )
    );
});

// A continued row holds the new credential, so the old one is ended here or never. A row still naming the old
// connection has its own copy, and may still be using it.
const releaseReplaced = Effect.fn("Banking.releaseReplaced")(function* releaseReplaced(
    ended: readonly BankAccountsDoc[]
) {
    const reader = yield* DatabaseReader;
    const released = new Set<string>();
    for (const row of ended) {
        const { connection } = row;
        if (!isBankRow(row) || connection === undefined || released.has(connection)) {
            continue;
        }
        if (row.grant === undefined && row.releasing !== true) {
            continue;
        }
        const { provider } = row;
        const holders = yield* reader
            .table(bankAccountsTable)
            .index("by_provider_and_connection", (q) => q.eq("provider", provider).eq("connection", connection))
            .take(1);
        if (holders.length > 0) {
            continue;
        }
        released.add(connection);
        yield* releaseLater(row);
    }
});

const releaseLink = FunctionImpl.make(
    spec,
    "releaseLink",
    Effect.fn("Banking.releaseLink")(
        function* releaseLink({ provider, ...old }) {
            const match = (yield* configuredClients()).find(({ name }) => name === provider);
            if (match === undefined) {
                return null;
            }
            // Any other failure dies, and the pool tries again.
            yield* match.client.disconnect(yield* accountRef(old)).pipe(
                Effect.catchIf(
                    (error: BankingError) => isAlreadyDisconnected(error),
                    () => Effect.void
                )
            );
            return null;
        },
        Effect.provide(outboundHttp),
        Effect.orDie
    )
);

const isRepaired = (row: BankAccountsDoc | null, connection: string) =>
    row !== null && !isLapsed(row) && (row.connection === undefined || row.connection === connection);

const saveAccounts = FunctionImpl.make(
    spec,
    "saveAccounts",
    Effect.fn("Banking.saveAccounts")(function* saveAccounts({ accounts, grant, provider, repair, userId }) {
        if (yield* deletingAccount(userId)) {
            return { kind: "refused" as const };
        }
        // A completed deletion clears the job's userId, so only the missing auth record still marks the user gone.
        const ctx = yield* MutationCtx;
        const authUser = yield* Effect.promise(() => authUserById(ctx, userId));
        if (authUser === null) {
            return { kind: "refused" as const };
        }
        const reader = yield* DatabaseReader;
        const writer = yield* DatabaseWriter;
        const scheduler = yield* Scheduler;
        const now = yield* Clock.currentTimeMillis;
        const counter = yield* seqCounter(userId);
        const { runMutation } = yield* MutationRunner;
        const sealed = grant === null ? null : yield* runMutation(refs.internal.bankGrants.seal, { grant });
        const ledgerAccounts = (yield* reader
            .table(accountsTable)
            .index("by_user_and_seq", (q) => q.eq("userId", userId))
            .collect()).filter((row) => row.deletedAt === null);
        const linkedRows = yield* reader
            .table(bankAccountsTable)
            .index("by_userId", (q) => q.eq("userId", userId))
            .collect();
        const fed = fedAccounts(linkedRows.filter((row) => row.status !== "disconnected"));
        const providerRows = linkedRows.filter((row) => row.provider === provider);
        // A repair speaks for a sign-in it did not replace, so it continues nothing.
        const relinked = repair ? [] : accounts;
        const continued = new Map([
            ...endedRowsFor(relinked, providerRows, fed),
            // The plan's end dropped the old link whole, so even an account back under its own id starts over.
            ...providerRows
                .filter((row) => isLapsed(row) && relinked.some(({ id }) => id === row.accountId))
                .map((row) => [row.accountId, row] as const),
        ]);
        // Claimed before any account is matched by name, or a sibling listed first would take the ledger account.
        for (const filesInto of fedAccounts([...continued.values()])) {
            fed.add(filesInto);
        }
        // No bank account carries a currency, so a created account takes the ledger's, which its entries convert from.
        const currency = (yield* setting(userId, "currency")) ?? "USD";
        const nextSortOrder = ledgerAccounts.reduce((highest, row) => Math.max(highest, row.sortOrder), -1) + 1;
        let created = 0;
        const added: Id<"bankAccounts">[] = [];
        const touched: Id<"bankAccounts">[] = [];
        for (const account of accounts) {
            const known = yield* getByIndex(
                reader.table(bankAccountsTable).get("by_provider_and_accountId", provider, account.id)
            );
            const ended = continued.get(account.id);
            const existing = known ?? ended ?? null;
            if (existing !== null && existing.userId !== userId) {
                continue;
            }
            // A repair replays the whole Item, so an account the user unlinked must not be brought back, nor one whose
            // sign-in the plan's end closed, or a new link replaced, while the repair was open.
            if (repair && !isRepaired(existing, account.connection)) {
                continue;
            }
            const access = { balances: account.balances, status: account.status };
            const justGranted =
                account.balances && (existing === null || ended !== undefined || existing.balances !== true);
            let id: Id<"bankAccounts">;
            let filesInto = existing?.filesInto ?? null;
            let filedSeq: number | null = null;
            if (existing === null) {
                const accountSeq = counter.nextSeq + created;
                const linked = yield* filesIntoFor(
                    userId,
                    provider,
                    account,
                    ledgerAccounts,
                    fed,
                    currency,
                    accountSeq,
                    nextSortOrder + created,
                    now
                );
                const { created: madeAccount, filesInto: linkedInto } = linked;
                if (madeAccount) {
                    created += 1;
                    filedSeq = accountSeq;
                }
                filesInto = linkedInto;
                const fields = {
                    accountId: account.id,
                    balance: nextBalance(null, account.balance, access),
                    balances: account.balances,
                    connection: account.connection,
                    filesInto,
                    institution: account.institution,
                    kind: account.kind,
                    last4: account.last4,
                    linkedAt: now,
                    name: account.name,
                    persistentId: account.persistentId,
                    provider,
                    status: account.status,
                    userId,
                };
                const inserted = yield* writer
                    .table(bankAccountsTable)
                    .insert(sealed === null ? fields : { ...fields, grant: sealed });
                id = inserted;
                added.push(inserted);
                yield* startFirstHistory(inserted, linked, now);
                if (filedSeq !== null) {
                    yield* writer.table(bankAccountsTable).patch(inserted, { filedSeq });
                }
            } else {
                id = existing._id;
                const fields = {
                    balance: nextBalance(existing.balance ?? null, account.balance, access),
                    balances: account.balances,
                    connection: account.connection,
                    institution: account.institution,
                    kind: account.kind,
                    last4: account.last4,
                    linkSeq: (existing.linkSeq ?? 0) + (repair ? 0 : 1),
                    name: account.name,
                    persistentId: account.persistentId ?? existing.persistentId,
                    status: account.status,
                };
                yield* writer
                    .table(bankAccountsTable)
                    .patch(existing._id, sealed === null ? fields : { ...fields, grant: sealed });
            }
            if (ended !== undefined) {
                yield* continueRow(ended, account.id, now);
            }
            // Claim it now, or a second account of this link matches the same ledger account.
            if (filesInto !== null && account.status !== "disconnected") {
                fed.add(filesInto);
            }
            touched.push(id);
            if (account.status === "active") {
                yield* scheduler.runAfter(Duration.zero, refs.internal.banking.pull, { id });
            }
            // The link's prefetch already spent today's balance ask, and its webhook can arrive before this row exists.
            if (justGranted) {
                yield* writer.table(bankAccountsTable).patch(id, { balanceRequestedAt: now });
                yield* scheduler.runAfter(Duration.minutes(5), refs.internal.banking.refreshAccount, { id });
            }
        }
        if (created > 0) {
            yield* counter.advanceTo(counter.nextSeq + created);
        }
        // After the counter settles: anchoring takes the next seq, which must not collide with the accounts just made.
        for (const id of touched) {
            yield* anchorOpening(id);
        }
        yield* releaseReplaced([...continued.values()]);
        return { added, kind: "saved" as const };
    }, Effect.orDie)
);

const setFilesInto = FunctionImpl.make(
    spec,
    "setFilesInto",
    Effect.fn("Banking.setFilesInto")(
        function* setFilesInto({ accountId, id }) {
            const userId = yield* requireUserId(yield* MutationCtx);
            const reader = yield* DatabaseReader;
            const row = yield* getById(reader.table(bankAccountsTable).get(id));
            if (row === null || row.userId !== userId || !isBankRow(row)) {
                return false;
            }
            if (accountId !== null) {
                const account = yield* getByIndex(
                    reader.table(accountsTable).get("by_user_and_localId", userId, accountId)
                );
                if (account === null || account.deletedAt !== null) {
                    return false;
                }
            }
            yield* (yield* DatabaseWriter).table(bankAccountsTable).patch(id, { filesInto: accountId });
            return true;
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const pullTarget = FunctionImpl.make(
    spec,
    "pullTarget",
    Effect.fn("Banking.pullTarget")(function* pullTarget({ id }) {
        const row = yield* getById((yield* DatabaseReader).table(bankAccountsTable).get(id));
        if (row === null || !isBankRow(row)) {
            return null;
        }
        return {
            accountId: row.accountId,
            balances: row.balances ?? false,
            cursor: row.cursor ?? null,
            firstHistoryAt: row.firstHistoryAt ?? null,
            grant: row.grant ?? null,
            institution: row.institution,
            isLapsed: isLapsed(row),
            isReleasing: row.releasing === true,
            last4: row.last4,
            linkSeq: row.linkSeq ?? 0,
            provider: row.provider,
            relinkedAt: row.relinkedAt ?? null,
            status: row.status,
            userId: row.userId,
        };
    }, Effect.orDie)
);

// Account deletion calls this to end each provider connection with its own credential. Once a lapsed account's has
// ended it has neither, and Plaid refuses a call without one, which would stop the deletion.
const accountsOf = FunctionImpl.make(
    spec,
    "accountsOf",
    Effect.fn("Banking.accountsOf")(function* accountsOf({ userId }) {
        const rows = yield* (yield* DatabaseReader)
            .table(bankAccountsTable)
            .index("by_userId", (q) => q.eq("userId", userId))
            .collect();
        const held = rows.filter(isBankRow).filter(mayHoldConnection);
        return held.map((row) => ({
            accountId: row.accountId,
            connection: row.connection ?? null,
            grant: row.grant ?? null,
            provider: row.provider,
        }));
    }, Effect.orDie)
);

const claimPull = FunctionImpl.make(
    spec,
    "claimPull",
    Effect.fn("Banking.claimPull")(function* claimPull({ id }) {
        const reader = yield* DatabaseReader;
        const row = yield* getById(reader.table(bankAccountsTable).get(id));
        if (row === null || isLapsed(row) || (yield* deletingAccount(row.userId))) {
            return null;
        }
        const writer = yield* DatabaseWriter;
        const now = yield* Clock.currentTimeMillis;
        if (row.pullLease !== undefined && row.pullLease.until > now) {
            yield* writer.table(bankAccountsTable).patch(id, { pullAgain: true });
            return null;
        }
        const token = SecureRandom.uuidV4Unsafe();
        yield* writer.table(bankAccountsTable).patch(id, {
            pullAgain: false,
            pullLease: { token, until: now + PULL_LEASE_MS },
        });
        return token;
    }, Effect.orDie)
);

interface FilingCount {
    entries: FiledEntry[];
    flagged: number;
    instants: number[];
    // Rows the server wrote, not just new ones: a patch or a tombstone needs a fresh seq to reach the other devices.
    written: number;
}

interface Filing {
    bankAccountId: Id<"bankAccounts">;
    categories: FilingCategory[];
    filed: FilingCount;
    filesInto: string | null;
    // Mercado Pago: no ledger account says whose rows are whose, so an equal amount alone is weak evidence.
    isWallet: boolean;
    ledgerCurrency: string;
    linkedIds: Map<string, boolean>;
    lookup: RateLookup;
    now: number;
    offsetAt: OffsetAt;
    relinkedAt: number | undefined;
    remembered: ReadonlyMap<string, Remembered>;
    seq: number;
    userId: string;
}

interface WrittenRow {
    amount: number;
    // Recorded from here on: an older record may omit them, and its comparison skips what it lacks.
    categoryId?: string | null;
    date: number;
    imageKey?: string | null;
    note: string;
    // The row's updatedAt right after this write; its absence is what makes a record fall back to field scores.
    updatedAt?: number;
}

// A relinked row has no record of what the bank wrote, so the current report is the baseline: a field the user
// changed from it stays theirs, and one that matches follows later reports.
const reportBaseline = (entry: BankEntry, row: TransactionsDoc): WrittenRow => ({
    amount: entry.amount,
    categoryId: row.categoryId,
    date: entry.date,
    imageKey: row.imageKey,
    note: entry.note.trim() === "" ? row.note : entry.note.trim(),
    updatedAt: row.updatedAt,
});

const recordMatches = (record: BankEntriesDoc, entry: BankEntry) =>
    record.amount === entry.amount &&
    record.date === entry.date &&
    record.note === entry.note &&
    record.postedAt === entry.postedAt &&
    record.status === entry.status;

// The row's updatedAt moves on every user write and the filer records it, so a mismatch means someone edited the
// row after the last bank write. A record from before the stamp compares the fields the bank tracks instead.
const differsFromFiling = (record: BankEntriesDoc, row: TransactionsDoc) =>
    (record.written.updatedAt !== undefined && row.updatedAt !== record.written.updatedAt) ||
    row.amount !== record.written.amount ||
    row.date !== record.written.date ||
    row.note !== record.written.note ||
    (record.written.categoryId !== undefined && row.categoryId !== record.written.categoryId) ||
    (record.written.imageKey !== undefined && row.imageKey !== record.written.imageKey);

// A custom rate is the user's, so it survives while an official one follows the date the bank moved.
const keptRateType = (row: TransactionsDoc) =>
    row.exchangeRateType === "custom" || row.exchangeRateType === "official" || row.exchangeRateType === "eur_reference"
        ? row.exchangeRateType
        : null;

const writeBankRecord = Effect.fn("Banking.writeBankRecord")(function* writeBankRecord(
    filing: Pick<Filing, "bankAccountId" | "relinkedAt" | "userId">,
    entry: BankEntry,
    localId: string,
    record: BankEntriesDoc | null,
    written: WrittenRow,
    origin: "filed" | "linked" = "filed",
    userEdited = false,
    paired: Pick<BankEntriesDoc, "pairedDate" | "transferId"> = {}
) {
    if (record !== null) {
        const patch = {
            amount: entry.amount,
            date: entry.date,
            note: entry.note,
            postedAt: entry.postedAt,
            status: entry.status,
            written,
            // A void carries a placeholder currency and no direction.
            ...(entry.status !== "void" && { currency: entry.currency, income: entry.income }),
        };
        yield* (yield* DatabaseWriter)
            .table(bankEntriesTable)
            .patch(record._id, userEdited ? { ...patch, userEdited } : patch);
        return;
    }
    yield* (yield* DatabaseWriter).table(bankEntriesTable).insert({
        amount: entry.amount,
        bankAccountId: filing.bankAccountId,
        currency: entry.currency,
        date: entry.date,
        income: entry.income,
        key: entry.key,
        localId,
        note: entry.note,
        origin,
        postedAt: entry.postedAt,
        relinkedAt: filing.relinkedAt,
        status: entry.status,
        userId: filing.userId,
        written,
        ...paired,
    });
});

const rewriteRow = Effect.fn("Banking.rewriteRow")(function* rewriteRow(
    filing: Filing,
    existing: TransactionsDoc,
    next: { amount: number; date: number; note: string },
    attachAccountId?: string
) {
    const category = filing.categories.find((candidate) => candidate.localId === existing.categoryId);
    const rateType = keptRateType(existing);
    const written = yield* entryRow(
        filing.lookup,
        existing.localId,
        {
            accountId: existing.accountId ?? null,
            amount: next.amount,
            categoryId: existing.categoryId,
            currency: existing.currency,
            date: DateTime.toDate(DateTime.makeUnsafe(next.date)),
            details: existing.details,
            exchangeRate: rateType === "custom" ? existing.exchangeRate : undefined,
            exchangeRateType: rateType,
            income: existing.income,
            note: next.note,
        },
        {
            calendar: zoneCalendar(filing.offsetAt),
            categoryName: category?.name ?? null,
            currency: filing.ledgerCurrency,
            now: DateTime.toDate(DateTime.makeUnsafe(filing.now)),
        }
    );
    const seq = filing.seq + filing.filed.written;
    // Two ticks: past a review confirmed on the stale row (one tick), behind the user's next clock-stamped edit.
    const updatedAt = existing.updatedAt + 2;
    // A note-only change keeps the frozen rate and the calendar fields, which have not moved.
    const fields =
        next.amount === existing.amount && next.date === existing.date
            ? { note: written.note, seq, updatedAt }
            : {
                  amount: written.amount,
                  amountUsd: written.amountUsd,
                  date: next.date,
                  day: written.day.getTime(),
                  exchangeRate: written.exchangeRate,
                  exchangeRateType: written.exchangeRateType,
                  month: written.month.getTime(),
                  note: written.note,
                  seq,
                  updatedAt,
              };
    yield* (yield* DatabaseWriter)
        .table(transactionsTable)
        .patch(existing._id, attachAccountId === undefined ? fields : { ...fields, accountId: attachAccountId });
    filing.filed.written += 1;
    if (next.amount !== existing.amount || next.date !== existing.date) {
        filing.filed.instants.push(next.date);
        if (next.date !== existing.date) {
            filing.filed.instants.push(existing.date);
        }
    }
    return { note: written.note, updatedAt };
});

interface LinkTarget {
    kind: "exact" | "repriced";
    row: TransactionsDoc;
}

/** One side of a transfer that forwarded emails already filed, which leaves no live row to link. */
const emailedTransfer = Effect.fn("Banking.emailedTransfer")(function* emailedTransfer(
    filing: Filing,
    entry: BankEntry
) {
    const reader = yield* DatabaseReader;
    const transfers = yield* reader
        .table(transfersTable)
        .index("by_user_and_deletedAt_and_date", (q) =>
            q
                .eq("userId", filing.userId)
                .eq("deletedAt", null)
                .gte("date", entry.date - EXACT_SPAN_MS)
                .lte("date", entry.date + EXACT_SPAN_MS)
        )
        .collect();
    const sides = transfers
        .filter((transfer) => {
            const [accountId, amount, currency] = entry.income
                ? [transfer.toAccountId, transfer.toAmount, transfer.toCurrency]
                : [transfer.fromAccountId, transfer.fromAmount, transfer.fromCurrency];
            return (
                transfer.deviceId === EMAIL_DEVICE_ID &&
                accountId === filing.filesInto &&
                currency === entry.currency &&
                Math.abs(amount - entry.amount) <= LINK_AMOUNT_EPSILON
            );
        })
        .sort((a, b) => Math.abs(a.date - entry.date) - Math.abs(b.date - entry.date));
    for (const transfer of sides) {
        const reported = yield* reader
            .table(bankEntriesTable)
            .index("by_userId_and_transferId", (q) => q.eq("userId", filing.userId).eq("transferId", transfer.localId))
            .collect();
        // A voided report no longer stands for its side, so the one that replaces it can.
        if (
            !reported.some(({ bankAccountId, status }) => bankAccountId === filing.bankAccountId && status !== "void")
        ) {
            return transfer;
        }
    }
    return null;
});

const linkTarget = Effect.fn("Banking.linkTarget")(function* linkTarget(filing: Filing, entry: BankEntry) {
    const reader = yield* DatabaseReader;
    const nearbyRows = reader.table(transactionsTable).index("by_user_and_deletedAt_and_date", (q) =>
        q
            .eq("userId", filing.userId)
            .eq("deletedAt", null)
            .gte("date", entry.date - LINK_SPAN_MS)
            .lte("date", entry.date + LINK_SPAN_MS)
    );
    const rows = yield* filing.isWallet ? nearbyRows.take(WALLET_LINK_ROWS) : nearbyRows.collect();
    // A split expense's rows hold only my share; the bank charges the whole table. One bounded read per new
    // entry, since each entry has its own window and the filing has no ledger copy to cache.
    const nearbyLoans = reader.table(transfersTable).index("by_user_and_deletedAt_and_date", (q) =>
        q
            .eq("userId", filing.userId)
            .eq("deletedAt", null)
            .gte("date", entry.date - LINK_SPAN_MS)
            .lte("date", entry.date + LINK_SPAN_MS)
    );
    const loans = yield* filing.isWallet ? nearbyLoans.take(WALLET_LINK_ROWS) : nearbyLoans.collect();
    if (filing.isWallet && Math.max(rows.length, loans.length) >= WALLET_LINK_ROWS) {
        return null;
    }
    const lentByEntry = new Map<string, number>();
    for (const loan of loans) {
        if (loan.splitForId == null) {
            continue;
        }
        lentByEntry.set(loan.splitForId, (lentByEntry.get(loan.splitForId) ?? 0) + loan.fromAmount);
    }
    const dayOf = (instant: number) => isoDay(instant, filing.offsetAt(instant));
    const isLikely = (row: TransactionsDoc) =>
        !filing.isWallet || sameMerchant(row.note, entry.note) || dayOf(row.date) === dayOf(entry.date);
    const paidAmount = (row: TransactionsDoc) => row.amount + (lentByEntry.get(row.localId) ?? 0);
    const candidates = rows.filter((row) => {
        if (row.income !== entry.income || row.currency !== entry.currency) {
            return false;
        }
        if (row.deviceId === BANK_DEVICE_ID || (row.feeForId ?? null) !== null) {
            return false;
        }
        return row.accountId == null || filing.filesInto === null || row.accountId === filing.filesInto;
    });
    // Rank first, then read each row's link status only until one is free: a linked row must not cost a query per row.
    // The cache spans the whole filing and the budget bounds one entry, so a page cannot exhaust its index reads.
    let reads = 0;
    const unlinked = (row: TransactionsDoc) => {
        const known = filing.linkedIds.get(row.localId);
        if (known !== undefined) {
            return Effect.succeed(!known);
        }
        if (reads >= LINK_READS_PER_ENTRY) {
            return Effect.succeed(false);
        }
        reads += 1;
        return getByIndex(reader.table(bankEntriesTable).get("by_userId_and_localId", filing.userId, row.localId)).pipe(
            Effect.map((linked) => {
                filing.linkedIds.set(row.localId, linked !== null);
                return linked === null;
            })
        );
    };
    const exact = candidates
        .filter((row) => {
            const span = row.onceRecurring ? LINK_SPAN_MS : EXACT_SPAN_MS;
            return (
                Math.abs(paidAmount(row) - entry.amount) <= LINK_AMOUNT_EPSILON &&
                Math.abs(row.date - entry.date) <= span &&
                isLikely(row)
            );
        })
        .sort(
            (a, b) =>
                Number(sameMerchant(b.note, entry.note)) - Number(sameMerchant(a.note, entry.note)) ||
                Math.abs(a.date - entry.date) - Math.abs(b.date - entry.date)
        );
    for (const row of exact) {
        if (yield* unlinked(row)) {
            return { kind: "exact" as const, row };
        }
    }
    const repriced = candidates
        .filter((row) => {
            if (!row.onceRecurring || !sameMerchant(row.note, entry.note)) {
                return false;
            }
            const ratio = entry.amount / row.amount;
            return ratio >= SUBSCRIPTION_PRICE_BAND.min && ratio <= SUBSCRIPTION_PRICE_BAND.max;
        })
        .sort((a, b) => Math.abs(a.date - entry.date) - Math.abs(b.date - entry.date));
    for (const row of repriced) {
        if (yield* unlinked(row)) {
            return { kind: "repriced" as const, row };
        }
    }
    return null;
});

const linkEntry = Effect.fn("Banking.linkEntry")(function* linkEntry(
    filing: Filing,
    entry: BankEntry,
    target: LinkTarget
) {
    const { row } = target;
    // A later entry on the same page must not read or link this row again.
    filing.linkedIds.set(row.localId, true);
    const attach = (row.accountId ?? null) === null && filing.filesInto !== null ? filing.filesInto : undefined;
    // The report is the baseline, so a field it already disagreed with stays the user's and one it
    // matched follows later reports; a repriced row was just written to these same amount and date.
    const baseline: WrittenRow = { amount: entry.amount, date: entry.date, note: entry.note };
    if (target.kind === "repriced") {
        yield* rewriteRow(filing, row, { amount: entry.amount, date: entry.date, note: row.note }, attach);
        yield* writeBankRecord(filing, entry, row.localId, null, baseline, "linked");
        return;
    }
    if (attach !== undefined) {
        // Two ticks, as in rewriteRow: a confirm made on the unlinked row ties at one and would drop the link.
        yield* (yield* DatabaseWriter).table(transactionsTable).patch(row._id, {
            accountId: attach,
            seq: filing.seq + filing.filed.written,
            updatedAt: row.updatedAt + 2,
        });
        filing.filed.written += 1;
        filing.filed.instants.push(row.date);
    }
    yield* writeBankRecord(filing, entry, row.localId, null, baseline, "linked");
});

const fileNewEntry = Effect.fn("Banking.fileNewEntry")(function* fileNewEntry(
    filing: Filing,
    entry: BankEntry,
    localId: string,
    record: BankEntriesDoc | null
) {
    // The transfer stands for this entry, which never had a row.
    if (record?.transferId !== undefined) {
        yield* writeBankRecord(filing, entry, localId, record, record.written);
        return;
    }
    // Only a transaction the bank reports for the first time can claim a row the user already logged.
    if (record === null) {
        const target = yield* linkTarget(filing, entry);
        if (target !== null) {
            yield* linkEntry(filing, entry, target);
            return;
        }
        const transfer = yield* emailedTransfer(filing, entry);
        if (transfer !== null) {
            // No `pairedAt`: a bank correction must not undo what the emails proved.
            const baseline: WrittenRow = { amount: entry.amount, date: entry.date, note: entry.note };
            yield* writeBankRecord(filing, entry, localId, null, baseline, "linked", false, {
                pairedDate: transfer.date,
                transferId: transfer.localId,
            });
            return;
        }
    }
    const rememberedId = filing.remembered.get(`${entry.income ? "in" : "out"}:${fold(entry.note)}`)?.categoryId;
    const categoryId =
        rememberedId ??
        filing.categories.find((candidate) => candidate.income === entry.income && candidate.parentId === null)
            ?.localId ??
        null;
    // A direction with no category at all gets one, so the entry is filed instead of skipped past for good.
    const category =
        filing.categories.find((candidate) => candidate.localId === categoryId) ??
        (yield* createCategory(filing, entry.income));
    const written = yield* entryRow(
        filing.lookup,
        localId,
        {
            accountId: filing.filesInto,
            amount: entry.amount,
            categoryId: category.localId,
            currency: entry.currency,
            date: DateTime.toDate(DateTime.makeUnsafe(entry.date)),
            details: null,
            income: entry.income,
            note: entry.note,
        },
        {
            calendar: zoneCalendar(filing.offsetAt),
            categoryName: category.name,
            currency: entry.currency,
            now: DateTime.toDate(DateTime.makeUnsafe(filing.now)),
        }
    );
    const unreviewed = needsReview(entry.date, filing.now);
    yield* (yield* DatabaseWriter).table(transactionsTable).insert({
        accountId: written.accountId,
        amount: written.amount,
        amountUsd: written.amountUsd,
        categoryId: written.categoryId,
        createdBy: null,
        currency: written.currency,
        customColor: written.customColor,
        date: entry.date,
        day: written.day.getTime(),
        deletedAt: null,
        details: written.details,
        deviceId: BANK_DEVICE_ID,
        emoji: written.emoji,
        exchangeRate: written.exchangeRate,
        exchangeRateType: written.exchangeRateType,
        feeForId: null,
        feeRate: null,
        icon: written.icon,
        imageColor: written.imageColor,
        imageKey: null,
        income: written.income,
        installmentId: null,
        localId,
        month: written.month.getTime(),
        note: written.note,
        onceRecurring: written.onceRecurring,
        paidVia: null,
        receipt: null,
        occurrencePeriod: null,
        recurringAnchorDay: written.recurringAnchorDay,
        recurringCoefficient: written.recurringCoefficient,
        recurringEndDate: null,
        recurringType: written.recurringType,
        seq: filing.seq + filing.filed.written,
        transferId: null,
        unreviewed,
        updatedAt: filing.now,
        userId: filing.userId,
    });
    filing.filed.written += 1;
    if (unreviewed) {
        filing.filed.flagged += 1;
    }
    filing.filed.instants.push(entry.date);
    filing.filed.entries.push({
        accountId: written.accountId,
        amount: written.amount,
        categoryId: written.categoryId,
        currency: written.currency,
        date: entry.date,
        income: written.income,
        localId,
        note: written.note,
        updatedAt: filing.now,
    });
    yield* writeBankRecord(filing, entry, localId, record, {
        amount: written.amount,
        categoryId: written.categoryId,
        date: entry.date,
        imageKey: null,
        note: written.note,
        updatedAt: filing.now,
    });
});

const rewriteEntry = Effect.fn("Banking.rewriteEntry")(function* rewriteEntry(
    filing: Filing,
    entry: BankEntry,
    existing: TransactionsDoc,
    record: BankEntriesDoc | null
) {
    // The record is missing after an unlink; the row is already the one this key names, so its edits stay.
    if (record === null) {
        yield* writeBankRecord(filing, entry, existing.localId, record, reportBaseline(entry, existing));
        return;
    }
    const amountOwned = existing.amount !== record.written.amount;
    const dateOwned = existing.date !== record.written.date;
    const noteOwned = existing.note !== record.written.note;
    const amount = amountOwned ? existing.amount : entry.amount;
    const date = dateOwned ? existing.date : entry.date;
    const note = noteOwned ? existing.note : entry.note;
    const rewrote = amount !== existing.amount || date !== existing.date || note !== existing.note;
    const rewritten = rewrote ? yield* rewriteRow(filing, existing, { amount, date, note }) : null;
    // The record is rewritten with this write's stamp, so this is the last moment a user edit can be told apart. A
    // legacy record has no stamp to prove the row is still the bank's, so it stays ineligible from here on.
    const stamped = record.written.updatedAt;
    const userEdited = record.userEdited === true || stamped === undefined || differsFromFiling(record, existing);
    yield* writeBankRecord(
        filing,
        entry,
        existing.localId,
        record,
        {
            amount: amountOwned ? record.written.amount : amount,
            categoryId: existing.categoryId,
            date: dateOwned ? record.written.date : date,
            imageKey: existing.imageKey,
            note: noteOwned ? record.written.note : (rewritten?.note ?? existing.note),
            updatedAt: rewritten?.updatedAt ?? stamped,
        },
        "filed",
        userEdited
    );
});

// A bank void or correction can reach rows a confirmed payment already tombstoned. While nobody has edited the
// transfer since, undoing it is safe: both rows come back, the transfer goes, and the normal filing then applies the
// correction. A transfer the user edited is theirs, so only the record moves.
const undoCardPayment = Effect.fn("Banking.undoCardPayment")(function* undoCardPayment(
    filing: Filing,
    record: BankEntriesDoc
) {
    const { transferId } = record;
    if (transferId === undefined || record.pairedAt === undefined) {
        return null;
    }
    const reader = yield* DatabaseReader;
    const transfer = yield* getByIndex(
        reader.table(transfersTable).get("by_user_and_localId", filing.userId, transferId)
    );
    if (transfer === null || transfer.deletedAt !== null || transfer.updatedAt !== record.pairedAt) {
        return null;
    }
    const records = yield* reader
        .table(bankEntriesTable)
        .index("by_userId_and_transferId", (q) => q.eq("userId", filing.userId).eq("transferId", transferId))
        .take(3);
    if (records.length !== 2) {
        return null;
    }
    const rows = yield* Effect.all(
        records.map((entry) =>
            getByIndex(reader.table(transactionsTable).get("by_user_and_localId", filing.userId, entry.localId))
        ),
        { concurrency: "unbounded" }
    );
    const restored: TransactionsDoc[] = [];
    for (const row of rows) {
        if (row === null || row.deletedAt === null || row.transferId !== transferId) {
            return null;
        }
        restored.push(row);
    }
    const writer = yield* DatabaseWriter;
    const nextSeq = () => filing.seq + filing.filed.written;
    for (const row of restored) {
        yield* writer.table(transactionsTable).patch(row._id, {
            deletedAt: null,
            restoredAt: restoreStamp(row, filing.now),
            seq: nextSeq(),
            transferId: null,
            updatedAt: row.updatedAt + 2,
        });
        filing.filed.written += 1;
        filing.filed.instants.push(row.date);
    }
    yield* writer.table(transfersTable).patch(transfer._id, {
        deletedAt: filing.now,
        seq: nextSeq(),
        updatedAt: transfer.updatedAt + 2,
    });
    filing.filed.written += 1;
    filing.filed.instants.push(transfer.date);
    const stamps = new Map(restored.map((row) => [row.localId, row.updatedAt + 2]));
    for (const entry of records) {
        // The undo bumped each row itself, so the record must move its stamp too or the next report would read the
        // server's own write as a user edit.
        const stamp = stamps.get(entry.localId);
        yield* writer.table(bankEntriesTable).patch(entry._id, {
            pairedAt: undefined,
            pairedDate: undefined,
            transferId: undefined,
            written: stamp === undefined ? entry.written : { ...entry.written, updatedAt: stamp },
        });
        // The rows are the user's again, so the push guard must stop answering for them.
        const converted = yield* getByIndex(
            reader.table(convertedPaymentsTable).get("by_userId_and_localId", filing.userId, entry.localId)
        );
        if (converted !== null) {
            yield* writer.table(convertedPaymentsTable).delete(converted._id);
        }
    }
    return { bankAccountIds: [...new Set(records.map((entry) => entry.bankAccountId))] };
});

interface CardPaymentSide {
    account: AccountsDoc;
    accountId: string;
    amount: number;
    amountUsd: number | null;
    bankAccountId: Id<"bankAccounts">;
    currency: string;
    date: number;
    entry: BankEntriesDoc;
    income: boolean;
    row: TransactionsDoc;
}

// The row still says what the bank wrote. A record stamped with the row's updatedAt compares exactly; one without
// the stamp predates it and is ineligible, because its fields cannot prove the user left everything else alone.
const uneditedSinceFiling = Effect.fn("Banking.uneditedSinceFiling")(function* uneditedSinceFiling(
    record: BankEntriesDoc,
    row: TransactionsDoc,
    userId: string,
    reads: SurveyReads
) {
    if (record.userEdited === true) {
        return false;
    }
    const stamp = record.written.updatedAt;
    if (stamp === undefined || row.updatedAt !== stamp) {
        return false;
    }
    return !(yield* editedLocally(userId, row, reads));
});

// The card takes the money in and the funding account pays it out. A debit on the card is a purchase, not a payment.
const samePayment = (outflow: CardPaymentSide, inflow: CardPaymentSide) =>
    outflow.accountId !== inflow.accountId &&
    outflow.currency === inflow.currency &&
    outflow.amount === inflow.amount &&
    Math.abs(outflow.date - inflow.date) <= CARD_PAYMENT_SPAN_MS &&
    toAccountKind(inflow.account.kind) === "liability" &&
    toAccountKind(outflow.account.kind) !== "liability";

// One side of a suggested payment, or null when either the bank record or its ledger row no longer supports it.
const cardPaymentSide = Effect.fn("Banking.cardPaymentSide")(function* cardPaymentSide({
    account,
    bank,
    entry,
    reads,
    row,
    userId,
}: {
    account: AccountsDoc | null;
    bank: BankAccountsDoc | null;
    entry: BankEntriesDoc;
    reads: SurveyReads;
    row: TransactionsDoc | null;
    userId: string;
}) {
    if (account === null || bank === null || row === null) {
        return null;
    }
    const accountId = bank.filesInto ?? null;
    if (account.deletedAt !== null || bank.status !== "active" || accountId === null) {
        return null;
    }
    if (row.accountId !== accountId || row.currency === null || row.deletedAt !== null) {
        return null;
    }
    if (entry.origin !== "filed" || entry.status !== "posted") {
        return null;
    }
    if (!(yield* uneditedSinceFiling(entry, row, userId, reads))) {
        return null;
    }
    return {
        account,
        accountId,
        amount: row.amount,
        amountUsd: row.amountUsd,
        bankAccountId: bank._id,
        currency: row.currency,
        date: row.date,
        entry,
        income: row.income,
        row,
    };
});

interface CardPaymentPair {
    inflow: CardPaymentSide;
    outflow: CardPaymentSide;
}

// Reads the entries a payment could pair, then a row only for entries with an equal amount on the other side.
// Any page that fills, or a survey too big to read whole, may hide a twin, so nothing is suggested at all.
const surveyCardPayments = Effect.fn("Banking.surveyCardPayments")(function* surveyCardPayments(
    userId: string,
    now: number
) {
    const reader = yield* DatabaseReader;
    const reads: SurveyReads = { exhausted: false, reads: 0 };
    // Lapsed accounts suggest nothing, so they must not use up the cap either.
    const bankRows = (yield* reader
        .table(bankAccountsTable)
        .index("by_userId", (q) => q.eq("userId", userId))
        .collect()).filter((row) => !isLapsed(row));
    // Too many links to read them all, and one left out could change any pair, so no suggestion is safe.
    if (bankRows.filter(isBankRow).length >= CARD_PAYMENT_BANKS) {
        return [];
    }
    const accountRows = yield* reader
        .table(accountsTable)
        .index("by_user_and_seq", (q) => q.eq("userId", userId))
        .collect();
    const accounts = new Map(
        accountRows.filter((account) => account.deletedAt === null).map((account) => [account.localId, account])
    );
    const since = now - CARD_PAYMENT_WINDOW_MS;
    const until = now + DAY_MS;
    const anchors: { bank: BankAccountsDoc; entry: BankEntriesDoc }[] = [];
    for (const bank of bankRows) {
        if (bank.status !== "active" || (bank.filesInto ?? null) === null) {
            continue;
        }
        const entries = yield* reader
            .table(bankEntriesTable)
            .index("by_bankAccountId_and_date", (q) => q.eq("bankAccountId", bank._id).gte("date", since), "desc")
            .take(CARD_PAYMENT_ROWS);
        // A filled page may hide the twin that made or broke any pair, so no suggestion is safe for any account.
        if (entries.length >= CARD_PAYMENT_ROWS) {
            return [];
        }
        for (const entry of entries) {
            if (
                entry.date > until ||
                entry.origin !== "filed" ||
                entry.status !== "posted" ||
                entry.transferId !== undefined ||
                entry.dismissedAt !== undefined
            ) {
                continue;
            }
            anchors.push({ bank, entry });
        }
    }
    // Direction and currency live on the ledger row, not the record, so the only read-free filter is a shared amount.
    // An amount no other entry reports cannot pair, so its row is never read.
    const amounts = new Map<number, number>();
    for (const { entry } of anchors) {
        amounts.set(entry.amount, (amounts.get(entry.amount) ?? 0) + 1);
    }
    const wanted = anchors.filter(({ entry }) => (amounts.get(entry.amount) ?? 0) > 1);
    const sides = (yield* Effect.all(
        wanted.map(({ bank, entry }) =>
            Effect.gen(function* paymentSide() {
                if (!surveyRead(reads)) {
                    return null;
                }
                const row = yield* getByIndex(
                    reader.table(transactionsTable).get("by_user_and_localId", userId, entry.localId)
                );
                return yield* cardPaymentSide({
                    account: accounts.get(bank.filesInto ?? "") ?? null,
                    bank,
                    entry,
                    reads,
                    row,
                    userId,
                });
            })
        ),
        { concurrency: 16 }
    )).filter((side) => side !== null);
    // A survey that ran out of reads did not see every row it needed, so it cannot vouch for any pair.
    return reads.exhausted ? [] : sides;
});

// A pair is offered only when each side names exactly one counterpart: a second equal credit means the bank moved
// two payments and the app cannot tell which is which.
const cardPaymentPairs = (sides: readonly CardPaymentSide[]): CardPaymentPair[] => {
    const ordered = [...sides].sort((left, right) => left.date - right.date);
    const matches = new Map<string, CardPaymentSide[]>();
    const match = (outflow: CardPaymentSide, inflow: CardPaymentSide) => {
        for (const [side, other] of [
            [outflow, inflow],
            [inflow, outflow],
        ] as const) {
            const known = matches.get(side.entry._id) ?? [];
            known.push(other);
            matches.set(side.entry._id, known);
        }
    };
    for (let index = 0; index < ordered.length; index += 1) {
        const outflow = ordered[index];
        if (outflow === undefined || outflow.income) {
            continue;
        }
        for (let right = index + 1; right < ordered.length; right += 1) {
            const inflow = ordered[right];
            if (inflow === undefined || inflow.date - outflow.date > CARD_PAYMENT_SPAN_MS) {
                break;
            }
            if (inflow.income && samePayment(outflow, inflow)) {
                match(outflow, inflow);
            }
        }
        for (let left = index - 1; left >= 0; left -= 1) {
            const inflow = ordered[left];
            if (inflow === undefined || outflow.date - inflow.date > CARD_PAYMENT_SPAN_MS) {
                break;
            }
            if (inflow.income && samePayment(outflow, inflow)) {
                match(outflow, inflow);
            }
        }
    }
    const pairs: CardPaymentPair[] = [];
    for (const outflow of sides) {
        const [inflow, ...others] = matches.get(outflow.entry._id) ?? [];
        if (outflow.income || inflow === undefined || others.length > 0) {
            continue;
        }
        if ((matches.get(inflow.entry._id) ?? []).length !== 1) {
            continue;
        }
        pairs.push({ inflow, outflow });
    }
    return pairs;
};

// The pair the user confirmed becomes one transfer in place of both rows. Both rows and both bank records keep
// the transfer id, so a later pull leaves the tombstones alone, Recently Deleted hides them, and neither is
// suggested again.
const convertCardPayment = Effect.fn("Banking.convertCardPayment")(function* convertCardPayment({
    inflow,
    now,
    offsetAt,
    outflow,
    seq,
    userId,
}: {
    inflow: CardPaymentSide;
    now: number;
    offsetAt: OffsetAt;
    outflow: CardPaymentSide;
    seq: number;
    userId: string;
}) {
    const writer = yield* DatabaseWriter;
    const localId = yield* keyedLocalId(userId, `bank-transfer:${outflow.entry.key}:${inflow.entry.key}`);
    const note = outflow.row.note.trim() === "" ? inflow.row.note : outflow.row.note;
    const legs = legColumns(
        {
            date: DateTime.toDate(DateTime.makeUnsafe(outflow.date)),
            exchangeRate: 1,
            exchangeRateType: null,
            fromAccountId: outflow.accountId,
            fromAmount: outflow.amount,
            fromCurrency: outflow.currency,
            note,
            toAccountId: inflow.accountId,
            toAmount: inflow.amount,
            toCurrency: inflow.currency,
        },
        outflow.amountUsd,
        inflow.amountUsd,
        { calendar: zoneCalendar(offsetAt), now: DateTime.toDate(DateTime.makeUnsafe(now)) }
    );
    let written = 0;
    for (const side of [outflow, inflow]) {
        yield* writer.table(transactionsTable).patch(side.row._id, {
            deletedAt: now,
            seq: seq + written,
            transferId: localId,
            updatedAt: side.row.updatedAt + 2,
        });
        // Backend-only, so a disconnect that deletes the bank entry cannot take the conversion with it.
        const converted = yield* getByIndex(
            (yield* DatabaseReader).table(convertedPaymentsTable).get("by_userId_and_localId", userId, side.row.localId)
        );
        yield* converted === null
            ? writer.table(convertedPaymentsTable).insert({
                  localId: side.row.localId,
                  transferId: localId,
                  userId,
              })
            : writer.table(convertedPaymentsTable).patch(converted._id, { transferId: localId });
        written += 1;
    }
    const transfer = {
        ...legs,
        createdBy: null,
        date: legs.date.getTime(),
        dateCreated: now,
        day: legs.day.getTime(),
        deletedAt: null,
        deviceId: BANK_DEVICE_ID,
        localId,
        month: legs.month.getTime(),
        seq: seq + written,
        updatedAt: now,
        userId,
    };
    // An undone conversion leaves its transfer tombstoned under the same key, so a second confirm revives it.
    const known = yield* getByIndex(
        (yield* DatabaseReader).table(transfersTable).get("by_user_and_localId", userId, localId)
    );
    const fields =
        known === null || known.deletedAt === null ? transfer : { ...transfer, restoredAt: restoreStamp(known, now) };
    yield* known === null
        ? writer.table(transfersTable).insert(transfer)
        : writer.table(transfersTable).patch(known._id, fields);
    written += 1;
    const paired = { pairedAt: now, pairedDate: legs.date.getTime(), transferId: localId };
    yield* writer.table(bankEntriesTable).patch(outflow.entry._id, paired);
    yield* writer.table(bankEntriesTable).patch(inflow.entry._id, paired);
    return { highestSeq: seq + written - 1, instants: [outflow.date, inflow.date], written };
});

const cardPayments = FunctionImpl.make(
    spec,
    "cardPayments",
    Effect.fn("Banking.cardPayments")(
        function* cardPayments({ now }) {
            const ctx = yield* QueryCtx;
            const userId = yield* requireUserId(ctx);
            const suggestions = cardPaymentPairs(yield* surveyCardPayments(userId, now)).map(({ inflow, outflow }) => ({
                currency: outflow.currency,
                inflow: {
                    accountId: inflow.accountId,
                    amount: inflow.amount,
                    date: inflow.date,
                    localId: inflow.row.localId,
                },
                outflow: {
                    accountId: outflow.accountId,
                    amount: outflow.amount,
                    date: outflow.date,
                    localId: outflow.row.localId,
                },
            }));
            return suggestions
                .sort((left, right) => right.outflow.date - left.outflow.date)
                .slice(0, CARD_PAYMENT_LIMIT);
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const confirmCardPayment = FunctionImpl.make(
    spec,
    "confirmCardPayment",
    Effect.fn("Banking.confirmCardPayment")(
        function* confirmCardPayment({ inflowAmount, inflowDate, inflowId, outflowAmount, outflowDate, outflowId }) {
            const ctx = yield* MutationCtx;
            const userId = yield* requireUserId(ctx);
            if ((yield* deletingAccount(userId)) || inflowId === outflowId) {
                return { kind: "changed" as const };
            }
            // Revalidate against the same survey the query reads: dismissal, the server's 45-day window, direction,
            // the tolerated clock skew and uniqueness all have to still say this is the one pair.
            const now = yield* Clock.currentTimeMillis;
            const pair = cardPaymentPairs(yield* surveyCardPayments(userId, now)).find(
                (candidate) => candidate.outflow.row.localId === outflowId && candidate.inflow.row.localId === inflowId
            );
            if (pair === undefined) {
                return { kind: "changed" as const };
            }
            // The sheet froze what it showed; a leg the bank or a device corrected since is not the one it confirmed.
            if (
                pair.outflow.amount !== outflowAmount ||
                pair.outflow.date !== outflowDate ||
                pair.inflow.amount !== inflowAmount ||
                pair.inflow.date !== inflowDate
            ) {
                return { kind: "changed" as const };
            }
            const counter = yield* seqCounter(userId);
            const converted = yield* convertCardPayment({
                inflow: pair.inflow,
                now,
                offsetAt: yield* zoneOffset(userId, now),
                outflow: pair.outflow,
                seq: counter.nextSeq,
                userId,
            });
            yield* counter.advanceTo(counter.nextSeq + converted.written);
            const writer = yield* DatabaseWriter;
            for (const bankAccountId of new Set([pair.outflow.bankAccountId, pair.inflow.bankAccountId])) {
                yield* writer.table(bankAccountsTable).patch(bankAccountId, { filedSeq: converted.highestSeq });
            }
            yield* scheduleCellRefresh(userId, counter.cells, converted.instants);
            yield* scheduleBudgetAlertCheck(userId);
            return { kind: "done" as const };
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

const dismissCardPayment = FunctionImpl.make(
    spec,
    "dismissCardPayment",
    Effect.fn("Banking.dismissCardPayment")(
        function* dismissCardPayment({ inflowId, outflowId }) {
            const ctx = yield* MutationCtx;
            const userId = yield* requireUserId(ctx);
            if ((yield* deletingAccount(userId)) || inflowId === outflowId) {
                return false;
            }
            const reader = yield* DatabaseReader;
            const records: BankEntriesDoc[] = [];
            for (const localId of [outflowId, inflowId]) {
                const record = yield* getByIndex(
                    reader.table(bankEntriesTable).get("by_userId_and_localId", userId, localId)
                );
                if (record === null || record.origin !== "filed" || record.transferId !== undefined) {
                    return false;
                }
                records.push(record);
            }
            const now = yield* Clock.currentTimeMillis;
            const writer = yield* DatabaseWriter;
            for (const record of records) {
                yield* writer.table(bankEntriesTable).patch(record._id, { dismissedAt: now });
            }
            return true;
        },
        Effect.catchTags({ Unauthenticated: dieAsConvexError }),
        Effect.orDie
    )
);

// The pairing window is a rule about the two bank dates, so a correction that moves a leg past it invalidates the
// conversion just as a void or an amount change does.
const pairedLegOutOfSpan = Effect.fn("Banking.pairedLegOutOfSpan")(function* pairedLegOutOfSpan(
    filing: Filing,
    record: BankEntriesDoc,
    entry: BankEntry
) {
    if (record.transferId === undefined) {
        return false;
    }
    const sibling = (yield* (yield* DatabaseReader)
        .table(bankEntriesTable)
        .index("by_userId_and_transferId", (q) => q.eq("userId", filing.userId).eq("transferId", record.transferId))
        .take(3)).find((candidate) => candidate.localId !== record.localId);
    return sibling !== undefined && Math.abs(entry.date - sibling.date) > CARD_PAYMENT_SPAN_MS;
});

// A report the conversion no longer matches. "none" leaves the record alone, "kept" means the transfer is the
// user's so only the record moves, and "reopened" hands back the restored row and cleared record.
const reopenIfInvalidated = Effect.fn("Banking.reopenIfInvalidated")(function* reopenIfInvalidated(
    filing: Filing,
    record: BankEntriesDoc | null,
    entry: BankEntry,
    localId: string
) {
    if (record === null || record.transferId === undefined) {
        return { kind: "none" as const };
    }
    const invalidated =
        entry.status === "void" || entry.amount !== record.amount || (yield* pairedLegOutOfSpan(filing, record, entry));
    if (!invalidated) {
        return { kind: "none" as const };
    }
    const undone = yield* undoCardPayment(filing, record);
    if (undone === null) {
        return { kind: "kept" as const, written: record.written };
    }
    const reader = yield* DatabaseReader;
    return {
        bankAccountIds: undone.bankAccountIds,
        existing: yield* getByIndex(reader.table(transactionsTable).get("by_user_and_localId", filing.userId, localId)),
        kind: "reopened" as const,
        record: { ...record, pairedAt: undefined, pairedDate: undefined, transferId: undefined },
    };
});

type FilingTail = Pick<Filing, "filed" | "now" | "seq" | "userId">;

const tombstoneRow = Effect.fn("Banking.tombstoneRow")(function* tombstoneRow(
    filing: FilingTail,
    row: TransactionsDoc | null
) {
    if (row === null || row.deletedAt !== null) {
        return;
    }
    yield* (yield* DatabaseWriter)
        .table(transactionsTable)
        .patch(row._id, { deletedAt: filing.now, seq: filing.seq + filing.filed.written });
    filing.filed.written += 1;
    filing.filed.instants.push(row.date);
});

// The counter, the bank accounts a page touched and the rows it wrote: one tail shared by every filing pass.
const finishFiling = Effect.fn("Banking.finishFiling")(function* finishFiling(
    filing: FilingTail,
    counter: Effect.Success<ReturnType<typeof seqCounter>>,
    affected: ReadonlySet<Id<"bankAccounts">>
) {
    if (filing.filed.written > 0) {
        yield* counter.advanceTo(counter.nextSeq + filing.filed.written);
        for (const bankAccountId of affected) {
            yield* (yield* DatabaseWriter)
                .table(bankAccountsTable)
                .patch(bankAccountId, { filedSeq: filing.seq + filing.filed.written - 1 });
        }
        yield* scheduleCellRefresh(filing.userId, counter.cells, filing.filed.instants);
        yield* emitEntriesFiled(filing.userId, filing.filed.entries, filing.now);
        yield* scheduleBudgetAlertCheck(filing.userId);
    }
    if (filing.filed.flagged > 0) {
        yield* alertReviewQueue(filing.userId, filing.filed.flagged, filing.now);
    }
});

// The direction and currency the bank reported, or null when nothing proves them: a record from before both were
// stored has only its ledger row to say, and a row the user edited says what the user wanted.
const reportedSide = (record: BankEntriesDoc, row: TransactionsDoc | null) => {
    if (record.income !== undefined && record.currency !== undefined) {
        return { currency: record.currency, income: record.income };
    }
    const isUntouched =
        row !== null &&
        record.written.updatedAt !== undefined &&
        record.userEdited !== true &&
        !differsFromFiling(record, row);
    return isUntouched ? { currency: row.currency, income: row.income } : null;
};

// What a pass asks of the record alone, so a ledger row is read only for a record that could still match.
const fitsPass = (
    pass: Exclude<typeof ClaimPass.Type, "kept">,
    record: BankEntriesDoc,
    entry: BankEntry,
    isSameDay: boolean
) => {
    const isSameMerchant = sameMerchant(record.note, entry.note);
    if (pass === "settled") {
        return record.status === "pending" && (isSameDay || isSameMerchant);
    }
    if (!isSameDay || (pass !== "unproven" && record.status !== entry.status)) {
        return false;
    }
    if (pass === "merchant") {
        return isSameMerchant;
    }
    return pass === "renamed" || record.note === entry.note;
};

// Whether a record that fits the pass stands for the entry. A wrong match on a row nobody sees would hide a real
// charge, while a missed one only shows a charge twice, so a deleted or transferred row needs the same merchant.
const standsFor = (
    pass: Exclude<typeof ClaimPass.Type, "kept">,
    record: BankEntriesDoc,
    row: TransactionsDoc | null,
    entry: BankEntry
) => {
    const isHidden = row === null || row.deletedAt !== null;
    const isSameText = record.note === entry.note || sameMerchant(record.note, entry.note);
    // A hold can vanish, so a hidden one also needs the very same moment: an equal sale later that day is new.
    if (isHidden && (!isSameText || (record.status === "pending" && record.date !== entry.date))) {
        return false;
    }
    const side = reportedSide(record, row);
    return pass === "unproven"
        ? side === null
        : side !== null && side.income === entry.income && side.currency === entry.currency;
};

// A charge this link filed on its own while half the history hid its old record. The user has not changed it, or
// has deleted it as a duplicate, so the old record can still take its place.
const isStandIn = (record: BankEntriesDoc, row: TransactionsDoc | null, relinkedAt: number) =>
    record._creationTime > relinkedAt &&
    record.origin === "filed" &&
    record.transferId === undefined &&
    row !== null &&
    (row.deletedAt !== null || (record.userEdited !== true && !differsFromFiling(record, row)));

// A new link reports the charges an ended one already filed, under new ids. Giving the old record the new id keeps
// everything it knows: the row, its edits, a deletion, a transfer. One record answers for one reported charge, so
// two equal purchases need two records and the one without is filed.
const claimRecords = FunctionImpl.make(
    spec,
    "claimRecords",
    Effect.fn("Banking.claimRecords")(function* claimRecords({ id, lease, pass, txs }) {
        const reader = yield* DatabaseReader;
        const bank = yield* getById(reader.table(bankAccountsTable).get(id));
        if (bank === null || bank.pullLease?.token !== lease || (yield* deletingAccount(bank.userId))) {
            return false;
        }
        const { relinkedAt, userId } = bank;
        if (relinkedAt === undefined) {
            return false;
        }
        const offsetAt = yield* zoneOffset(userId, yield* Clock.currentTimeMillis);
        const dayOf = (instant: number) => isoDay(instant, offsetAt(instant));
        const entries = txs.flatMap((tx) => {
            const entry = toBankEntry(bank.provider, tx, offsetAt);
            // A charge the bank voids under its old id is spoken for, and stands for no other.
            return entry === null || (entry.status === "void" && pass !== "kept") ? [] : [entry];
        });
        // Equal charges share their candidates, so each record and ledger row is read once however many of them ask.
        const rows = new Map<string, TransactionsDoc | null>();
        const records = new Map<number, readonly BankEntriesDoc[]>();
        const claimed = new Set<Id<"bankEntries">>();
        const copies: BankEntriesDoc[] = [];
        const rowOf = Effect.fn("Banking.rowOf")(function* rowOf(localId: string) {
            const known = rows.get(localId);
            if (known !== undefined) {
                return known;
            }
            const found = yield* getByIndex(
                reader.table(transactionsTable).get("by_user_and_localId", userId, localId)
            );
            rows.set(localId, found);
            return found;
        });
        const recordsOf = Effect.fn("Banking.recordsOf")(function* recordsOf(amount: number) {
            const known = records.get(amount);
            if (known !== undefined) {
                return known;
            }
            const dates = entries.filter((entry) => entry.amount === amount).map((entry) => entry.date);
            const found = yield* reader
                .table(bankEntriesTable)
                .index("by_bankAccountId_and_amount_and_date", (q) =>
                    q
                        .eq("bankAccountId", id)
                        .eq("amount", amount)
                        .gte("date", Math.min(...dates) - SETTLE_SPAN_MS)
                        .lte("date", Math.max(...dates) + DAY_MS)
                )
                .collect();
            records.set(amount, found);
            return found;
        });
        for (const entry of entries) {
            const filed = yield* getByIndex(reader.table(bankEntriesTable).get("by_userId", userId, entry.key));
            if (pass === "kept" && filed?.bankAccountId === id) {
                yield* (yield* DatabaseWriter).table(bankEntriesTable).patch(filed._id, { relinkedAt });
            }
            if (
                pass === "kept" ||
                (filed !== null &&
                    !(filed.bankAccountId === id && isStandIn(filed, yield* rowOf(filed.localId), relinkedAt)))
            ) {
                continue;
            }
            const candidates = (yield* recordsOf(entry.amount))
                .filter(
                    (record) =>
                        record.relinkedAt !== relinkedAt &&
                        !claimed.has(record._id) &&
                        record.date >= entry.date - SETTLE_SPAN_MS &&
                        record.date <= entry.date + DAY_MS &&
                        // A voided charge never happened, and one that posted cannot go back to pending.
                        (record.status === entry.status || (record.status === "pending" && entry.status === "posted"))
                )
                .sort(
                    (a, b) =>
                        Number(b.status === entry.status) - Number(a.status === entry.status) ||
                        Number(sameMerchant(b.note, entry.note)) - Number(sameMerchant(a.note, entry.note)) ||
                        Math.abs(a.date - entry.date) - Math.abs(b.date - entry.date)
                );
            for (const record of candidates) {
                const isSameDay =
                    dayOf(record.date) === dayOf(entry.date) ||
                    (record.postedAt !== undefined && record.postedAt === entry.postedAt);
                if (
                    fitsPass(pass, record, entry, isSameDay) &&
                    standsFor(pass, record, yield* rowOf(record.localId), entry)
                ) {
                    claimed.add(record._id);
                    yield* (yield* DatabaseWriter).table(bankEntriesTable).patch(record._id, {
                        currency: entry.currency,
                        income: entry.income,
                        key: entry.key,
                        relinkedAt,
                    });
                    if (filed !== null) {
                        copies.push(filed);
                    }
                    break;
                }
            }
        }
        // With its match, or a stop in between would leave a copy that a later charge could be mistaken for.
        if (copies.length > 0) {
            const counter = yield* seqCounter(userId);
            const filing: FilingTail = {
                filed: { entries: [], flagged: 0, instants: [], written: 0 },
                now: yield* Clock.currentTimeMillis,
                seq: counter.nextSeq,
                userId,
            };
            for (const copy of copies) {
                yield* tombstoneRow(filing, yield* rowOf(copy.localId));
                yield* (yield* DatabaseWriter).table(bankEntriesTable).delete(copy._id);
            }
            yield* finishFiling(filing, counter, new Set([id]));
        }
        return true;
    }, Effect.orDie)
);

// Charges the ended link left pending that the new one, with history back to `since`, does not report. The bank
// dropped them or posted them for another amount, already filed on its own, so they are voided like any dropped one.
const droppedCharges = FunctionImpl.make(
    spec,
    "droppedCharges",
    Effect.fn("Banking.droppedCharges")(function* droppedCharges({ id, since }) {
        const reader = yield* DatabaseReader;
        const bank = yield* getById(reader.table(bankAccountsTable).get(id));
        if (bank === null || bank.relinkedAt === undefined) {
            return [];
        }
        const pending = yield* reader
            .table(bankEntriesTable)
            .index("by_bankAccountId_and_status", (q) => q.eq("bankAccountId", id).eq("status", "pending"))
            .collect();
        return pending
            .filter((record) => record.relinkedAt !== bank.relinkedAt && record.date >= since)
            .map((record) => ({
                accountId: bank.accountId,
                amountMinor: 0,
                currency: "USD",
                description: "",
                id: record.key.slice(bankEntryKey(bank.provider, "").length),
                status: "void" as const,
                transactedAt: record.date,
            }));
    }, Effect.orDie)
);

// An unlink deletes every bank record and leaves the entries, so the first history of a link made after it matches the
// entries themselves. Only one with no record, in the ledger account this link files into, can stand for a charge, and
// each stands for one. Anything less sure is filed: an extra entry can be seen, a missing one cannot.
const claimRows = FunctionImpl.make(
    spec,
    "claimRows",
    Effect.fn("Banking.claimRows")(function* claimRows({ id, lease, pass, txs }) {
        const reader = yield* DatabaseReader;
        const bank = yield* getById(reader.table(bankAccountsTable).get(id));
        if (
            bank === null ||
            bank.pullLease?.token !== lease ||
            bank.firstHistoryAt === undefined ||
            (yield* deletingAccount(bank.userId))
        ) {
            return null;
        }
        const { userId } = bank;
        const filesInto = bank.filesInto ?? null;
        const account =
            filesInto === null
                ? null
                : yield* getByIndex(reader.table(accountsTable).get("by_user_and_localId", userId, filesInto));
        const offsetAt = yield* zoneOffset(userId, yield* Clock.currentTimeMillis);
        const hasRecord = new Map<string, boolean>();
        const isHeld = Effect.fn("Banking.isHeld")(function* isHeld(localId: string) {
            const known = hasRecord.get(localId);
            if (known !== undefined) {
                return known;
            }
            const holder = yield* getByIndex(
                reader.table(bankEntriesTable).get("by_userId_and_localId", userId, localId)
            );
            hasRecord.set(localId, holder !== null);
            return holder !== null;
        });
        const days = new Map<number, readonly TransactionsDoc[]>();
        let rowsLeft = LEFT_ROWS;
        // Equal charges share their days, so each is read once however many of them ask.
        const rowsOn = Effect.fn("Banking.rowsOn")(function* rowsOn(midnight: number) {
            const known = days.get(midnight);
            if (known !== undefined) {
                return known;
            }
            const start = dayStart(midnight, offsetAt);
            const end = dayStart(midnight + DAY_MS, offsetAt);
            const rows = yield* reader
                .table(transactionsTable)
                .index("by_user_and_accountId_and_deletedAt_and_date", (q) =>
                    q
                        .eq("userId", userId)
                        .eq("accountId", filesInto)
                        .eq("deletedAt", null)
                        .gte("date", start)
                        .lt("date", end)
                )
                .take(rowsLeft);
            rowsLeft -= rows.length;
            const loans =
                rows.length === 0
                    ? []
                    : yield* reader
                          .table(transfersTable)
                          .index("by_user_and_deletedAt_and_date", (q) =>
                              q.eq("userId", userId).eq("deletedAt", null).gte("date", start).lt("date", end)
                          )
                          .take(rowsLeft);
            rowsLeft -= loans.length;
            // A split row holds one person's share, so its amount is not what the bank charged. With the budget spent,
            // a split may have gone unread.
            const split = new Set(loans.map((loan) => loan.splitForId ?? null));
            const found =
                rowsLeft === 0 ? [] : rows.filter((row) => (row.feeForId ?? null) === null && !split.has(row.localId));
            days.set(midnight, found);
            return found;
        });
        const matched: string[] = [];
        for (const tx of txs) {
            const entry = toBankEntry(bank.provider, tx, offsetAt);
            if (
                entry === null ||
                (yield* getByIndex(reader.table(bankEntriesTable).get("by_userId", userId, entry.key))) !== null
            ) {
                continue;
            }
            if (pass === "own") {
                const localId = yield* keyedLocalId(userId, entry.key);
                const own = yield* getByIndex(
                    reader.table(transactionsTable).get("by_user_and_localId", userId, localId)
                );
                if (own !== null && !(yield* isHeld(localId))) {
                    matched.push(tx.id);
                }
                continue;
            }
            // Rows in a deleted ledger account are out of sight, and would take the charge with them.
            if (entry.status === "void" || account === null || account.deletedAt !== null) {
                continue;
            }
            const midnight = wallMidnight(isoDay(entry.date, offsetAt(entry.date)));
            const isSameDay = pass === "sameText" || pass === "sameDay";
            const near = isSameDay
                ? yield* rowsOn(midnight)
                : [...(yield* rowsOn(midnight - DAY_MS)), ...(yield* rowsOn(midnight + DAY_MS))];
            const candidates = near
                .filter(
                    (row) =>
                        row.income === entry.income &&
                        row.currency === entry.currency &&
                        Math.abs(row.amount - entry.amount) <= LINK_AMOUNT_EPSILON &&
                        // `linkTarget` already reaches further for a typed row, and for one edited on a phone.
                        (isSameDay || row.deviceId === BANK_DEVICE_ID) &&
                        (pass === "sameText" ? row.note === entry.note : sameMerchant(row.note, entry.note))
                )
                .sort(
                    (a, b) =>
                        // A typed row can still be linked once the first history is over, and this one cannot.
                        Number(b.deviceId === BANK_DEVICE_ID) - Number(a.deviceId === BANK_DEVICE_ID) ||
                        Math.abs(a.date - entry.date) - Math.abs(b.date - entry.date)
                );
            for (const row of candidates) {
                if (yield* isHeld(row.localId)) {
                    continue;
                }
                matched.push(tx.id);
                hasRecord.set(row.localId, true);
                if (pass !== "unsure") {
                    const isFiled = row.deviceId === BANK_DEVICE_ID;
                    yield* writeBankRecord(
                        { bankAccountId: id, relinkedAt: undefined, userId },
                        entry,
                        row.localId,
                        null,
                        isFiled
                            ? reportBaseline(entry, row)
                            : { amount: entry.amount, date: entry.date, note: entry.note },
                        // Nothing says whether the row's own charge had posted, so a hold that drops must not take it.
                        isFiled && entry.status === "posted" ? "filed" : "linked"
                    );
                }
                break;
            }
        }
        return matched;
    }, Effect.orDie)
);

// The ledger row a charge without a record files into. A new link may have given the row under the charge's own id to
// another charge, and two charges in one row would hide a purchase.
const newLocalId = Effect.fn("Banking.newLocalId")(function* newLocalId(filing: Filing, key: string) {
    const reader = yield* DatabaseReader;
    let localId = yield* keyedLocalId(filing.userId, key);
    while (true) {
        const holder = yield* getByIndex(
            reader.table(bankEntriesTable).get("by_userId_and_localId", filing.userId, localId)
        );
        if (holder === null) {
            break;
        }
        localId = yield* keyedLocalId(filing.userId, `${key}:${holder._id}`);
    }
    return localId;
});

const fileTransactions = FunctionImpl.make(
    spec,
    "fileTransactions",
    Effect.fn("Banking.fileTransactions")(function* fileTransactions({ id, lease, txs }) {
        const ctx = yield* MutationCtx;
        const reader = yield* DatabaseReader;
        const row = yield* getById(reader.table(bankAccountsTable).get(id));
        if (row === null || row.pullLease?.token !== lease || (yield* deletingAccount(row.userId))) {
            return false;
        }
        // No synced ledger means no categories or accounts to file into; the cursor stays so a link finishes later.
        const state = yield* getByIndex(reader.table(syncStateTable).get("by_user", row.userId));
        if (state === null) {
            return false;
        }
        const [categoryRows, accountRows] = yield* Effect.all(
            [
                reader
                    .table(categoriesTable)
                    .index("by_user_and_seq", (q) => q.eq("userId", row.userId))
                    .collect(),
                reader
                    .table(accountsTable)
                    .index("by_user_and_seq", (q) => q.eq("userId", row.userId))
                    .collect(),
            ],
            { concurrency: "unbounded" }
        );
        const categories = categoryRows.filter((category) => category.deletedAt === null);
        // Filing now would drop every entry and the cursor would move past them for good.
        if (categories.length === 0) {
            return false;
        }
        const remembered = categoryMemory(
            (yield* reader
                .table(transactionsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", row.userId), "desc")
                .take(MEMORY_WINDOW)).filter(
                (entry) =>
                    entry.categoryId !== null && categories.some((category) => category.localId === entry.categoryId)
            )
        );
        const filesInto = row.filesInto ?? null;
        const into =
            filesInto === null
                ? null
                : (accountRows.find((account) => account.localId === filesInto && account.deletedAt === null) ?? null);
        const counter = yield* seqCounter(row.userId);
        const now = yield* Clock.currentTimeMillis;
        const filing: Filing = {
            bankAccountId: id,
            categories,
            filed: { entries: [], flagged: 0, instants: [], written: 0 },
            filesInto: into?.localId ?? null,
            isWallet: !isBankRow(row),
            ledgerCurrency: (yield* setting(row.userId, "currency")) ?? "USD",
            linkedIds: new Map<string, boolean>(),
            lookup: (quote, rateType, day) =>
                Effect.promise(() =>
                    ctx.db
                        .query("exchangeRates")
                        .withIndex("by_quote_and_rateType_and_date", (q) =>
                            q.eq("quote", quote).eq("rateType", rateType).lte("date", day)
                        )
                        .order("desc")
                        .first()
                ),
            now,
            offsetAt: yield* zoneOffset(row.userId, now),
            relinkedAt: row.relinkedAt,
            remembered,
            seq: counter.nextSeq,
            userId: row.userId,
        };

        const affected = new Set<Id<"bankAccounts">>([id]);
        for (const tx of txs) {
            const entry = toBankEntry(row.provider, tx, filing.offsetAt);
            if (entry === null) {
                continue;
            }
            let record = yield* getByIndex(reader.table(bankEntriesTable).get("by_userId", row.userId, entry.key));
            if (record !== null && recordMatches(record, entry)) {
                continue;
            }
            // A linked record names the user's own row; only a row the server filed lives under the key's id.
            const localId = record === null ? yield* newLocalId(filing, entry.key) : record.localId;
            let existing = yield* getByIndex(
                reader.table(transactionsTable).get("by_user_and_localId", row.userId, localId)
            );
            const reopened = yield* reopenIfInvalidated(filing, record, entry, localId);
            if (reopened.kind === "kept") {
                yield* writeBankRecord(filing, entry, localId, record, reopened.written);
                continue;
            }
            if (reopened.kind === "reopened") {
                const { bankAccountIds, existing: restored, record: nextRecord } = reopened;
                record = nextRecord;
                existing = restored;
                for (const bankAccountId of bankAccountIds) {
                    affected.add(bankAccountId);
                }
            }
            if (entry.status === "void") {
                if (record === null || record.origin !== "linked") {
                    yield* tombstoneRow(filing, existing);
                }
                if (record !== null) {
                    yield* writeBankRecord(filing, entry, localId, record, record.written);
                } else if (existing !== null) {
                    yield* writeBankRecord(filing, entry, localId, record, reportBaseline(entry, existing));
                }
                continue;
            }
            // A row the user deleted stays deleted; only the record moves so a later bank edit is judged against it.
            if (existing !== null && existing.deletedAt !== null) {
                yield* writeBankRecord(
                    filing,
                    entry,
                    localId,
                    record,
                    record?.written ?? reportBaseline(entry, existing)
                );
                continue;
            }
            yield* existing === null
                ? fileNewEntry(filing, entry, localId, record)
                : rewriteEntry(filing, entry, existing, record);
        }

        yield* finishFiling(filing, counter, affected);
        return true;
    }, Effect.orDie)
);

const releasePull = FunctionImpl.make(
    spec,
    "releasePull",
    Effect.fn("Banking.releasePull")(function* releasePull({ id, lease }) {
        const reader = yield* DatabaseReader;
        const row = yield* getById(reader.table(bankAccountsTable).get(id));
        if (row === null || row.pullLease?.token !== lease) {
            return null;
        }
        const again = row.pullAgain === true;
        yield* (yield* DatabaseWriter).table(bankAccountsTable).patch(id, {
            pullAgain: undefined,
            pullLease: undefined,
        });
        if (again) {
            yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.banking.pull, { id });
        }
        return null;
    }, Effect.orDie)
);

const advanceCursor = FunctionImpl.make(
    spec,
    "advanceCursor",
    Effect.fn("Banking.advanceCursor")(function* advanceCursor({ from, historyComplete, id, lease, refreshedAt, to }) {
        const reader = yield* DatabaseReader;
        const row = yield* getById(reader.table(bankAccountsTable).get(id));
        if (row === null || row.pullLease?.token !== lease || (row.cursor ?? null) !== from) {
            return false;
        }
        const again = row.pullAgain === true;
        let patch: PatchValue<Document.Document<typeof databaseSchema, "bankAccounts">> = {
            cursor: to ?? undefined,
            historyComplete,
            pullAgain: undefined,
            pullLease: undefined,
            pulledAt: yield* Clock.currentTimeMillis,
        };
        if (refreshedAt !== null) {
            patch = { ...patch, transactionsAsOf: refreshedAt };
        }
        // Everything an earlier link filed has had its turn, so a later charge is new even if it looks like an old one.
        if (historyComplete && to !== null) {
            patch = { ...patch, firstHistoryAt: undefined, relinkedAt: undefined };
        }
        yield* (yield* DatabaseWriter).table(bankAccountsTable).patch(id, patch);
        yield* anchorOpening(id);
        if (again) {
            yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.banking.pull, { id });
        }
        return true;
    }, Effect.orDie)
);

// An answer about a link that a new one has since replaced says nothing about this row, and a late one must not revive
// an account the plan's end closed.
const isStaleAnswer = (row: BankAccountsDoc, asked: { accountId: string; linkSeq: number }) =>
    row.accountId !== asked.accountId || isLapsed(row) || (row.linkSeq ?? 0) !== asked.linkSeq;

const setStatus = FunctionImpl.make(
    spec,
    "setStatus",
    Effect.fn("Banking.setStatus")(function* setStatus({ id, status, ...asked }) {
        const row = yield* getById((yield* DatabaseReader).table(bankAccountsTable).get(id));
        if (row !== null && !isStaleAnswer(row, asked)) {
            yield* (yield* DatabaseWriter).table(bankAccountsTable).patch(id, { status });
        }
        return null;
    }, Effect.orDie)
);

const saveAccountState = FunctionImpl.make(
    spec,
    "saveAccountState",
    Effect.fn("Banking.saveAccountState")(function* saveAccountState({
        balance,
        balances,
        id,
        persistentId,
        status,
        ...asked
    }) {
        const row = yield* getById((yield* DatabaseReader).table(bankAccountsTable).get(id));
        if (row !== null && !isStaleAnswer(row, asked)) {
            yield* (yield* DatabaseWriter).table(bankAccountsTable).patch(id, {
                balance: nextBalance(row.balance ?? null, balance, { balances, status }),
                balances,
                persistentId: persistentId ?? row.persistentId,
                status,
            });
            yield* anchorOpening(id);
        }
        return null;
    }, Effect.orDie)
);

const dropBankEntriesBatch = Effect.fn("Banking.dropBankEntriesBatch")(function* dropBankEntriesBatch(
    bankAccountId: Id<"bankAccounts">
) {
    const reader = yield* DatabaseReader;
    const writer = yield* DatabaseWriter;
    const queued = yield* reader
        .table(bankEntriesTable)
        .index("by_bankAccountId", (q) => q.eq("bankAccountId", bankAccountId))
        .take(PURGE_BATCH);
    for (const entry of queued) {
        yield* writer.table(bankEntriesTable).delete(entry._id);
    }
    if (queued.length >= PURGE_BATCH) {
        yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.banking.dropBankEntries, {
            bankAccountId,
        });
    }
});

const dropBankEntries = FunctionImpl.make(
    spec,
    "dropBankEntries",
    Effect.fn("Banking.dropBankEntries")(function* dropBankEntries({ bankAccountId }) {
        yield* dropBankEntriesBatch(bankAccountId);
        return null;
    }, Effect.orDie)
);

const isRelinkedSince = (row: BankAccountsDoc, asked: { accountId?: string; linkSeq?: number }) =>
    (asked.accountId !== undefined && row.accountId !== asked.accountId) ||
    (asked.linkSeq !== undefined && (row.linkSeq ?? 0) !== asked.linkSeq);

const removeAccount = FunctionImpl.make(
    spec,
    "removeAccount",
    Effect.fn("Banking.removeAccount")(function* removeAccount({ id, ...asked }) {
        const row = yield* getById((yield* DatabaseReader).table(bankAccountsTable).get(id));
        if (row !== null) {
            // A new link took the row over while the old one was being ended at the provider.
            if (isRelinkedSince(row, asked)) {
                return false;
            }
            yield* (yield* DatabaseWriter).table(bankAccountsTable).delete(id);
        }
        yield* dropBankEntriesBatch(id);
        return true;
    }, Effect.orDie)
);

// Whether ending this row's provider connection cuts off no other account. A disconnected sibling no longer uses it.
const holdsConnectionAlone = Effect.fn("Banking.holdsConnectionAlone")(function* holdsConnectionAlone(
    row: BankAccountsDoc
) {
    const { connection, provider } = row;
    if (connection === undefined) {
        return true;
    }
    const siblings = yield* (yield* DatabaseReader)
        .table(bankAccountsTable)
        .index("by_provider_and_connection", (q) => q.eq("provider", provider).eq("connection", connection))
        .take(CONNECTION_ROWS);
    return !siblings.some((sibling) => sibling._id !== row._id && sibling.status !== "disconnected");
});

// Check and removal commit together: a racing unlink of the last sibling sees this row gone and calls the provider.
// Worst case is an extra call if a link lands between check and call, never a missed one.
const detachAccount = FunctionImpl.make(
    spec,
    "detachAccount",
    Effect.fn("Banking.detachAccount")(function* detachAccount({ id, onlyIfLapsed, ...asked }) {
        const reader = yield* DatabaseReader;
        const row = yield* getById(reader.table(bankAccountsTable).get(id));
        // Whoever removed the row saw to its connection, which another account may still be using.
        if (row === null) {
            return false;
        }
        // A new link took the row over and sees to the old connection, for the same reason.
        if (isRelinkedSince(row, asked)) {
            return null;
        }
        // The person meant to delete the records of an ended link, not the one they made since.
        if (onlyIfLapsed === true && !isLapsed(row)) {
            return null;
        }
        if (!isLapsed(row) && (yield* holdsConnectionAlone(row))) {
            return true;
        }
        // The plan's end closed this one already, so a provider that fails must not keep its records here.
        if (row.releasing === true && isBankRow(row)) {
            yield* releaseLater(row);
        }
        yield* (yield* DatabaseWriter).table(bankAccountsTable).delete(id);
        yield* dropBankEntriesBatch(id);
        return false;
    }, Effect.orDie)
);

// Ends the links of a person whose plan ended and moves the clock of those already ended, all at once: every account of
// a sign-in closes before the provider is asked, so no repair or new link can land on one that is about to go. Gives
// back the connections the provider still has to end.
const settlePlan = FunctionImpl.make(
    spec,
    "settlePlan",
    Effect.fn("Banking.settlePlan")(function* settlePlan({ latest, userId }) {
        const ctx = yield* MutationCtx;
        const table = (yield* DatabaseWriter).table(bankAccountsTable);
        const bankRows = Effect.gen(function* readBankRows() {
            const rows = yield* (yield* DatabaseReader)
                .table(bankAccountsTable)
                .index("by_userId", (q) => q.eq("userId", userId))
                .collect();
            return rows.filter(isBankRow);
        });
        // The plan changed while RevenueCat was answering, and that answer may predate the change: tomorrow's decides.
        if (latest !== null && latest.seen === (yield* planMark(ctx, userId))) {
            const readAccess = accessForUser(ctx, userId, yield* configuredClients());
            const now = yield* Clock.currentTimeMillis;
            const accessBefore = yield* readAccess;
            let endedAt = accessBefore === "plan" ? yield* bankingEndedAt(ctx, userId) : null;
            if (latest.subscriber !== null) {
                const { runMutation } = yield* MutationRunner;
                yield* runMutation(refs.internal.revenuecat.mirrorSubscriber, {
                    appUserId: userId,
                    subscriber: latest.subscriber,
                });
            }
            const access = yield* readAccess;
            if (access === "plan") {
                // A revoked plan leaves no date, but it was still there until this answer.
                endedAt =
                    accessBefore === "allowed"
                        ? now
                        : Math.max(endedAt ?? 0, (yield* bankingEndedAt(ctx, userId)) ?? 0);
            }
            for (const row of yield* bankRows) {
                if (isLapsed(row)) {
                    const step = lapsedStep(row, access, endedAt, now);
                    if (step === "delete") {
                        if (row.releasing === true) {
                            yield* releaseLater(row);
                        }
                        yield* table.delete(row._id);
                        yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.banking.dropBankEntries, {
                            bankAccountId: row._id,
                        });
                    } else if (step !== null) {
                        yield* table.patch(row._id, step);
                    }
                } else if (access === "plan") {
                    // Plaid bills a sign-in until its key ends it, even when its accounts are gone.
                    const isHeld = row.status !== "disconnected" || row.grant !== undefined;
                    yield* table.patch(row._id, {
                        balance: undefined,
                        connection: isHeld ? row.connection : undefined,
                        cursor: undefined,
                        historyComplete: undefined,
                        lapsedAt: now,
                        pullAgain: undefined,
                        pullLease: undefined,
                        releasing: isHeld ? true : undefined,
                        status: "disconnected",
                        transactionsAsOf: undefined,
                    });
                }
            }
        }
        const held = (yield* bankRows).filter((row) => row.releasing === true);
        return held.map((row) => ({
            accountId: row.accountId,
            connection: row.connection ?? null,
            grant: row.grant ?? null,
            id: row._id,
            provider: row.provider,
        }));
    }, Effect.orDie)
);

// The provider ended the connection, so every account that waited on it gives the key up.
const confirmReleased = FunctionImpl.make(
    spec,
    "confirmReleased",
    Effect.fn("Banking.confirmReleased")(function* confirmReleased({ accountId, connection, id, provider }) {
        const reader = (yield* DatabaseReader).table(bankAccountsTable);
        const rows =
            connection === null
                ? [yield* getById(reader.get(id))]
                : yield* reader
                      .index("by_provider_and_connection", (q) =>
                          q.eq("provider", provider).eq("connection", connection)
                      )
                      .take(CONNECTION_ROWS);
        for (const row of rows) {
            if (row === null || (connection === null && row.accountId !== accountId)) {
                continue;
            }
            if (row.releasing === true) {
                yield* (yield* DatabaseWriter).table(bankAccountsTable).patch(row._id, ENDED_CONNECTION);
            } else if (!isLapsed(row)) {
                // Stripe names a connection by its account, so a new link to the same one may have been ended with it.
                yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.banking.refreshAccount, {
                    id: row._id,
                });
            }
        }
        return null;
    }, Effect.orDie)
);

const onEvent = FunctionImpl.make(
    spec,
    "onEvent",
    Effect.fn("Banking.onEvent")(function* onEvent({ accountId, connection, kind, provider }) {
        const reader = yield* DatabaseReader;
        let rows: readonly (BankAccountsDoc | null)[] = [];
        if (accountId !== undefined) {
            rows = [
                yield* getByIndex(
                    reader.table(bankAccountsTable).get("by_provider_and_accountId", provider, accountId)
                ),
            ];
        } else if (connection !== undefined) {
            rows = yield* reader
                .table(bankAccountsTable)
                .index("by_provider_and_connection", (q) => q.eq("provider", provider).eq("connection", connection))
                .take(CONNECTION_ROWS);
        }
        const scheduler = yield* Scheduler;
        for (const row of rows) {
            if (row === null || (yield* deletingAccount(row.userId))) {
                continue;
            }
            yield* kind === "transactions"
                ? scheduler.runAfter(Duration.zero, refs.internal.banking.pull, { id: row._id })
                : scheduler.runAfter(Duration.zero, refs.internal.banking.refreshAccount, { id: row._id });
        }
        return null;
    }, Effect.orDie)
);

const chunksOf = (txs: readonly BankTransaction[]) =>
    Array.from({ length: Math.ceil(txs.length / WRITE_CHUNK) }, (_, index) =>
        txs.slice(index * WRITE_CHUNK, (index + 1) * WRITE_CHUNK)
    );

// Charges with no equal amount the other way, or in another currency, near enough that one old record could match
// both: it cannot say its own direction, so it could stand for either of the two, whatever their texts say now.
const withoutOpposites = (txs: readonly BankTransaction[]) => {
    const alike = new Map<number, BankTransaction[]>();
    for (const tx of txs) {
        const amount = Math.abs(tx.amountMinor);
        const group = alike.get(amount);
        if (group === undefined) {
            alike.set(amount, [tx]);
        } else {
            group.push(tx);
        }
    }
    return txs.filter((tx) =>
        (alike.get(Math.abs(tx.amountMinor)) ?? []).every(
            (other) =>
                (other.amountMinor === tx.amountMinor && other.currency === tx.currency) ||
                Math.abs(other.transactedAt - tx.transactedAt) > SETTLE_SPAN_MS + 2 * DAY_MS
        )
    );
};

// Matches a first history to the entries an unlink left, and returns the charges to hold back for now; null once
// another pull or link took over.
const matchLeftRows = Effect.fn("Banking.matchLeftRows")(function* matchLeftRows({
    id,
    isWhole,
    lease,
    mayHold,
    transactions,
}: {
    id: Id<"bankAccounts">;
    isWhole: boolean;
    lease: string;
    mayHold: boolean;
    transactions: readonly BankTransaction[];
}) {
    const { runMutation } = yield* MutationRunner;
    const claim = Effect.fn("Banking.claimRowsIn")(function* claim(
        pass: typeof RowPass.Type,
        listed: readonly BankTransaction[]
    ) {
        const matched = new Set<string>();
        for (const txs of chunksOf(listed)) {
            const found = yield* runMutation(refs.internal.banking.claimRows, { id, lease, pass, txs });
            if (found === null) {
                return null;
            }
            for (const txId of found) {
                matched.add(txId);
            }
        }
        return matched;
    });
    // A charge whose id survived the unlink goes back to its own entry, edited or deleted, before a lookalike can
    // take it.
    const own = yield* claim("own", transactions);
    if (own === null) {
        return null;
    }
    for (const txs of chunksOf(transactions.filter((tx) => own.has(tx.id)))) {
        if (!(yield* runMutation(refs.internal.banking.fileTransactions, { id, lease, txs }))) {
            return null;
        }
    }
    // In date order, so a batch reads few days. A hold comes last: once it drops, a charge that posted would be left
    // with a second entry.
    const reported = transactions
        .filter((tx) => tx.status !== "void")
        .toSorted(
            (a, b) => Number(a.status === "pending") - Number(b.status === "pending") || a.transactedAt - b.transactedAt
        );
    // Exact text first, or another name of the same merchant could take an entry, and the edits on it.
    for (const pass of ["sameText", "sameDay"] as const) {
        if ((yield* claim(pass, reported)) === null) {
            return null;
        }
    }
    if (isWhole) {
        return (yield* claim("dayApart", reported)) === null ? null : new Set<string>();
    }
    // On half a history the entry a day apart may belong to a charge still on its way, so the one asking for it waits.
    return mayHold ? yield* claim("unsure", reported) : new Set<string>();
});

const pull = FunctionImpl.make(
    spec,
    "pull",
    Effect.fn("Banking.pull")(
        function* pull({ id, relinkedAt }) {
            const { runMutation } = yield* MutationRunner;
            const { runQuery } = yield* QueryRunner;
            const target = yield* runQuery(refs.internal.banking.pullTarget, { id });
            if (target === null || target.isLapsed) {
                return null;
            }
            if (relinkedAt !== undefined) {
                // The history came, or a newer link asks for its own.
                if ((target.relinkedAt ?? target.firstHistoryAt) !== relinkedAt) {
                    return null;
                }
                // Nothing else may ask again, so the next try is set before this one can fail. Only these pulls set
                // one, which keeps it to one at a time however many webhooks come.
                if ((yield* Clock.currentTimeMillis) - relinkedAt < RELINK_WAIT_MS + RELINK_RETRY_MS) {
                    yield* (yield* Scheduler).runAfter(Duration.hours(1), refs.internal.banking.pull, {
                        id,
                        relinkedAt,
                    });
                }
            }
            // Only now: a repair within the day brings back an account that waits for a new sign-in, and its retries.
            if (target.status !== "active") {
                return null;
            }
            const access = yield* runQuery(refs.internal.banking.accessFor, { userId: target.userId });
            if (access !== "allowed") {
                return null;
            }
            const configured = yield* configuredClients();
            const match = configured.find(({ name }) => name === target.provider);
            if (match === undefined) {
                return null;
            }
            const lease = yield* runMutation(refs.internal.banking.claimPull, { id });
            if (lease === null) {
                return null;
            }
            // Read again under the lease: another pull may have moved the cursor, or a new link replaced the account.
            const held = (yield* runQuery(refs.internal.banking.pullTarget, { id })) ?? target;
            const { cursor } = held;
            let advanced = false;
            return yield* Effect.gen(function* pullClaimed() {
                const outcome = yield* match.client
                    .transactions(yield* accountRef(held), Option.fromNullishOr(cursor))
                    .pipe(
                        Effect.map((page) => ({ kind: "page" as const, page })),
                        Effect.catchTags({
                            BankingError: (error) => {
                                if (error.reason === "relink" || error.reason === "disconnected") {
                                    return runMutation(refs.internal.banking.setStatus, {
                                        accountId: held.accountId,
                                        id,
                                        linkSeq: held.linkSeq,
                                        status: error.reason,
                                    }).pipe(Effect.as({ kind: "stopped" as const }));
                                }
                                return Console.warn("[banking] transaction pull failed", error).pipe(
                                    Effect.as({ kind: "stopped" as const })
                                );
                            },
                        })
                    );
                if (outcome.kind !== "page") {
                    return null;
                }
                const { historyComplete, transactions } = outcome.page;
                const now = yield* Clock.currentTimeMillis;
                const isWhole = historyComplete && Option.isSome(outcome.page.cursor);
                // Half a history would match an old charge to a lookalike whose own report is still on its way, so a
                // continued row waits, cursor and all, for the pull that brings all of it. A provider that never says
                // so cannot hold new charges back for good: after a day, only the sure matches are made.
                if (held.relinkedAt !== null && !isWhole && now - held.relinkedAt < RELINK_WAIT_MS) {
                    return null;
                }
                if (held.relinkedAt !== null) {
                    const reported = transactions.filter((tx) => tx.status !== "void");
                    const listFor: Partial<Record<typeof ClaimPass.Type, readonly BankTransaction[]>> = {
                        kept: transactions,
                        unproven: withoutOpposites(reported),
                    };
                    // Each pass covers the whole history before a looser one starts, so a charge finds its own
                    // record before a lookalike can take it.
                    for (const pass of isWhole ? ClaimPass.literals : SURE_PASSES) {
                        for (const txs of chunksOf(listFor[pass] ?? reported)) {
                            if (!(yield* runMutation(refs.internal.banking.claimRecords, { id, lease, pass, txs }))) {
                                return null;
                            }
                        }
                    }
                }
                const unsure =
                    held.firstHistoryAt === null
                        ? new Set<string>()
                        : yield* matchLeftRows({
                              id,
                              isWhole,
                              lease,
                              mayHold: now - held.firstHistoryAt < RELINK_WAIT_MS,
                              transactions,
                          });
                if (unsure === null) {
                    return null;
                }
                const reach = SHORTEST_HISTORY_MS[held.provider];
                const dropped =
                    held.relinkedAt !== null && isWhole
                        ? yield* runQuery(refs.internal.banking.droppedCharges, {
                              id,
                              since: transactions.reduce(
                                  (first, tx) => Math.min(first, tx.transactedAt),
                                  reach === undefined ? now : now - reach
                              ),
                          })
                        : [];
                // File before moving the cursor: a crash between the two replays the page instead of losing it.
                const ready = transactions.filter((tx) => !unsure.has(tx.id));
                for (const txs of chunksOf([...ready, ...dropped])) {
                    if (!(yield* runMutation(refs.internal.banking.fileTransactions, { id, lease, txs }))) {
                        return null;
                    }
                }
                advanced = yield* runMutation(refs.internal.banking.advanceCursor, {
                    from: cursor,
                    historyComplete,
                    id,
                    lease,
                    refreshedAt: Option.getOrNull(outcome.page.refreshedAt),
                    // The looser passes still need every charge, not only what changed since, so half a history
                    // leaves no cursor and the next pull lists it all again. So does a charge held back.
                    to:
                        (held.relinkedAt !== null && !isWhole) || unsure.size > 0
                            ? null
                            : Option.getOrNull(outcome.page.cursor),
                });
                return null;
            }).pipe(
                // A defect after the claim must not keep the account leased for ten minutes.
                Effect.ensuring(
                    Effect.suspend(() =>
                        advanced
                            ? Effect.void
                            : runMutation(refs.internal.banking.releasePull, { id, lease }).pipe(Effect.orDie)
                    )
                )
            );
        },
        Effect.provide(outboundHttp),
        Effect.orDie
    )
);

const refreshAccount = FunctionImpl.make(
    spec,
    "refreshAccount",
    Effect.fn("Banking.refreshAccount")(
        function* refreshAccount({ id }) {
            const { runMutation } = yield* MutationRunner;
            const { runQuery } = yield* QueryRunner;
            const target = yield* runQuery(refs.internal.banking.pullTarget, { id });
            if (
                target === null ||
                target.isLapsed ||
                (yield* runQuery(refs.internal.banking.deleting, { userId: target.userId }))
            ) {
                return null;
            }
            const configured = yield* configuredClients();
            const match = configured.find(({ name }) => name === target.provider);
            if (match === undefined) {
                return null;
            }
            const account = yield* match.client.account(yield* accountRef(target)).pipe(
                Effect.catchTags({
                    BankingError: (error) => {
                        if (error.reason === "relink" || error.reason === "disconnected") {
                            return runMutation(refs.internal.banking.setStatus, {
                                accountId: target.accountId,
                                id,
                                linkSeq: target.linkSeq,
                                status: error.reason,
                            }).pipe(Effect.as(null));
                        }
                        return Console.warn("[banking] account refresh failed", error).pipe(Effect.as(null));
                    },
                })
            );
            if (account === null) {
                return null;
            }
            yield* runMutation(refs.internal.banking.saveAccountState, {
                accountId: target.accountId,
                balance: account.balance,
                balances: account.balances,
                id,
                persistentId: account.persistentId,
                linkSeq: target.linkSeq,
                status: account.status,
            });
            if (target.status !== "active" && account.status === "active") {
                const scheduler = yield* Scheduler;
                yield* scheduler.runAfter(Duration.zero, refs.internal.banking.pull, { id });
            }
            return null;
        },
        Effect.provide(outboundHttp),
        Effect.orDie
    )
);

const requestBalance = FunctionImpl.make(
    spec,
    "requestBalance",
    Effect.fn("Banking.requestBalance")(
        function* requestBalance({ id }) {
            const { runMutation } = yield* MutationRunner;
            const { runQuery } = yield* QueryRunner;
            const target = yield* runQuery(refs.internal.banking.pullTarget, { id });
            if (
                target === null ||
                target.status !== "active" ||
                (yield* runQuery(refs.internal.banking.deleting, { userId: target.userId }))
            ) {
                return null;
            }
            const configured = yield* configuredClients();
            const match = configured.find(({ name }) => name === target.provider);
            if (match === undefined) {
                return null;
            }
            const refreshed = yield* match.client.refreshBalance(yield* accountRef(target)).pipe(
                Effect.catchTags({
                    BankingError: (error) => {
                        if (error.reason === "relink" || error.reason === "disconnected") {
                            return runMutation(refs.internal.banking.setStatus, {
                                accountId: target.accountId,
                                id,
                                linkSeq: target.linkSeq,
                                status: error.reason,
                            }).pipe(Effect.as(Option.none<BankAccount>()));
                        }
                        // `rejected` means the provider has no refresh to give yet, which is not a failure to report.
                        return error.reason === "rejected"
                            ? Effect.succeed(Option.none<BankAccount>())
                            : Console.warn("[banking] balance refresh failed", error).pipe(
                                  Effect.as(Option.none<BankAccount>())
                              );
                    },
                })
            );
            // A provider whose balance rides the account read returns the snapshot here, so it lands like an event.
            if (Option.isSome(refreshed)) {
                const account = refreshed.value;
                yield* runMutation(refs.internal.banking.saveAccountState, {
                    accountId: target.accountId,
                    balance: account.balance,
                    balances: account.balances,
                    id,
                    persistentId: account.persistentId,
                    linkSeq: target.linkSeq,
                    status: account.status,
                });
            }
            return null;
        },
        Effect.provide(outboundHttp),
        Effect.orDie
    )
);

// The people the sweep has work on: an account without a plan, a connection still to end, or a clock to move or to
// check. Each comes with the mark of the plan this was read from.
const lapsed = FunctionImpl.make(
    spec,
    "lapsed",
    Effect.fn("Banking.lapsed")(function* lapsed({ cursor }) {
        const ctx = yield* QueryCtx;
        const page = yield* (yield* DatabaseReader)
            .table(bankAccountsTable)
            .index("by_creation_time")
            .paginate({ cursor, numItems: LAPSED_SCAN });
        const configured = yield* configuredClients();
        const now = yield* Clock.currentTimeMillis;
        const bankRows = page.page.filter(isBankRow);
        const people = [];
        for (const userId of new Set(bankRows.map((row) => row.userId))) {
            const rows = bankRows.filter((row) => row.userId === userId);
            const access = yield* accessForUser(ctx, userId, configured);
            const endedAt = access === "plan" && rows.some(isLapsed) ? yield* bankingEndedAt(ctx, userId) : null;
            const hasWork = rows.some(
                (row) =>
                    row.releasing === true ||
                    // Nothing else notices a plan that was revoked without a word while its clock is stopped.
                    row.lapsedAt === null ||
                    (isLapsed(row) ? lapsedStep(row, access, endedAt, now) !== null : access === "plan")
            );
            if (hasWork) {
                people.push({ seen: yield* planMark(ctx, userId), userId });
            }
        }
        return { cursor: page.isDone ? null : page.continueCursor, people };
    }, Effect.orDie)
);

const sweep = FunctionImpl.make(
    spec,
    "sweep",
    Effect.fn("Banking.sweep")(
        function* sweep({ cursor }) {
            const { runMutation } = yield* MutationRunner;
            const { runQuery } = yield* QueryRunner;
            const { cursor: next, people } = yield* runQuery(refs.internal.banking.lapsed, { cursor });
            // Queue the next page before any disconnect: a page that fails halfway must not strand the rest.
            if (next !== null) {
                yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.banking.sweep, { cursor: next });
            }
            const configured = yield* configuredClients();
            for (const { seen, userId } of people) {
                // A renewal the mirror missed, or a mirror that predates `banking`, must not cost a link or a record.
                const answer = yield* latestSubscriber(userId);
                const latest = answer === null ? null : { ...answer, seen };
                for (const held of yield* runMutation(refs.internal.banking.settlePlan, { latest, userId })) {
                    const { grant: _, ...connection } = held;
                    const match = configured.find(({ name }) => name === held.provider);
                    if (match === undefined) {
                        yield* Console.warn(`[banking] cannot disconnect ${held.provider}: not configured`);
                        continue;
                    }
                    // Another account of this sign-in may have ended it, or a new link may have taken the account over.
                    if ((yield* runQuery(refs.internal.banking.pullTarget, { id: held.id }))?.isReleasing !== true) {
                        continue;
                    }
                    // A failure keeps the key for tomorrow's sweep. One that no longer opens must not stop the rest.
                    const isReleased = yield* accountRef(held).pipe(
                        Effect.flatMap((ref) => match.client.disconnect(ref)),
                        Effect.catchIf(
                            (error: BankingError) => isAlreadyDisconnected(error),
                            () => Effect.void
                        ),
                        Effect.as(true),
                        Effect.catchCause((cause) =>
                            Console.warn("[banking] disconnect failed", cause).pipe(Effect.as(false))
                        )
                    );
                    if (isReleased) {
                        yield* runMutation(refs.internal.banking.confirmReleased, connection);
                    }
                }
            }
            return null;
        },
        Effect.provide(outboundHttp),
        Effect.orDie
    )
);

const linkedUsers = FunctionImpl.make(
    spec,
    "linkedUsers",
    Effect.fn("Banking.linkedUsers")(function* linkedUsers({ cursor }) {
        const page = yield* (yield* DatabaseReader)
            .table(bankAccountsTable)
            .index("by_creation_time")
            .paginate({ cursor, numItems: LAPSED_SCAN });
        const linked = page.page
            .filter((row) => isBankRow(row) && row.status !== "disconnected")
            .map((row) => row.userId);
        return { cursor: page.isDone ? null : page.continueCursor, userIds: [...new Set(linked)] };
    }, Effect.orDie)
);

// Run once RevenueCat grants `banking`, before BANKING_ENTITLEMENT is set, so bank access is right in the app
// from the flip. The sweep reads RevenueCat again itself before it cuts any link.
const remirrorLinked = FunctionImpl.make(
    spec,
    "remirrorLinked",
    Effect.fn("Banking.remirrorLinked")(
        function* remirrorLinked({ cursor }) {
            const { runQuery } = yield* QueryRunner;
            const { cursor: next, userIds } = yield* runQuery(refs.internal.banking.linkedUsers, { cursor });
            if (next !== null) {
                yield* (yield* Scheduler).runAfter(Duration.zero, refs.internal.banking.remirrorLinked, {
                    cursor: next,
                });
            }
            for (const userId of userIds) {
                yield* refreshMirror(userId);
            }
            return null;
        },
        Effect.provide(outboundHttp),
        Effect.orDie
    )
);

const institutionFor = FunctionImpl.make(
    spec,
    "institutionFor",
    Effect.fn("Banking.institutionFor")(function* institutionFor({ id }) {
        const row = yield* getById((yield* DatabaseReader).table(bankInstitutionsTable).get(id));
        if (row === null) {
            return null;
        }
        return {
            institution: {
                catchAll: row.catchAll,
                country: row.country,
                id: row.externalId,
                logo: row.logo,
                name: row.name,
            },
            provider: row.provider,
            retired: row.retired,
        };
    }, Effect.orDie)
);

const countInstitutionUse = FunctionImpl.make(
    spec,
    "countInstitutionUse",
    Effect.fn("Banking.countInstitutionUse")(function* countInstitutionUse({ id }) {
        const row = yield* getById((yield* DatabaseReader).table(bankInstitutionsTable).get(id));
        if (row !== null) {
            yield* (yield* DatabaseWriter).table(bankInstitutionsTable).patch(id, { popularity: row.popularity + 1 });
        }
        return null;
    }, Effect.orDie)
);

const beginInstitutionSync = FunctionImpl.make(
    spec,
    "beginInstitutionSync",
    Effect.fn("Banking.beginInstitutionSync")(function* beginInstitutionSync({ provider, seenAt }) {
        const reader = yield* DatabaseReader;
        const existing = yield* getByIndex(reader.table(bankInstitutionSyncsTable).get("by_provider", provider));
        if (existing !== null && existing.seenAt >= seenAt) {
            return false;
        }
        const writer = yield* DatabaseWriter;
        yield* existing === null
            ? writer.table(bankInstitutionSyncsTable).insert({ provider, seenAt })
            : writer.table(bankInstitutionSyncsTable).patch(existing._id, { seenAt });
        return true;
    }, Effect.orDie)
);

const saveInstitutions = FunctionImpl.make(
    spec,
    "saveInstitutions",
    Effect.fn("Banking.saveInstitutions")(function* saveInstitutions({ institutions, provider, seenAt }) {
        const reader = yield* DatabaseReader;
        const generation = yield* getByIndex(reader.table(bankInstitutionSyncsTable).get("by_provider", provider));
        if (generation !== null && generation.seenAt > seenAt) {
            return false;
        }
        const writer = yield* DatabaseWriter;
        for (const institution of institutions) {
            const existing = yield* getByIndex(
                reader
                    .table(bankInstitutionsTable)
                    .get("by_provider_and_externalId_and_country", provider, institution.id, institution.country)
            );
            if (existing === null) {
                yield* writer.table(bankInstitutionsTable).insert({
                    catchAll: institution.catchAll,
                    country: institution.country,
                    externalId: institution.id,
                    logo: institution.logo,
                    name: institution.name,
                    popularity: 0,
                    provider,
                    retired: false,
                    seenAt,
                });
                continue;
            }
            // An older run must not overwrite or revive what a newer run already wrote.
            if (existing.seenAt > seenAt) {
                continue;
            }
            yield* writer.table(bankInstitutionsTable).patch(existing._id, {
                catchAll: institution.catchAll,
                country: institution.country,
                logo: institution.logo,
                name: institution.name,
                retired: false,
                seenAt,
            });
        }
        return true;
    }, Effect.orDie)
);

const retireInstitutions = FunctionImpl.make(
    spec,
    "retireInstitutions",
    Effect.fn("Banking.retireInstitutions")(function* retireInstitutions({ cursor, provider, seenAt }) {
        const reader = yield* DatabaseReader;
        const generation = yield* getByIndex(reader.table(bankInstitutionSyncsTable).get("by_provider", provider));
        if (generation !== null && generation.seenAt > seenAt) {
            return null;
        }
        const writer = yield* DatabaseWriter;
        const page = yield* reader
            .table(bankInstitutionsTable)
            .index("by_provider_and_retired_and_seenAt", (q) =>
                q.eq("provider", provider).eq("retired", false).lt("seenAt", seenAt)
            )
            .paginate({ cursor, numItems: INSTITUTION_PAGE });
        for (const row of page.page) {
            yield* writer.table(bankInstitutionsTable).patch(row._id, { retired: true });
        }
        return page.isDone ? null : page.continueCursor;
    }, Effect.orDie)
);

const institutionLogo = FunctionImpl.make(
    spec,
    "institutionLogo",
    Effect.fn("Banking.institutionLogo")(function* institutionLogo({ externalId, provider }) {
        const row = yield* getByIndex(
            (yield* DatabaseReader)
                .table(bankInstitutionLogosTable)
                .get("by_provider_and_externalId", provider, externalId)
        );
        return row === null ? null : { contentType: row.contentType, data: row.data };
    }, Effect.orDie)
);

const institutionLogoHashes = FunctionImpl.make(
    spec,
    "institutionLogoHashes",
    Effect.fn("Banking.institutionLogoHashes")(function* institutionLogoHashes({ externalIds, provider }) {
        const reader = yield* DatabaseReader;
        const stored: { externalId: string; hash: string }[] = [];
        for (const externalId of externalIds) {
            const row = yield* getByIndex(
                reader.table(bankInstitutionLogosTable).get("by_provider_and_externalId", provider, externalId)
            );
            if (row !== null) {
                stored.push({ externalId, hash: row.hash });
            }
        }
        return stored;
    }, Effect.orDie)
);

const saveInstitutionLogos = FunctionImpl.make(
    spec,
    "saveInstitutionLogos",
    Effect.fn("Banking.saveInstitutionLogos")(function* saveInstitutionLogos({ logos, provider, seenAt }) {
        const reader = yield* DatabaseReader;
        const generation = yield* getByIndex(reader.table(bankInstitutionSyncsTable).get("by_provider", provider));
        if (generation !== null && generation.seenAt > seenAt) {
            return false;
        }
        const writer = yield* DatabaseWriter;
        for (const logo of logos) {
            const existing = yield* getByIndex(
                reader.table(bankInstitutionLogosTable).get("by_provider_and_externalId", provider, logo.externalId)
            );
            if (existing === null) {
                yield* writer.table(bankInstitutionLogosTable).insert({ ...logo, provider });
                continue;
            }
            if (existing.hash === logo.hash) {
                continue;
            }
            yield* writer.table(bankInstitutionLogosTable).patch(existing._id, logo);
        }
        return true;
    }, Effect.orDie)
);

const syncInstitutions = FunctionImpl.make(
    spec,
    "syncInstitutions",
    Effect.fn("Banking.syncInstitutions")(
        function* syncInstitutions() {
            const { runMutation } = yield* MutationRunner;
            const { runQuery } = yield* QueryRunner;
            const configured = yield* configuredClients();
            const seenAt = yield* Clock.currentTimeMillis;
            const siteUrl = Option.match(yield* convexSiteUrl, {
                onNone: () => null,
                onSome: (url) => url.replace(/\/+$/, "") || null,
            });
            for (const { client, name } of configured) {
                const listed = yield* client.institutions().pipe(
                    Effect.map((rows) => Option.some(rows)),
                    Effect.catchTags({
                        BankingError: (error) =>
                            Console.warn(`[banking] could not list ${name} institutions`, error).pipe(
                                Effect.as(Option.none<readonly Institution[]>())
                            ),
                    })
                );
                // A provider outage must not retire its banks: only a successful list proves what is gone.
                if (Option.isNone(listed)) {
                    continue;
                }
                if (!(yield* runMutation(refs.internal.banking.beginInstitutionSync, { provider: name, seenAt }))) {
                    continue;
                }
                const byCountryAndId = new Map<string, Institution>();
                for (const institution of listed.value) {
                    byCountryAndId.set(`${institution.country}:${institution.id}`, institution);
                }
                const unique = [...byCountryAndId.values()];
                let saved = true;
                for (let start = 0; start < unique.length && saved; start += INSTITUTION_PAGE) {
                    const page = unique.slice(start, start + INSTITUTION_PAGE);
                    const planned = planLogos(page, name, siteUrl);
                    // Logo rows carry base64 images, so a page-sized read can pass the query time limit.
                    const stored: { externalId: string; hash: string }[] = [];
                    for (let logoStart = 0; logoStart < planned.logos.length; logoStart += LOGO_BATCH) {
                        stored.push(
                            ...(yield* runQuery(refs.internal.banking.institutionLogoHashes, {
                                externalIds: planned.logos
                                    .slice(logoStart, logoStart + LOGO_BATCH)
                                    .map((logo) => logo.externalId),
                                provider: name,
                            }))
                        );
                    }
                    const changed = changedLogos(planned.logos, stored);
                    for (let logoStart = 0; logoStart < changed.length && saved; logoStart += LOGO_BATCH) {
                        saved = yield* runMutation(refs.internal.banking.saveInstitutionLogos, {
                            logos: changed.slice(logoStart, logoStart + LOGO_BATCH),
                            provider: name,
                            seenAt,
                        });
                    }
                    if (saved) {
                        saved = yield* runMutation(refs.internal.banking.saveInstitutions, {
                            institutions: planned.institutions,
                            provider: name,
                            seenAt,
                        });
                    }
                }
                // A newer run took over mid-loop, so its own retire decides what is gone.
                if (!saved) {
                    continue;
                }
                let cursor: Cursor.Cursor | null = null;
                do {
                    cursor = yield* runMutation(refs.internal.banking.retireInstitutions, {
                        cursor,
                        provider: name,
                        seenAt,
                    });
                } while (cursor !== null);
            }
            return null;
        },
        Effect.provide(outboundHttp),
        Effect.orDie
    )
);

// Deploys queue the sync so the CLI does not hold a request open past the proxy's timeout.
const queueInstitutionSync = FunctionImpl.make(
    spec,
    "queueInstitutionSync",
    Effect.fn("Banking.queueInstitutionSync")(function* queueInstitutionSync({ onlyMissing }) {
        if (onlyMissing) {
            const reader = yield* DatabaseReader;
            let missing = false;
            // Fresh deployments need their bank list seeded; later deploys rely on the nightly sync.
            for (const { name } of yield* configuredClients()) {
                if ((yield* getByIndex(reader.table(bankInstitutionSyncsTable).get("by_provider", name))) === null) {
                    missing = true;
                    break;
                }
            }
            if (!missing) {
                return null;
            }
        }
        const ctx = yield* MutationCtx;
        yield* Effect.promise(() =>
            bankSyncPool.enqueueAction(ctx, Ref.getFunctionReference(refs.internal.banking.syncInstitutions), {})
        );
        return null;
    }, Effect.orDie)
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(
        Layer.mergeAll(overview, overviewV2, refreshBalances, cardPayments, confirmCardPayment, dismissCardPayment)
    ),
    Layer.provide(startLink),
    Layer.provide(finishLink),
    Layer.provide(unlink),
    Layer.provide(setFilesInto),
    Layer.provide(Layer.mergeAll(accessFor, deleting)),
    Layer.provide(holderFor),
    Layer.provide(Layer.mergeAll(saveHolder, saveLinkIntent, linkIntentFor)),
    Layer.provide(Layer.mergeAll(holdersOf, accountsOf, dropHolders, dropAccounts)),
    Layer.provide(Layer.mergeAll(saveAccounts, releaseLink)),
    Layer.provide(pullTarget),
    Layer.provide(Layer.mergeAll(claimPull, claimRecords, claimRows, droppedCharges, fileTransactions, releasePull)),
    Layer.provide(advanceCursor),
    Layer.provide(Layer.mergeAll(removeAccount, detachAccount, settlePlan, confirmReleased, dropBankEntries)),
    Layer.provide(Layer.mergeAll(setStatus, saveAccountState, onEvent)),
    Layer.provide(pull),
    Layer.provide(Layer.mergeAll(refreshAccount, requestBalance)),
    Layer.provide(lapsed),
    Layer.provide(
        Layer.mergeAll(
            sweep,
            linkedUsers,
            remirrorLinked,
            searchInstitutions,
            syncInstitutions,
            queueInstitutionSync,
            institutionFor,
            countInstitutionUse,
            beginInstitutionSync,
            saveInstitutions,
            retireInstitutions,
            institutionLogo,
            institutionLogoHashes,
            saveInstitutionLogos
        )
    ),
    GroupImpl.finalize
);
