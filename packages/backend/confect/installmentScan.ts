import { generateObject } from "@outlayr/ai/generate";
import type { TextModel } from "@outlayr/ai/model";
import { imagePart } from "@outlayr/ai/parts";
import { decimalsFor } from "@outlayr/money/currency";
import { EVERY_OPTIONS, UPFRONT_SHARES } from "@outlayr/money/installment-draft";
import { splitTotal } from "@outlayr/money/installments";
import type { InstallmentInterval } from "@outlayr/money/installments";
import { DAY_MS, fixedOffset } from "@outlayr/money/ledger-zone";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { InstallmentPlanDraft, InstallmentScanResult } from "./installmentScan.spec";
import { encodePromptData, draftCurrency, pickKnown, trimTo } from "./lib/ledgerPrompt";
import type { LedgerContext } from "./lib/ledgerPrompt";
import { MAX_AMOUNT } from "./lib/sanitizeLimits";
import { REQUEST_TIMEOUT_MS } from "./receiptScan";
import type { ScanStatus } from "./receiptScan.spec";

export const MAX_INSTALLMENTS = 48;
const MAX_PROVIDER_LENGTH = 40;
const MAX_NAME_LENGTH = 80;
const MIN_CADENCE_DAYS = 7;
const MAX_CADENCE_DAYS = 31;
const MAX_YEARS_AWAY = 5;
const ANCHOR_AHEAD_DAYS = 45;
const MAX_PRINTED_EVERY = { days: 366, months: 12 };
const { addLocalMonths } = zonedCalendar({ offsetAt: fixedOffset(0), timeZone: "UTC" });

export type PlanContext = Omit<LedgerContext, "categoryTree">;

export function failure(status: Exclude<typeof ScanStatus.Type, "ok">): typeof InstallmentScanResult.Type {
    return { plan: null, plans: [], skipped: [], status };
}

export const ModelOrder = Schema.Struct({
    accountName: Schema.NullOr(Schema.String),
    cuotaAmount: Schema.NullOr(Schema.Finite),
    cuotaCount: Schema.NullOr(Schema.Finite),
    cuotasLeft: Schema.NullOr(Schema.Finite),
    currency: Schema.NullOr(Schema.String),
    feeDue: Schema.NullOr(Schema.Finite),
    interval: Schema.NullOr(Schema.Struct({ every: Schema.Finite, kind: Schema.Literals(["days", "months"]) })),
    name: Schema.NullOr(Schema.String),
    paidSoFar: Schema.NullOr(Schema.Finite),
    price: Schema.NullOr(Schema.Finite),
    provider: Schema.NullOr(Schema.String),
    purchaseDay: Schema.NullOr(Schema.Finite),
    purchaseMonth: Schema.NullOr(Schema.Finite),
    purchaseYear: Schema.NullOr(Schema.Finite),
    rows: Schema.Array(
        Schema.Struct({
            amount: Schema.Finite,
            day: Schema.Finite,
            fee: Schema.Finite,
            month: Schema.Finite,
            paid: Schema.Boolean,
            sequence: Schema.Finite,
            year: Schema.NullOr(Schema.Finite),
        })
    ),
});

export const ModelOutput = Schema.Struct({ found: Schema.Boolean, orders: Schema.Array(ModelOrder) });

export type ModelOrder = typeof ModelOrder.Type;
export type ModelOutput = typeof ModelOutput.Type;
type ModelRow = ModelOrder["rows"][number];
type PrintedInterval = Extract<InstallmentInterval, { every: number }>;
type PlannedRow = (typeof InstallmentPlanDraft.Type)["rows"][number];

