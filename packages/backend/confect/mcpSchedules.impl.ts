import { canonicalUsd } from "@outlayr/money/canonical-usd";
import { merchantNote } from "@outlayr/money/entry-row";
import { ERASED_DATE, ERASED_TRANSACTION } from "@outlayr/money/erase";
import { DAY_MS, filedOn, isoDay, wallDay, wallMidnight, wallNoon } from "@outlayr/money/ledger-zone";
import { canonicalOccurrence, occurrenceId, readOccurrencePeriod, recurrenceRateType } from "@outlayr/money/occurrence";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import {
    chainOf,
    chargeAt,
    chargeRow,
    firstFrom,
    isCarrier,
    RETIRED,
    resumeCharge,
    resumedCharge,
    standingOf,
    walk,
} from "@outlayr/money/schedule";
import type { Chain, Charge, ChargeSource, ScheduleClock, Standing } from "@outlayr/money/schedule";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import type { TransactionsDoc } from "./_generated/docs";
import { FunctionImpl, GroupImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter } from "./_generated/services";
import accountsTable from "./_generated/tables/accounts";
import appMetaTable from "./_generated/tables/appMeta";
import categoriesTable from "./_generated/tables/categories";
import tagsTable from "./_generated/tables/tags";
import transactionsTable from "./_generated/tables/transactions";
import transactionSplitsTable from "./_generated/tables/transactionSplits";
import transfersTable from "./_generated/tables/transfers";
import { scheduleBudgetAlertCheck } from "./lib/budgetAlerts";
import { dieAsConvexError } from "./lib/convexError";
import { scheduleCellRefresh } from "./lib/ledgerCells";
import { entryAmount } from "./lib/mcpEntryWrite";
import { handleErrors, localDayInstant, managementError, requirePro, writeRates } from "./lib/mcpManagement";
import {
    activePauses,
    encodeRecurringBook,
    RECURRING_KEY,
    recurringBookOf,
    seedOf,
    stoppedPause,
    stoppedPauses,
    withPause,
} from "./lib/recurringBook";
import type { Pause, RecurringBook, Seed } from "./lib/recurringBook";
import { seqCounter } from "./lib/syncGuards";
import { era } from "./lib/syncOrder";
import { emitEntriesFiled } from "./lib/webhookEvents";
import { dayInstant, MCP_DEVICE_ID, REPEAT_TYPE, repeatEvery } from "./mcpEntries";
import {
    entryTagNames,
    entryView,
    linkedRowRefusal,
    ownedElsewhere,
    refrozen,
    resolveEntryEdit,
} from "./mcpEntries.impl";
import { setting, zoneOffset } from "./mcpLedger.impl";
import type { UpdateScheduleInput } from "./mcpSchedules";
import spec from "./mcpSchedules.spec";

type Patch = typeof UpdateScheduleInput.patch.Type;

interface Schedule {
    carrier: TransactionsDoc | null;
    id: string;
    pause: Pause | null;
    seed: Seed;
    standing: Standing;
    version: number;
}

/** What charges copy while a pause holds a chain, so a resumed one never takes an id the pause deleted. */
const pausedSeedId = (carrierId: string) => occurrenceId(carrierId, new Date(0));

/** A clock change can skip a charge's midnight, which would file it on the day before. */
function landing({ at, day }: Charge, { offsetAt }: Pick<ScheduleClock, "offsetAt">) {
    return isoDay(at, offsetAt(at)) === day ? at : (localDayInstant(day, offsetAt) ?? at);
}

const dayOf = (instant: number, { offsetAt }: ScheduleClock) => isoDay(instant, offsetAt(instant));

/** Where a paused chain picks back up. Null once its end comes before that charge. */
function resumption(clock: ScheduleClock, seed: Seed) {
    const charge = resumedCharge(clock, seed);
    const { endDay } = chainOf(seed, clock.offsetAt);
    return charge !== null && endDay !== null && charge.day > endDay ? null : charge;
}

const recurringMeta = Effect.fn("McpSchedules.recurringMeta")(function* recurringMeta(userId: string) {
    return yield* (yield* DatabaseReader)
        .table(appMetaTable)
        .get("by_user_and_key", userId, RECURRING_KEY)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
});