const INSTALLMENT_INSTRUCTIONS = [
    "You read screenshots of orders paid in installments (a buy now, pay later app such as Cashea, Krece, Afterpay or Klarna, or a store's credit plan) for a person's expense tracker and answer one JSON object listing every order shown.",
    "The accompanying JSON describes the ledger. If no installment order has readable payments or totals, return found false and orders []. Otherwise return found true.",
    'Use one entry per purchase. Reconcile overlapping screenshots and lists ("Tus pagos", "Próximos pagos") with the detail view by order number, purchase date, price and payment dates. Keep distinct orders at the same store separate. Include each payment once, carrying forward its printed year, paid mark and fee. Never invent missing rows.',
    'name is the order\'s purchase as printed: the store, product or order title ("Crocs", "Movilmar"), or null when none is shown. provider is the app or lender running the plan, written the way it brands itself ("Cashea"), or null when it is not shown; on a list from one app, every order has that app as provider.',
    'rows are the payments of the order printed with a due date, the down payment included, in the order shown. sequence is 0 for the down payment made at purchase ("Inicial", "Pago inicial", "Down payment") and 1, 2, 3 and so on for the installments ("Cuota 1"), by their printed number ("Cuota 2 de 6" is 2) or else their position across the whole order. A lone next payment follows the paid ones ("Paid 1 of 4", "Next payment" is 2). Never restart numbering at a screenshot boundary. An order without a down payment has no row 0.',
    'cuotaCount is the total number of installments the order has when printed ("Cuota 2 de 6" is 6), else null.',
    'interval is how often the installments fall, only when the screen says it in words: "every 30 days" or "cada 30 días" is every 30, kind days; "monthly", "mensual" or "cada mes" is every 1, kind months; "weekly" or "semanal" is 7 days, "every two weeks" is 14 days, "quincenal" or "twice a month" is 15 days. Otherwise null. Never work it out from the dates.',
    'month and day are the row\'s due date as printed ("8 de Jun" is month 6, day 8; a list grouped under "15 de noviembre" dates its rows November 15). year is the printed year, or null when the date prints none; never guess a year.',
    'amount is the positive principal of that payment in major units. fee is its explicit late fee or surcharge ("$25.00" over "$21.00 + $4.00" means amount 21, fee 4), otherwise 0. Never infer a fee from unequal payments or rounding. Exclude balances, totals, rewards ("Sumas 23") and banners.',
    'paid is true only for a payment marked as done ("Aprobado", "Pagado", "Paid", a check mark); an upcoming, pending, due today or overdue one (often red) is false.',
    'Some screens show an order\'s totals instead of its payments. That is still an order: rows holds only the payments printed with a due date, often none. Then price is the order\'s full price and paidSoFar what has been paid ("$253.58 de $316.99" is paidSoFar 253.58, price 316.99); cuotasLeft is the number of installments still to pay ("1 cuota", "Última cuota" is 1) and cuotaAmount the amount of one of them without late fees; feeDue is the explicit late fees or surcharges owed on top of those installments; purchaseMonth, purchaseDay and purchaseYear are the purchase date ("Fecha de compra"), purchaseYear null when no year is printed. Each is null when the screen shows no such figure.',
    'Use one currency per order. Prefer the code printed with the payments over conversion examples or the ledger currency. Return an ISO 4217 code, USDT or USDC. For symbols use the provider and country first ("$" on a Venezuelan Cashea plan means USD), regionCode only to break a tie. Use null if unknown. Never convert.',
    "Set accountName verbatim from accounts only if the provider clearly identifies a single debt account. For ambiguous or absent matches use null.",
].join("\n");

function calendarDay(year: number, month: number, day: number): number | null {
    if (![year, month, day].every(Number.isInteger)) {
        return null;
    }
    const ms = Date.UTC(year, month - 1, day);
    const date = new Date(ms);
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? ms : null;
}

function resolveDay(
    row: Pick<ModelRow, "day" | "month" | "year">,
    previousMs: number | null,
    todayMs: number
): number | null {
    const todayYear = new Date(todayMs).getUTCFullYear();
    if (row.year !== null) {
        return Math.abs(row.year - todayYear) <= MAX_YEARS_AWAY ? calendarDay(row.year, row.month, row.day) : null;
    }
    if (previousMs === null) {
        for (let year = todayYear + 1; year >= todayYear - MAX_YEARS_AWAY; year -= 1) {
            const ms = calendarDay(year, row.month, row.day);
            if (ms !== null && ms <= todayMs + ANCHOR_AHEAD_DAYS * DAY_MS) {
                return ms;
            }
        }
        return null;
    }
    const previousYear = new Date(previousMs).getUTCFullYear();
    for (const year of [previousYear, previousYear + 1]) {
        const ms = calendarDay(year, row.month, row.day);
        if (ms !== null && ms >= previousMs) {
            return ms;
        }
    }
    return null;
}

function isoDay(ms: number): string {
    return new Date(ms).toISOString().slice(0, 10);
}

function validAmount(amount: number): boolean {
    return Number.isFinite(amount) && amount > 0 && amount <= MAX_AMOUNT;
}

function validFee(fee: number): number {
    return Number.isFinite(fee) && fee > 0 && fee <= MAX_AMOUNT ? fee : 0;
}

function printedInterval({ interval }: ModelOrder): PrintedInterval | null {
    return interval !== null &&
        Number.isInteger(interval.every) &&
        interval.every >= 1 &&
        interval.every <= MAX_PRINTED_EVERY[interval.kind]
        ? interval
        : null;
}

function stepDay(ms: number, { every, kind }: PrintedInterval, steps: number): number {
    return kind === "days" ? ms + steps * every * DAY_MS : addLocalMonths(ms, steps * every).getTime();
}

function printedPurchase(order: ModelOrder, todayMs: number): number | null {
    const { purchaseDay: day, purchaseMonth: month, purchaseYear: year } = order;
    return day !== null && month !== null ? resolveDay({ day, month, year }, null, todayMs) : null;
}

function scheduleRows(order: ModelOrder, todayMs: number): PlannedRow[] | null {
    const rows = reconcileRows(order.rows);
    if (rows === null) {
        return null;
    }
    const count = order.cuotaCount ?? rows.filter((row) => row.sequence > 0).length;
    if (
        count > MAX_INSTALLMENTS ||
        rows.some(
            (row) =>
                !Number.isInteger(row.sequence) || row.sequence < 0 || row.sequence > count || !validAmount(row.amount)
        )
    ) {
        return null;
    }
    rows.sort((a, b) => a.sequence - b.sequence);
    // A later screenshot may be the only one with a printed year.
    for (let index = rows.findIndex((row) => row.year !== null) - 1; index >= 0; index -= 1) {
        const row = rows[index];
        const next = rows[index + 1];
        if (row && next?.year != null) {
            const crossesYear = row.month > next.month || (row.month === next.month && row.day > next.day);
            rows[index] = { ...row, year: next.year - Number(crossesYear) };
        }
    }
    const dated: { ms: number; row: ModelRow }[] = [];
    let previousMs: number | null = null;
    for (const row of rows) {
        const ms = resolveDay(row, previousMs, todayMs);
        if (ms === null || (previousMs !== null && ms < previousMs)) {
            return null;
        }
        previousMs = ms;
        dated.push({ ms, row });
    }
    const cuotas = dated.filter(({ row }) => row.sequence > 0);
    const [first] = cuotas;
    const last = cuotas.at(-1);
    if (first === undefined || last === undefined) {
        return null;
    }
    const spanDays =
        last.row.sequence > first.row.sequence
            ? Math.round((last.ms - first.ms) / DAY_MS / (last.row.sequence - first.row.sequence))
            : EVERY_OPTIONS.days14.every;
    const spacing: PrintedInterval = {
        every: Math.min(MAX_CADENCE_DAYS, Math.max(MIN_CADENCE_DAYS, spanDays)),
        kind: "days",
    };
    const printed = printedInterval(order);
    // The printed dates win: an interval that misses one of them is not used.
    const interval =
        printed !== null &&
        cuotas.every(({ ms, row }) => stepDay(first.ms, printed, row.sequence - first.row.sequence) === ms)
            ? printed
            : null;
    const firstUnpaid = cuotas.find(({ row }) => !row.paid)?.row.sequence ?? last.row.sequence + 1;
    const planned = Array.from({ length: count }, (_, index): PlannedRow => {
        const sequence = index + 1;
        const exact = cuotas.find(({ row }) => row.sequence === sequence);
        if (exact !== undefined) {
            return {
                amount: exact.row.amount,
                dueDate: isoDay(exact.ms),
                fee: validFee(exact.row.fee),
                paid: exact.row.paid,
                sequence,
            };
        }
        const anchor = cuotas.findLast(({ row }) => row.sequence < sequence) ?? first;
        // Stepped from the first date, so a month that ends early does not shorten the ones after it.
        const from = interval === null ? anchor : first;
        return {
            amount: anchor.row.amount,
            dueDate: isoDay(stepDay(from.ms, interval ?? spacing, sequence - from.row.sequence)),
            fee: 0,
            paid: sequence < firstUnpaid,
            sequence,
        };
    });
    const upfrontRow = dated.find(({ row }) => row.sequence === 0);
    if (upfrontRow !== undefined) {
        return [
            {
                amount: upfrontRow.row.amount,
                dueDate: isoDay(upfrontRow.ms),
                fee: validFee(upfrontRow.row.fee),
                paid: upfrontRow.row.paid,
                sequence: 0,
            },
            ...planned,
        ];
    }
    const start = interval === null ? null : Math.min(todayMs, stepDay(first.ms, interval, -first.row.sequence));
    const bought = printedPurchase(order, todayMs);
    const purchaseMs =
        bought !== null && bought <= todayMs && isoDay(bought) <= (planned[0]?.dueDate ?? "") ? bought : start;
    return purchaseMs === null ? planned : [purchaseRow(purchaseMs), ...planned];
}