const loadSchedules = Effect.fn("McpSchedules.load")(function* loadSchedules(userId: string) {
    const reader = yield* DatabaseReader;
    const now = yield* Clock.currentTimeMillis;
    const offsetAt = yield* zoneOffset(userId, now);
    const clock: ScheduleClock = { now, offsetAt, today: isoDay(now, offsetAt(now)) };
    const [rows, meta, currency] = yield* Effect.all(
        [
            reader
                .table(transactionsTable)
                .index("by_user_and_deletedAt_and_recurringType", (q) =>
                    q.eq("userId", userId).eq("deletedAt", null).gt("recurringType", RECURRING_TYPE.none)
                )
                .collect(),
            recurringMeta(userId),
            setting(userId, "currency"),
        ],
        { concurrency: "unbounded" }
    );
    const book = recurringBookOf(meta?.value);
    const pauses = activePauses(book, clock.today);
    const carriers = new Map(rows.filter(isCarrier).map((row) => [row.localId, row]));
    const held = new Set(pauses.map((pause) => pause.toId));
    // Undoing a pause on another device can bring its row back.
    const stopped = stoppedPauses(book).filter((pause) => !carriers.has(pause.fromId));
    const scheduleOf = (carrier: TransactionsDoc | null, pause: Pause | null, seed: Seed): Schedule => {
        const standing = standingOf(clock, seed, pause && { carrier });
        const ended = pause !== null && carrier === null && resumption(clock, seed) === null;
        return {
            carrier,
            id: pause?.fromId ?? seed.localId,
            pause,
            seed,
            standing: ended ? { ...standing, state: "stopped" } : standing,
            version: Math.max(carrier?.seq ?? 0, pause ? (meta?.seq ?? 0) : 0),
        };
    };
    return {
        book,
        clock,
        currency: currency ?? "USD",
        meta,
        schedules: [
            ...[...carriers.values()]
                .filter((carrier) => !held.has(carrier.localId))
                .map((carrier) => scheduleOf(carrier, null, seedOf(carrier))),
            ...[...pauses, ...stopped].map((pause) => {
                const carrier = pause.toId === null ? null : (carriers.get(pause.toId) ?? null);
                return scheduleOf(carrier, pause, carrier ? seedOf(carrier) : pause.seed);
            }),
        ],
    };
});
type Loaded = Effect.Success<ReturnType<typeof loadSchedules>>;

/** A carrier hands its chain to a new row at every charge, under an id derived from its own. */
function descendsFrom(id: string, { carrier, pause }: Schedule) {
    if (pause) {
        return occurrenceId(id, new Date(pause.seed.date)) === pause.fromId;
    }
    return (
        carrier !== null &&
        ([id, pausedSeedId(id)].some((parent) => occurrenceId(parent, new Date(carrier.date)) === carrier.localId) ||
            readOccurrencePeriod(carrier.occurrencePeriod)?.root === id)
    );
}

function tracedSchedule({ schedules }: Loaded, id: string) {
    const named = schedules.find((schedule) => schedule.id === id || schedule.carrier?.localId === id);
    const heirs = named ? [named] : schedules.filter((schedule) => descendsFrom(id, schedule));
    const [found, rival] = heirs;
    return found && !rival ? found : null;
}

const findSchedule = Effect.fn("McpSchedules.find")(function* findSchedule(loaded: Loaded, id: string) {
    const found = tracedSchedule(loaded, id);
    if (!found) {
        return yield* managementError("Schedule not found. Read the current ones with list_schedules.");
    }
    return found;
});

const nameIn = (rows: readonly { deletedAt: number | null; localId: string; name: string | null }[]) => {
    const names = new Map(rows.filter((row) => row.deletedAt === null).map((row) => [row.localId, row.name]));
    return (id: string | null) => (id === null ? null : (names.get(id) ?? null));
};