// The apps take the purchase date from row 0. Without one they guess it, from a list with no "every 30 days".
function purchaseRow(ms: number): PlannedRow {
    return { amount: 0, dueDate: isoDay(ms), fee: 0, paid: true, sequence: 0 };
}

const SUMMARY_SHARES = [...UPFRONT_SHARES, 0];

function positiveOrNull(amount: number | null): number | null {
    return amount !== null && validAmount(amount) ? amount : null;
}

function purchaseTime(order: ModelOrder, todayMs: number, upfront?: ModelRow) {
    if (upfront) {
        return resolveDay({ ...upfront, year: upfront.year ?? order.purchaseYear }, null, todayMs);
    }
    return printedPurchase(order, todayMs) ?? todayMs;
}

function summaryRows(output: ModelOrder, todayMs: number, currency: string, upfront?: ModelRow): PlannedRow[] | null {
    const price = positiveOrNull(output.price);
    if (price === null) {
        return null;
    }
    const scale = 10 ** decimalsFor(currency);
    const toMinor = (amount: number) => Math.round(amount * scale);
    const priceMinor = toMinor(price);
    const down = upfront ? toMinor(upfront.amount) : 0;
    if (upfront && (!validAmount(upfront.amount) || down <= 0 || down >= priceMinor)) {
        return null;
    }
    const each = positiveOrNull(output.cuotaAmount);
    const paid = output.paidSoFar === null ? null : toMinor(output.paidSoFar);
    const printedLeft = output.cuotasLeft ?? (paid === down ? output.cuotaCount : null);
    if (printedLeft !== null && (!Number.isInteger(printedLeft) || printedLeft < 1)) {
        return null;
    }
    let owedMinor: number | null = null;
    if (paid !== null) {
        owedMinor = priceMinor - paid;
    } else if (each !== null) {
        owedMinor = toMinor(each) * (printedLeft ?? 1);
    }
    if (owedMinor === null || owedMinor <= 0 || owedMinor > priceMinor - down) {
        return null;
    }
    const cuotasLeft = printedLeft ?? (each === null ? 1 : Math.max(1, Math.round(owedMinor / toMinor(each))));
    if (cuotasLeft > (output.cuotaCount ?? MAX_INSTALLMENTS)) {
        return null;
    }
    const purchaseMs = purchaseTime(output, todayMs, upfront);
    if (purchaseMs === null) {
        return null;
    }
    const printed = printedInterval(output);
    const dueMs = Array.from({ length: MAX_INSTALLMENTS }, (_, index) =>
        stepDay(purchaseMs, printed ?? EVERY_OPTIONS.days14, index + 1)
    );
    const dueByToday = dueMs.filter((ms) => ms <= todayMs).length;
    // A printed deposit fixes the financed total even if the count is missing.
    const printedCount = output.cuotaCount;
    let totals: number[];
    if (upfront) {
        totals = [priceMinor - down];
    } else if (printedCount === null) {
        totals = SUMMARY_SHARES.map((share) => priceMinor - Math.round(priceMinor * share));
    } else {
        totals = [printedCount * (each === null ? Math.floor(owedMinor / cuotasLeft) : toMinor(each))];
    }
    const candidates = totals.flatMap((total, shareRank) =>
        Array.from({ length: printedCount === null ? MAX_INSTALLMENTS - cuotasLeft + 1 : 1 }, (_, index) => ({
            count: printedCount ?? cuotasLeft + index,
            shareRank,
            total,
        }))
    );
    const split = (minor: number, count: number) => splitTotal(minor / scale, count, currency).map(toMinor);
    const [best] = candidates
        .map(({ count, shareRank, total }) => {
            const cuotas = split(total, count);
            const drift = owedMinor - cuotas.slice(-cuotasLeft).reduce((sum, amount) => sum + amount, 0);
            const fitted =
                upfront && count > cuotasLeft
                    ? [...split(total - owedMinor, count - cuotasLeft), ...split(owedMinor, cuotasLeft)]
                    : cuotas.map((amount, index) => (index === count - 1 ? amount + drift : amount));
            const upfrontMinor = priceMinor - fitted.reduce((sum, amount) => sum + amount, 0);
            const lateness = Math.abs(count - cuotasLeft - Math.min(count, dueByToday));
            return { drift: Math.abs(drift), fitted, lateness, shareRank, upfrontMinor };
        })
        .filter(
            ({ fitted, upfrontMinor }) =>
                (upfront ? upfrontMinor === down : upfrontMinor >= 0) && fitted.every((amount) => amount > 0)
        )
        .toSorted((a, b) => a.drift - b.drift || a.lateness - b.lateness || a.shareRank - b.shareRank);
    if (best === undefined) {
        return null;
    }
    const fee = positiveOrNull(output.feeDue) ?? 0;
    const paidCuotas = best.fitted.length - cuotasLeft;
    const cuotas = best.fitted.map((amount, index) => ({
        amount: amount / scale,
        dueDate: isoDay(dueMs[index] ?? purchaseMs),
        fee: index === paidCuotas ? fee : 0,
        paid: index < paidCuotas,
        sequence: index + 1,
    }));
    if (best.upfrontMinor > 0) {
        return [
            {
                amount: best.upfrontMinor / scale,
                dueDate: isoDay(purchaseMs),
                fee: validFee(upfront?.fee ?? 0),
                paid: upfront?.paid ?? true,
                sequence: 0,
            },
            ...cuotas,
        ];
    }
    return printed === null ? cuotas : [purchaseRow(purchaseMs), ...cuotas];
}

export function normalizePlan(order: ModelOrder, context: PlanContext): typeof InstallmentPlanDraft.Type | null {
    const todayMs = Date.parse(`${context.today}T00:00:00Z`);
    if (Number.isNaN(todayMs)) {
        return null;
    }
    // A plan has no unresolved-currency flag. Null would silently price it in the account currency.
    const { currency, unresolved } = draftCurrency(order.currency, context.currency);
    const count = order.cuotaCount;
    if (unresolved || (count !== null && (!Number.isInteger(count) || count < 1 || count > MAX_INSTALLMENTS))) {
        return null;
    }
    const rows =
        order.rows.length === 0 || (order.rows.length === 1 && order.rows[0]?.sequence === 0)
            ? summaryRows(order, todayMs, currency ?? context.currency, order.rows[0])
            : scheduleRows(order, todayMs);
    if (rows === null || rows.some((row, index) => index > 0 && row.dueDate < (rows[index - 1]?.dueDate ?? ""))) {
        return null;
    }
    return {
        accountName: pickKnown(order.accountName, context.accounts),
        currency,
        name: trimTo(order.name, MAX_NAME_LENGTH),
        provider: trimTo(order.provider, MAX_PROVIDER_LENGTH),
        rows,
    };
}

function orderKey(order: ModelOrder): string | null {
    const name = order.name?.trim().toLowerCase();
    return name ? `${order.provider?.trim().toLowerCase() ?? ""}\u0000${name}` : null;
}