const viewer = Effect.fn("McpSchedules.viewer")(function* viewer(userId: string) {
    const reader = yield* DatabaseReader;
    const [accounts, categories] = yield* Effect.all(
        [
            reader
                .table(accountsTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
            reader
                .table(categoriesTable)
                .index("by_user_and_seq", (q) => q.eq("userId", userId))
                .collect(),
        ],
        { concurrency: "unbounded" }
    );
    const accountName = nameIn(accounts);
    const categoryName = nameIn(categories);
    return ({ id, pause, seed, standing: { chain, due, next, state }, version }: Schedule, currency: string) => ({
        account: accountName(seed.accountId),
        accountId: seed.accountId,
        amount: seed.amount,
        category: categoryName(seed.categoryId),
        categoryId: seed.categoryId,
        currency: seed.currency ?? currency,
        dayOfMonth: hasMonthDay(chain.type) ? chain.anchor : null,
        due: due.map((charge) => charge.day),
        every: repeatEvery(chain.type) ?? ("month" as const),
        id,
        interval: chain.every,
        kind: seed.income ? ("income" as const) : ("expense" as const),
        nextCharge: next?.day ?? null,
        note: merchantNote(seed, categoryName(seed.categoryId)),
        pausedSince: state === "paused" ? (pause?.since ?? null) : null,
        state: state === "stopped" ? ("finished" as const) : state,
        until: chain.endDay,
        version,
    });
});

const hasMonthDay = (type: number) => type === RECURRING_TYPE.monthly || type === RECURRING_TYPE.yearly;

const readBack = Effect.fn("McpSchedules.readBack")(function* readBack(userId: string, id: string) {
    const loaded = yield* loadSchedules(userId);
    return (yield* viewer(userId))(yield* findSchedule(loaded, id), loaded.currency);
});

const LAST_DAY = "9999-12-31";

const listSchedules = FunctionImpl.make(spec, "listSchedules", ({ state, user: { userId } }) =>
    Effect.gen(function* run() {
        const { currency, schedules } = yield* loadSchedules(userId);
        const view = yield* viewer(userId);
        return {
            schedules: schedules
                .map((schedule) => view(schedule, currency))
                .filter((schedule) => state === undefined || schedule.state === state)
                .toSorted((a, b) => (a.nextCharge ?? LAST_DAY).localeCompare(b.nextCharge ?? LAST_DAY)),
        };
    }).pipe(Effect.orDie)
);

const rowById = Effect.fn("McpSchedules.rowById")(function* rowById(userId: string, localId: string) {
    return yield* (yield* DatabaseReader)
        .table(transactionsTable)
        .get("by_user_and_localId", userId, localId)
        .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
});

type RowChange = Partial<Omit<TransactionsDoc, "_creationTime" | "_id">>;

/** Everything one action writes, on consecutive sequence numbers. */
const ledgerWrites = Effect.fn("McpSchedules.ledgerWrites")(function* ledgerWrites(
    userId: string,
    { book, clock, currency, meta }: Loaded
) {
    const { now, offsetAt } = clock;
    const rows = (yield* DatabaseWriter).table(transactionsTable);
    const metaRows = (yield* DatabaseWriter).table(appMetaTable);
    const lookup = yield* writeRates();
    const counter = yield* seqCounter(userId);
    const touched: number[] = [];
    const filed: Parameters<typeof emitEntriesFiled>[1][number][] = [];
    let seq = counter.nextSeq;
    const stamp = (updatedAt = 0) => {
        const stamped = { deviceId: MCP_DEVICE_ID, seq, updatedAt: Math.max(now, updatedAt + 1) };
        seq += 1;
        return stamped;
    };

    const patchRow = Effect.fn("McpSchedules.patchRow")(function* patchRow(row: TransactionsDoc, change: RowChange) {
        touched.push(row.date, change.date ?? row.date);
        yield* rows.patch(row._id, { ...change, ...stamp(row.updatedAt) });
    });

    // A phone that syncs late can hold its own copy of this charge. The new era beats it whenever it arrives.
    const putCharge = Effect.fn("McpSchedules.putCharge")(function* putCharge(seed: ChargeSource, { at, day }: Charge) {
        const charge = { at: landing({ at, day }, clock), day };
        const {
            id: localId,
            imageUri: _file,
            reminderLeadDays: _lead,
            ...row
        } = yield* canonicalOccurrence(lookup, chargeRow(seed, charge, true, now, offsetAt), currency);
        const existing = yield* rowById(userId, localId);
        if (existing?.deletedAt === null) {
            return yield* managementError(`This schedule already has an entry on ${charge.day}.`);
        }
        const doc = {
            ...row,
            createdBy: userId,
            date: charge.at,
            day: row.day.getTime(),
            feeForId: null,
            feeRate: null,
            installmentId: null,
            localId,
            month: row.month.getTime(),
            paidVia: null,
            receipt: null,
            recurringEndDate: seed.recurringEndDate,
            restoredAt: existing ? Math.max(now, era(existing) + 1) : now,
            transferId: null,
            uncleared: false,
            unreviewed: false,
            userId,
            ...stamp(existing?.updatedAt),
        };
        yield* existing ? rows.patch(existing._id, doc) : rows.insert(doc);
        touched.push(charge.at);
        filed.push(doc);
        return localId;
    });

    /**
     * A charge already logged stays as the entry it is; a pending one goes. Phones post what is due before they
     * sync, so every charge a late one could still post from this row is deleted up front, except `keep`.
     */
    const withdraw = Effect.fn("McpSchedules.withdraw")(function* withdraw(
        carrier: TransactionsDoc,
        keep: string | null,
        correction: RowChange = {}
    ) {
        yield* patchRow(carrier, { ...RETIRED, ...(carrier.date > now && { deletedAt: now }), ...correction });
        const seed = seedOf(carrier);
        for (const charge of lateCharges(chainOf(seed, offsetAt), clock)) {
            const localId = occurrenceId(seed.localId, DateTime.toDate(DateTime.makeUnsafe(charge.at)));
            if (localId !== keep && (yield* rowById(userId, localId)) === null) {
                // Blank like an erased row, or Recently Deleted would offer back a charge that never happened.
                const { imageUri: _file, reminderLeadDays: _lead, ...blank } = ERASED_TRANSACTION;
                const erased = ERASED_DATE.getTime();
                yield* rows.insert({
                    ...blank,
                    date: erased,
                    day: erased,
                    deletedAt: now,
                    localId,
                    month: erased,
                    userId,
                    ...stamp(),
                });
            }
        }
    });

    const putBook = Effect.fn("McpSchedules.putBook")(function* putBook(next: RecurringBook) {
        const change = { value: encodeRecurringBook(next), ...stamp(meta?.updatedAt) };
        yield* meta ? metaRows.patch(meta._id, change) : metaRows.insert({ ...change, key: RECURRING_KEY, userId });
    });

    return {
        lookup,
        patchRow,
        putCharge,
        putPause: (fromId: string, pause: Pause | null) => putBook(withPause(book, fromId, pause)),
        withdraw,
        commit: Effect.fn("McpSchedules.commit")(function* commit() {
            yield* counter.advanceTo(seq);
            yield* scheduleCellRefresh(userId, counter.cells, touched);
            yield* emitEntriesFiled(userId, filed, now);
            yield* scheduleBudgetAlertCheck(userId);
        }),
    };
});

const LATE_SYNC_DAYS = 35;
/** A phone catching up posts every charge due from the old row at once, so a monthly one needs more than the next. */
const LATE_SYNC_CHARGES = 3;

/** The charges a phone that has not synced for a while could still post from the old chain. */
function lateCharges(chain: Chain, { offsetAt, today }: ScheduleClock) {
    const through = wallDay(new Date(wallNoon(today) + LATE_SYNC_DAYS * DAY_MS));
    const charges: Charge[] = [];
    for (const wallMs of walk(chain)) {
        const charge = chargeAt(wallMs, offsetAt);
        const reached = charges.at(-LATE_SYNC_CHARGES);
        if (charge.day > through && reached !== undefined && reached.day > today) {
            break;
        }
        charges.push(charge);
    }
    return charges;
}

const requireCurrent = ({ version }: Schedule, expectedVersion: number) =>
    version === expectedVersion
        ? Effect.void
        : managementError("Schedule changed. Read its current version with list_schedules and try again.");

const requireNoneDue = ({ standing: { due } }: Schedule, skipDue: boolean | undefined) =>
    due.length === 0 || skipDue === true
        ? Effect.void
        : managementError(
              `Not posted yet: ${due.map((charge) => charge.day).join(", ")}. Opening Outlayr on the phone posts them. To drop them instead, pass skipDue: true.`
          );

// The app also moves the fee, plan, split or loan behind a charge, which these tools can't follow.
const requireUnlinked = Effect.fn("McpSchedules.requireUnlinked")(function* requireUnlinked(
    userId: string,
    { carrier, pause }: Schedule,
    { now }: ScheduleClock
) {
    for (const localId of new Set([carrier?.localId, pause?.fromId])) {
        const refusal = localId === undefined ? null : yield* linkedRowRefusal(userId, { localId });
        if (refusal !== null) {
            return yield* managementError(refusal);
        }
    }
    if (carrier && carrier.date > now && (yield* isSplit(userId, carrier))) {
        return yield* managementError("The next charge is split. Change this schedule in the Outlayr app.");
    }
});

const isSplit = Effect.fn("McpSchedules.isSplit")(function* isSplit(
    userId: string,
    { localId }: Pick<TransactionsDoc, "localId">
) {
    const reader = yield* DatabaseReader;
    const [splits, transfers] = yield* Effect.all(
        [
            reader
                .table(transactionSplitsTable)
                .index("by_user_and_transactionId", (q) => q.eq("userId", userId).eq("transactionId", localId))
                .collect(),
            reader
                .table(transfersTable)
                .index("by_user_and_deletedAt_and_date", (q) => q.eq("userId", userId).eq("deletedAt", null))
                .collect(),
        ],
        { concurrency: "unbounded" }
    );
    return (
        splits.some((split) => split.deletedAt === null) ||
        transfers.some((transfer) => transfer.splitForId === localId)
    );
});

const monthDay = (day: string) => Number(day.slice(8));

function lastMonthDay(day: string) {
    const first = new Date(wallMidnight(`${day.slice(0, 7)}-01`));
    return new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
}

const editedCharge = Effect.fn("McpSchedules.editedCharge")(function* editedCharge(
    { standing: { chain, next } }: Schedule,
    nextDate: string | undefined,
    { offsetAt, today }: ScheduleClock
) {
    const day = nextDate?.trim();
    if (day === undefined || day === next?.day) {
        return next;
    }
    yield* dayInstant(day, offsetAt);
    if (day <= today) {
        return yield* managementError(
            "nextDate must be after today. Use log_entry for a charge that already happened."
        );
    }
    const timeOfDay = ((chain.start % DAY_MS) + DAY_MS) % DAY_MS;
    const charge = chargeAt(wallMidnight(day) + timeOfDay, offsetAt);
    return { ...charge, at: landing(charge, { offsetAt }) };
});

const editedEnd = Effect.fn("McpSchedules.editedEnd")(function* editedEnd(
    { seed, standing: { chain } }: Schedule,
    until: string | null | undefined,
    nextDay: string | null,
    { offsetAt }: ScheduleClock
) {
    const day = until === undefined ? chain.endDay : (until?.trim() ?? null);
    if (day === null) {
        return null;
    }
    const instant = yield* dayInstant(day, offsetAt);
    if (nextDay !== null && day < nextDay) {
        return yield* managementError(
            `The schedule would end on ${day}, before its next charge on ${nextDay}. Pass a later until, or null for no end.`
        );
    }
    return day === chain.endDay ? seed.recurringEndDate : instant;
});

const editedAnchor = Effect.fn("McpSchedules.editedAnchor")(function* editedAnchor(
    { standing }: Schedule,
    dayOfMonth: number | undefined,
    edit: { day: string; type: number }
) {
    if (dayOfMonth === undefined) {
        const { chain, next } = standing;
        // A next charge clamped to a short month still aims for its own day.
        const kept = edit.day === next?.day && hasMonthDay(edit.type) === hasMonthDay(chain.type);
        return kept ? chain.anchor : monthDay(edit.day);
    }
    if (!hasMonthDay(edit.type)) {
        return yield* managementError("dayOfMonth only applies to a schedule that repeats by month or year.");
    }
    if (monthDay(edit.day) !== Math.min(dayOfMonth, lastMonthDay(edit.day))) {
        return yield* managementError(
            `The next charge on ${edit.day} does not fall on day ${dayOfMonth}. Pass the matching nextDate too.`
        );
    }
    return dayOfMonth;
});

const editedTerms = Effect.fn("McpSchedules.editedTerms")(function* editedTerms(
    schedule: Schedule,
    patch: Patch,
    { clock, currency }: Loaded
) {
    const { seed, standing } = schedule;
    const { chain, next, state } = standing;
    const paused = state === "paused";
    const type = patch.every === undefined ? chain.type : REPEAT_TYPE[patch.every];
    const every = patch.interval ?? (type === chain.type ? chain.every : 1);
    const amount =
        patch.amount === undefined ? seed.amount : yield* entryAmount(patch.amount, seed.currency ?? currency);
    if (paused && (patch.nextDate !== undefined || patch.dayOfMonth !== undefined)) {
        return yield* managementError("This schedule is paused. Resume it before moving its next charge.");
    }
    const charge = paused ? next : yield* editedCharge(schedule, patch.nextDate, clock);
    const recurringEndDate = yield* editedEnd(schedule, patch.until, charge?.day ?? null, clock);
    const recurringAnchorDay =
        paused || !charge
            ? (patch.dayOfMonth ?? chain.anchor)
            : yield* editedAnchor(schedule, patch.dayOfMonth, { day: charge.day, type });
    const changed =
        amount !== seed.amount ||
        type !== chain.type ||
        every !== chain.every ||
        recurringEndDate !== seed.recurringEndDate ||
        recurringAnchorDay !== chain.anchor ||
        charge?.day !== next?.day;
    if (charge === null && !paused && (changed || standing.due.length > 0)) {
        return yield* managementError("This schedule is finished. Pass nextDate to start it again.");
    }
    return {
        changed,
        charge,
        terms: { amount, recurringAnchorDay, recurringCoefficient: every, recurringEndDate, recurringType: type },
    };
});

const updateSchedule = FunctionImpl.make(
    spec,
    "updateSchedule",
    Effect.fn("McpSchedules.updateSchedule")(
        function* updateSchedule({ expectedVersion, patch, scheduleId, skipDue, user: { userId } }) {
            yield* requirePro(userId);
            const loaded = yield* loadSchedules(userId);
            const { clock, currency } = loaded;
            const schedule = yield* findSchedule(loaded, scheduleId);
            const { carrier, pause, seed, standing } = schedule;
            const { changed, charge, terms } = yield* editedTerms(schedule, patch, loaded);
            // A retry asks for what the first call already wrote.
            if (!changed && (standing.due.length === 0 || skipDue !== true)) {
                return yield* readBack(userId, schedule.id);
            }
            yield* requireCurrent(schedule, expectedVersion);
            yield* requireNoneDue(schedule, skipDue);
            yield* requireUnlinked(userId, schedule, clock);

            const writes = yield* ledgerWrites(userId, loaded);
            let { id } = schedule;
            if (pause && standing.state === "stopped") {
                yield* writes.putPause(pause.fromId, null);
            } else if (pause) {
                const amountUsd = terms.amount === pause.seed.amount ? pause.seed.amountUsd : null;
                const edited = { ...pause, seed: { ...pause.seed, ...terms, amountUsd } };
                const over = carrier === null && resumption(clock, edited.seed) === null;
                yield* writes.putPause(pause.fromId, over ? stoppedPause(edited) : edited);
            }
            if (carrier && charge && carrier.date > clock.now) {
                const moved = charge.at !== carrier.date;
                const frozen =
                    moved || terms.amount !== carrier.amount
                        ? yield* canonicalUsd(writes.lookup, {
                              amount: terms.amount,
                              currency: carrier.currency,
                              date: DateTime.toDate(DateTime.makeUnsafe(charge.at)),
                              displayCurrency: currency,
                              exchangeRate: carrier.exchangeRateType === "custom" ? carrier.exchangeRate : null,
                              exchangeRateType: recurrenceRateType(carrier.exchangeRateType),
                          })
                        : {};
                yield* writes.patchRow(carrier, {
                    ...terms,
                    ...frozen,
                    ...(moved && { date: charge.at, ...filedOn(charge.at, clock.offsetAt) }),
                });
            } else if (charge) {
                id = yield* writes.putCharge({ ...seed, ...terms }, charge);
                if (carrier) {
                    yield* writes.withdraw(carrier, id);
                }
            }
            yield* writes.commit();
            return yield* readBack(userId, id);
        },
        handleErrors,
        Effect.catchTags({ InvalidAmount: dieAsConvexError }),
        Effect.orDie
    )
);

const chargeView = Effect.fn("McpSchedules.chargeView")(function* chargeView(
    userId: string,
    row: TransactionsDoc,
    edit: Effect.Success<ReturnType<typeof resolveEntryEdit>>
) {
    const loaded = yield* loadSchedules(userId);
    const tags = yield* (yield* DatabaseReader)
        .table(tagsTable)
        .index("by_user_and_seq", (q) => q.eq("userId", userId))
        .collect();
    const schedule = tracedSchedule(loaded, row.localId);
    return {
        entry: entryView(row, edit, loaded.clock.offsetAt, row.seq, yield* entryTagNames(userId, row.localId, tags)),
        schedule: schedule && (yield* viewer(userId))(schedule, loaded.currency),
    };
});

const correctPostedCharge = FunctionImpl.make(
    spec,
    "correctPostedCharge",
    Effect.fn("McpSchedules.correctPostedCharge")(
        function* correctPostedCharge({ amount, date, entryId, expectedVersion, timestamp, user }) {
            const { userId } = user;
            yield* requirePro(userId);
            const row = yield* rowById(userId, entryId);
            if (row === null) {
                return yield* managementError("Entry not found.");
            }
            const refusal = ownedElsewhere(row) ?? (yield* linkedRowRefusal(userId, row));
            if (refusal !== null) {
                return yield* managementError(refusal);
            }
            if (!row.onceRecurring && row.recurringType === RECURRING_TYPE.none) {
                return yield* managementError("This entry doesn't repeat. Use update_entry to change it.");
            }
            if (yield* isSplit(userId, row)) {
                return yield* managementError("This charge is split. Correct it in the Outlayr app.");
            }
            const loaded = yield* loadSchedules(userId);
            const { now, offsetAt, today } = loaded.clock;
            if (row.date > now) {
                return yield* managementError(
                    "This charge has not posted yet. Use update_schedule to change the charges to come."
                );
            }
            const edit = yield* resolveEntryEdit(row, { amount, date, timestamp }, user, now, offsetAt);
            // A retry asks for what the first call already wrote.
            if (edit.amount === row.amount && edit.date === row.date && !edit.dateChanged) {
                return yield* chargeView(userId, row, edit);
            }
            if (row.seq !== expectedVersion) {
                return yield* managementError("Entry changed. Read its current version and try again.");
            }
            if (edit.date > now) {
                return yield* managementError("A posted charge can't be dated in the future. Pass when it cleared.");
            }
            const held = loaded.schedules.find(({ carrier }) => carrier?.localId === entryId);
            if (held && held.standing.due.length > 0) {
                const days = held.standing.due.map((charge) => charge.day).join(", ");
                return yield* managementError(
                    `Not posted yet: ${days}. Opening Outlayr on the phone posts them. Then read this entry again and correct it.`
                );
            }

            const writes = yield* ledgerWrites(userId, loaded);
            const correction = {
                amount: edit.amount,
                onceRecurring: true,
                ...(edit.dateChanged && { date: edit.date, ...filedOn(edit.date, offsetAt) }),
                ...(yield* refrozen(row, edit, now, offsetAt)),
                // A late phone retires its old copy of this row with a later stamp. The new era still beats it.
                restoredAt: Math.max(now, era(row) + 1),
            };
            if (held) {
                const { seed, standing } = held;
                // The schedule repeats on its carrier's day and amount, so the next charge has to carry it from here.
                const heir = standing.next && (yield* writes.putCharge(seed, standing.next));
                if (heir === null) {
                    const ended = { ...seed, localId: pausedSeedId(entryId) };
                    yield* writes.putPause(
                        entryId,
                        stoppedPause({ fromId: entryId, resumes: null, seed: ended, since: today, toId: null })
                    );
                }
                yield* writes.withdraw(row, heir, correction);
            } else {
                yield* writes.patchRow(row, correction);
            }
            yield* writes.commit();
            return yield* chargeView(userId, (yield* rowById(userId, entryId)) ?? row, edit);
        },
        handleErrors,
        Effect.catchTags({
            InvalidAmount: dieAsConvexError,
            UnknownCurrency: dieAsConvexError,
            UnknownName: dieAsConvexError,
        }),
        Effect.orDie
    )
);

const pauseSchedule = FunctionImpl.make(
    spec,
    "pauseSchedule",
    Effect.fn("McpSchedules.pauseSchedule")(
        function* pauseSchedule({ expectedVersion, resumeOn, scheduleId, skipDue, user: { userId } }) {
            yield* requirePro(userId);
            const loaded = yield* loadSchedules(userId);
            const { clock } = loaded;
            const schedule = yield* findSchedule(loaded, scheduleId);
            const { carrier, id, pause, seed, standing } = schedule;
            if (standing.state === "stopped") {
                return yield* managementError("This schedule is finished, so there is nothing to pause.");
            }
            const until = resumeOn?.trim();
            if (until !== undefined) {
                yield* dayInstant(until, clock.offsetAt);
            }
            if (pause) {
                const resumes =
                    until === undefined
                        ? null
                        : (firstFrom(chainOf(pause.seed, clock.offsetAt), until, clock.offsetAt)?.day ?? null);
                if (pause.resumes === resumes) {
                    return yield* readBack(userId, id);
                }
                return yield* managementError("This schedule is already paused. Resume it before pausing it again.");
            }
            yield* requireCurrent(schedule, expectedVersion);
            if (until !== undefined && until <= clock.today) {
                return yield* managementError("resumeOn must be after today.");
            }
            yield* requireNoneDue(schedule, skipDue);
            yield* requireUnlinked(userId, schedule, clock);
            const resume = until === undefined ? null : resumeCharge(clock, standing, "until", until);
            if (until !== undefined && resume === null) {
                return yield* managementError("The schedule ends before that date. Use stop_schedule instead.");
            }
            if (resume !== null && resume.day === standing.next?.day) {
                return yield* managementError(`The next charge is on ${resume.day}, so that pause would skip nothing.`);
            }

            const writes = yield* ledgerWrites(userId, loaded);
            const toId = resume && (yield* writes.putCharge(seed, resume));
            if (carrier) {
                yield* writes.withdraw(carrier, toId);
            }
            yield* writes.putPause(id, {
                fromId: id,
                resumes: resume?.day ?? null,
                seed: { ...seed, localId: pausedSeedId(id) },
                since: clock.today,
                toId,
            });
            yield* writes.commit();
            return yield* readBack(userId, id);
        },
        handleErrors,
        Effect.orDie
    )
);

const resumeSchedule = FunctionImpl.make(
    spec,
    "resumeSchedule",
    Effect.fn("McpSchedules.resumeSchedule")(
        function* resumeSchedule({ expectedVersion, scheduleId, user: { userId } }) {
            yield* requirePro(userId);
            const loaded = yield* loadSchedules(userId);
            const { clock } = loaded;
            const schedule = yield* findSchedule(loaded, scheduleId);
            const { carrier, pause, seed, standing } = schedule;
            if (!pause && standing.state === "active") {
                return yield* readBack(userId, schedule.id);
            }
            const resume = pause && resumption(clock, pause.seed);
            if (!pause || !resume) {
                return yield* managementError(
                    "This schedule has no charge left to resume. Use update_schedule with a later until, or with nextDate if it is finished."
                );
            }
            yield* requireCurrent(schedule, expectedVersion);
            yield* requireUnlinked(userId, schedule, clock);

            const writes = yield* ledgerWrites(userId, loaded);
            let id = carrier?.localId;
            if (id === undefined || standing.next?.day !== resume.day) {
                // Under the paused seed's id rather than the carrier's, so a retry still finds it by the old one.
                const { date, localId } = pause.seed;
                id = yield* writes.putCharge({ ...seed, date, localId }, resume);
                if (carrier) {
                    yield* writes.withdraw(carrier, id);
                }
            }
            yield* writes.putPause(pause.fromId, null);
            yield* writes.commit();
            return yield* readBack(userId, id);
        },
        handleErrors,
        Effect.orDie
    )
);

const stopSchedule = FunctionImpl.make(
    spec,
    "stopSchedule",
    Effect.fn("McpSchedules.stopSchedule")(
        function* stopSchedule({ expectedVersion, scheduleId, skipDue, user: { userId } }) {
            yield* requirePro(userId);
            const loaded = yield* loadSchedules(userId);
            const { clock } = loaded;
            const schedule = yield* findSchedule(loaded, scheduleId);
            const { carrier, id, pause, seed, standing } = schedule;
            const ended = !pause && carrier !== null && standing.chain.endDay === dayOf(carrier.date, clock);
            if (standing.state === "stopped" || ended) {
                return yield* readBack(userId, id);
            }
            yield* requireCurrent(schedule, expectedVersion);
            yield* requireNoneDue(schedule, skipDue);
            const writes = yield* ledgerWrites(userId, loaded);
            if (pause) {
                // No row is left to hold the schedule, so the book keeps it on record.
                const recurringEndDate = Math.min(pause.seed.date, clock.now);
                yield* writes.putPause(id, stoppedPause({ ...pause, seed: { ...pause.seed, recurringEndDate } }));
                if (carrier) {
                    yield* requireUnlinked(userId, schedule, clock);
                    yield* writes.withdraw(carrier, null);
                }
            } else if (carrier) {
                yield* writes.patchRow(carrier, { recurringEndDate: seed.date });
            }
            yield* writes.commit();
            return yield* readBack(userId, id);
        },
        handleErrors,
        Effect.orDie
    )
);

export default GroupImpl.make(spec).pipe(
    Layer.provide(listSchedules),
    Layer.provide(updateSchedule),
    Layer.provide(correctPostedCharge),
    Layer.provide(pauseSchedule),
    Layer.provide(resumeSchedule),
    Layer.provide(stopSchedule),
    GroupImpl.finalize
);