function reconcileRows(rows: readonly ModelRow[]): ModelRow[] | null {
    const bySequence = new Map<number, ModelRow>();
    for (const row of rows) {
        const previous = bySequence.get(row.sequence);
        if (previous === undefined) {
            bySequence.set(row.sequence, row);
            continue;
        }
        if (
            previous.amount !== row.amount ||
            previous.month !== row.month ||
            previous.day !== row.day ||
            (previous.year !== null && row.year !== null && previous.year !== row.year) ||
            (previous.fee > 0 && row.fee > 0 && previous.fee !== row.fee)
        ) {
            return null;
        }
        bySequence.set(row.sequence, {
            ...row,
            fee: Math.max(previous.fee, row.fee),
            paid: previous.paid || row.paid,
            year: previous.year ?? row.year,
        });
    }
    return [...bySequence.values()];
}

const ORDER_FACTS = [
    "cuotaCount",
    "price",
    "purchaseDay",
    "purchaseMonth",
    "purchaseYear",
    "cuotasLeft",
    "paidSoFar",
] as const;

function matchingPayments(a: ModelRow, b: ModelRow, count: number | null, scale: number): boolean {
    // reconcileRows checks the date, amount and fee of any overlapping payment.
    if (a.sequence === b.sequence) {
        return true;
    }
    if (a.sequence === 0 || b.sequence === 0) {
        return false;
    }
    const [first, last] = a.sequence < b.sequence ? [a, b] : [b, a];
    const difference = Math.abs(Math.round(first.amount * scale) - Math.round(last.amount * scale));
    if (difference > 0 && (last.sequence !== count || difference > 1)) {
        return false;
    }
    const rollover = Number(last.month < first.month);
    const year = first.year ?? (last.year ?? 2000) - rollover;
    const start = Date.UTC(year, first.month - 1, first.day);
    const end = Date.UTC(last.year ?? year + rollover, last.month - 1, last.day);
    const days = (end - start) / DAY_MS / (last.sequence - first.sequence);
    return days >= MIN_CADENCE_DAYS && days <= MAX_CADENCE_DAYS;
}

function combineOrders(seen: ModelOrder, order: ModelOrder, ledgerCurrency: string): ModelOrder | null {
    if (
        (seen.currency !== null &&
            order.currency !== null &&
            seen.currency.trim().toUpperCase() !== order.currency.trim().toUpperCase()) ||
        ORDER_FACTS.some((key) => seen[key] !== null && order[key] !== null && seen[key] !== order[key])
    ) {
        return null;
    }
    const cuotaCount = seen.cuotaCount ?? order.cuotaCount;
    if (seen.rows.length && order.rows.length) {
        const currency = (seen.currency ?? order.currency ?? ledgerCurrency).trim().toUpperCase();
        const scale = 10 ** decimalsFor(currency);
        const samePurchase =
            seen.price !== null &&
            order.price === seen.price &&
            seen.purchaseDay !== null &&
            seen.purchaseDay === order.purchaseDay &&
            seen.purchaseMonth !== null &&
            seen.purchaseMonth === order.purchaseMonth;
        if (
            !samePurchase &&
            !seen.rows.some((a) => order.rows.some((b) => matchingPayments(a, b, cuotaCount, scale)))
        ) {
            return null;
        }
    }
    const rows = reconcileRows([...seen.rows, ...order.rows]);
    if (rows === null || rows.some((row) => row.sequence > (cuotaCount ?? MAX_INSTALLMENTS))) {
        return null;
    }
    return {
        ...seen,
        accountName: seen.accountName ?? order.accountName,
        cuotaAmount: seen.cuotaAmount ?? order.cuotaAmount,
        cuotaCount,
        cuotasLeft: seen.cuotasLeft ?? order.cuotasLeft,
        currency: seen.currency ?? order.currency,
        feeDue: seen.feeDue ?? order.feeDue,
        interval: seen.interval ?? order.interval,
        paidSoFar: seen.paidSoFar ?? order.paidSoFar,
        price: seen.price ?? order.price,
        purchaseDay: seen.purchaseDay ?? order.purchaseDay,
        purchaseMonth: seen.purchaseMonth ?? order.purchaseMonth,
        purchaseYear: seen.purchaseYear ?? order.purchaseYear,
        rows,
    };
}

export function mergeOrders(orders: readonly ModelOrder[], ledgerCurrency = ""): ModelOrder[] {
    const merged: ModelOrder[] = [];
    for (const order of orders) {
        const key = orderKey(order);
        const matches = merged.flatMap((seen, index) => {
            if (key === null || orderKey(seen) !== key) {
                return [];
            }
            const combined = combineOrders(seen, order, ledgerCurrency);
            const overlap = seen.rows.some((row) => order.rows.some((other) => row.sequence === other.sequence));
            return combined === null ? [] : [{ combined, index, overlap }];
        });
        const candidates = matches.some(({ overlap }) => overlap) ? matches.filter(({ overlap }) => overlap) : matches;
        const [match] = candidates;
        if (match !== undefined && candidates.length === 1) {
            merged[match.index] = match.combined;
        } else {
            merged.push(order);
        }
    }
    return merged;
}

export function normalizePlans(output: ModelOutput, context: PlanContext): typeof InstallmentScanResult.Type {
    if (!output.found) {
        return failure("unclear");
    }
    const plans: (typeof InstallmentPlanDraft.Type)[] = [];
    const skipped: string[] = [];
    for (const order of mergeOrders(output.orders, context.currency)) {
        const plan = normalizePlan(order, context);
        const name = trimTo(order.name, MAX_NAME_LENGTH);
        if (plan !== null) {
            plans.push(plan);
        } else if (name !== null) {
            skipped.push(name);
        }
    }
    const [first] = plans;
    return first === undefined ? failure("unclear") : { plan: first, plans, skipped, status: "ok" };
}

export const readInstallmentPlan = Effect.fn("InstallmentScan.readInstallmentPlan")(
    function* readInstallmentPlan(model: TextModel, images: readonly ArrayBuffer[], context: PlanContext) {
        const { accounts, currency, language, regionCode, today } = context;
        const output = yield* generateObject(model, ModelOutput, {
            messages: [
                {
                    content: [
                        ...images.map((image) => imagePart(image, "image/jpeg")),
                        {
                            content: encodePromptData({ accounts, currency, language, regionCode, today }),
                            type: "text",
                        },
                    ],
                    role: "user",
                },
            ],
            system: INSTALLMENT_INSTRUCTIONS,
            timeout: REQUEST_TIMEOUT_MS,
        });
        return normalizePlans(output, context);
    },
    Effect.catchTags({
        ModelCallError: ({ reason }) =>
            Effect.succeed(failure(reason === "invalidResponse" ? "invalidResponse" : "providerError")),
    })
);
