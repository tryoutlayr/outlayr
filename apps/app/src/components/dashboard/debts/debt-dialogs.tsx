import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { useOnChange, useOnMount } from "@outlayr/shared/lifecycle";
import { Dialog } from "panelui-web/dialog";
import { Field } from "panelui-web/field";
import { Tabs } from "panelui-web/tabs";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { CurrencyField, FlowDialog, plainAmount } from "@/components/dashboard/accounts/fields";
import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import type { AccountRow } from "@/components/dashboard/accounts/model";
import { useDateFormat } from "@/components/dashboard/home/format";
import { CapStatus } from "@/components/dashboard/paywall/cap-copy";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { wallText } from "@/lib/entry-writes";
import { addDays } from "@/lib/ledger";
import { ledgerBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { openPaywall } from "@/lib/paywall-trigger";

import { targetInstant } from "../goals/model";
import {
    addMonths,
    defaultAccount,
    instantOf,
    movedRows,
    moveOf,
    moveProblems,
    pickedId,
    planFor,
    signedBy,
    useAccountCaps,
    useMoneyAccounts,
    useMoveState,
    usePayoffPlanGate,
    useSettledToast,
    useWrite,
} from "./dialog-support";
import type { Move, MovedRows, Problem } from "./dialog-support";
import { Chips, LABEL, PersonField, Pick, matchPerson } from "./fields";
import { useDebtFlows } from "./flow-context";
import type { DebtFlow, NewDebtValues, NewVerb, OweValues, PayDay } from "./flow-context";
import { DeleteDialog, RenameDialog } from "./manage-dialogs";
import { planAsk, standingOf, takesPayoffPlan } from "./model";
import type { DebtRow } from "./model";
import {
    AmountField,
    CategoryField,
    CrossField,
    DebtForm,
    Footer,
    MoveFields,
    NoteField,
    PlanDayField,
    ProblemLine,
} from "./money-fields";
import { peopleOf, useDebts } from "./parts";
import { PayDialog, SettleDialog } from "./pay-dialog";
import { PlanDialog } from "./plan-dialog";
import { createdPerson, onCreditRows, payoffPlanRows } from "./writes";

const QUICK_PEOPLE = 4;
const USD = "USD";
const FRIDAY = 5;
const WEEK = 7;

// Seeded outside the components, which sit at the lint complexity cap.
const planDaySeed = (seed?: NewDebtValues) => seed?.planDay ?? null;

const oweStart = (seed?: OweValues) => ({
    amount: seed?.amount ?? null,
    categoryId: seed?.categoryId ?? null,
    move: seed?.move,
    name: seed?.name ?? "",
    note: seed?.note ?? "",
    payDay: seed?.payDay ?? null,
});

function usePeopleChoices() {
    const { model } = useDebts();
    const people = peopleOf(model);
    const choices = people.map((row) => ({ id: row.account.id, name: row.account.name }));
    return {
        choices: choices.toSorted((a, b) => a.name.localeCompare(b.name)),
        people,
        quick: choices.slice(0, QUICK_PEOPLE),
    };
}

const VERBS: readonly NewVerb[] = ["borrowed", "lent", "bought", "sold"];

interface NewDebtDraft {
    amount: number;
    categoryId: string | null;
    currency: string;
    move: Move;
    name: string;
    note: string;
    person: DebtRow | null;
    usd: number | null;
    verb: NewVerb;
}

const isOnCredit = (verb: NewVerb) => verb === "bought" || verb === "sold";

/** The person, when new, then whatever moved: an entry on credit, a transfer, or only an opening balance. */
function newDebtRows(ledger: Ledger, draft: NewDebtDraft, id: string, at: number): MovedRows {
    const { amount, currency, move, person, usd, verb } = draft;
    const opened = person
        ? []
        : [
              createdPerson(
                  ledger.books,
                  {
                      currency,
                      name: draft.name,
                      opening: 0,
                      openingUsd: null,
                      openedAt: instantOf(ledger, move.state.day, at),
                  },
                  id,
                  at
              ),
          ];
    if (isOnCredit(verb)) {
        const made = onCreditRows(
            ledger,
            {
                amountText: plainAmount(amount, currency),
                categoryId: draft.categoryId,
                currency,
                dateText: wallText(at, ledger),
                income: verb === "sold",
                note: draft.note,
                personId: id,
                usd,
            },
            amount,
            crypto.randomUUID(),
            at
        );
        if ("problem" in made) {
            return { problem: made.problem === "rateMissing" ? "rateMissing" : "saveFailed" };
        }
        return { rows: [...opened, ...made.rows] };
    }
    const moved = movedRows(ledger, {
        amount,
        at,
        move,
        note: draft.note,
        person: { currency, id },
        verb: verb === "borrowed" ? "borrowed" : "lent",
    });
    return "problem" in moved ? moved : { rows: [...opened, ...moved.rows] };
}

function VerbTabs({ onVerb, verb }: { onVerb: (verb: NewVerb) => void; verb: NewVerb }) {
    const { newForm } = useIntlayer("dashboard-debts");
    return (
        <Tabs onValueChange={(next: NewVerb) => onVerb(next)} value={verb} variant="segmented">
            <Tabs.List className="grid! h-auto! w-full! min-w-0! grid-cols-2 *:min-w-0 *:px-1 sm:grid-cols-4">
                {VERBS.map((each) => (
                    <Tabs.Trigger
                        className="h-auto! min-h-9 py-1 text-center wrap-anywhere whitespace-normal!"
                        key={each}
                        value={each}
                    >
                        {newForm.verbs[each]}
                    </Tabs.Trigger>
                ))}
            </Tabs.List>
        </Tabs>
    );
}

/** A currency for someone new with nowhere to read one from, and its USD value when no rate covers it. */
function CurrencyRow({
    accounts,
    askCurrency,
    currency,
    move,
    onCurrency,
    usdInvalid,
}: {
    accounts: readonly AccountRow[];
    askCurrency: boolean;
    currency: string;
    move: Move;
    onCurrency: (currency: string) => void;
    usdInvalid: boolean;
}) {
    const { form } = useIntlayer("dashboard-debts");
    if (!askCurrency && !move.needsUsd) {
        return null;
    }
    return (
        <div className="grid items-start gap-3.5">
            {askCurrency ? (
                <CurrencyField
                    inUse={[...new Set(accounts.map((row) => row.currency))]}
                    label={form.currency}
                    onPick={onCurrency}
                    value={currency}
                />
            ) : null}
            {move.needsUsd ? (
                <CrossField
                    amount={move.state.usd}
                    currency={USD}
                    invalid={usdInvalid}
                    onAmount={(usd) => move.set({ usd })}
                />
            ) : null}
        </div>
    );
}

/** Shown before an amount is typed too, with the label read from which way the verb moves the balance. */
function PlanSection({
    after,
    currency,
    day,
    invalid,
    onDay,
    verb,
}: {
    after: number | null;
    currency: string;
    day: string | null;
    invalid: boolean;
    onDay: (day: string | null) => void;
    verb: NewVerb;
}) {
    const { ledger } = useDashboard();
    const { form, plan } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    if (after === 0) {
        return null;
    }
    const owing = (after ?? signedBy(verb, 1)) < 0;
    const pace = day !== null && after !== null && owing ? planAsk(Math.abs(after), ledger.today, day, currency) : null;
    let note: ReactNode = null;
    if (pace && day !== null) {
        const amount = money(pace.perMonth, currency);
        note =
            pace.monthsLeft > 0
                ? plan.perMonth({ amount, date: date.day(day) })
                : plan.by({ amount, date: date.day(day) });
    }
    return (
        <PlanDayField
            day={day}
            invalid={invalid}
            label={owing ? form.payBackBy.value : form.getBackBy.value}
            note={note}
            onDay={onDay}
        />
    );
}

function useNewDebtDraft(personId: string | null, startVerb: NewVerb, seed?: NewDebtValues) {
    const { ledger } = useDashboard();
    const accounts = useMoneyAccounts();
    const people = usePeopleChoices();
    const preset = people.people.find((row) => row.account.id === personId) ?? null;
    const [verb, setVerb] = useState<NewVerb>(seed?.verb ?? startVerb);
    const [typed, setTyped] = useState<number | null>(seed?.amount ?? null);
    const [name, setName] = useState(seed?.name ?? preset?.account.name ?? "");
    const [currencyPick, setCurrencyPick] = useState(seed?.currency ?? ledger.currency);
    const [categoryId, setCategoryId] = useState<string | null>(seed?.categoryId ?? null);
    const [note, setNote] = useState(seed?.note ?? "");
    const [state, setMove, setDateInvalid, dateInvalid] = useMoveState(seed?.move);
    const matched = matchPerson(people.choices, name);
    const person = people.people.find((row) => row.account.id === matched?.id) ?? null;
    const onCredit = isOnCredit(verb);
    const fallback = defaultAccount(accounts, person?.account.currency ?? ledger.currency);
    const picked = onCredit ? null : (accounts.find((row) => row.id === pickedId(state, fallback)) ?? null);
    const askCurrency = person === null && picked === null;
    const currency = person?.account.currency ?? picked?.currency ?? currencyPick;
    // A figure entered in one currency is restated at the new currency's precision before it is saved.
    useOnChange([currency], () => {
        setTyped((last) => (last === null ? null : roundMoney(last, decimalsFor(currency))));
    });
    const amount = typed ?? 0;
    const moved = moveOf(ledger, {
        amount,
        fallback: onCredit ? null : fallback,
        personCurrency: currency,
        rows: onCredit ? [] : accounts,
        state,
    });
    const move: Move = { ...moved, dateInvalid, set: setMove, setDateInvalid };
    const draft: NewDebtDraft = {
        amount,
        categoryId,
        currency,
        move,
        name: name.trim(),
        note,
        person,
        usd: move.usd,
        verb,
    };
    return {
        accounts,
        nameText: name,
        askCurrency,
        draft,
        people,
        preset,
        set: {
            amount: setTyped,
            categoryId: setCategoryId,
            currency: setCurrencyPick,
            name: setName,
            note: setNote,
            verb: setVerb,
        },
        typed,
    };
}

function NewDebt({
    draft: seed,
    onClose,
    personId,
    verb: startVerb,
}: {
    draft?: NewDebtValues;
    onClose: () => void;
    personId: string | null;
    verb: NewVerb;
}) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const { form, newForm } = useIntlayer("dashboard-debts");
    const write = useWrite();
    const { reopen } = useDebtFlows();
    const settledText = useSettledToast();
    const formId = useId();
    const caps = useAccountCaps();
    const payoff = usePayoffPlanGate();
    const {
        accounts,
        askCurrency,
        draft: entry,
        nameText,
        people,
        preset,
        set,
        typed,
    } = useNewDebtDraft(personId, startVerb, seed);
    const { amount, currency, move, person, verb } = entry;
    const [planDay, setPlanDay] = useState<string | null>(planDaySeed(seed));
    const [payoffBlocked, setPayoffBlocked] = useState(false);
    const [tried, setTried] = useState(false);
    const [problem, setProblem] = useState<Problem>(null);
    const onCredit = isOnCredit(verb);
    const before = person?.account.balance ?? 0;
    const after = amount > 0 ? roundMoney(before + signedBy(verb, amount), decimalsFor(currency)) : before;
    const problems = {
        ...moveProblems(move, !onCredit),
        amount: !(amount > 0),
        category: onCredit && entry.categoryId === null,
        name: entry.name === "",
        plan: planDay !== null && planDay <= ledger.today,
    };
    const shown = tried ? problems : null;
    const submit = (at: number) => {
        setTried(true);
        setProblem(null);
        if ((!onCredit && move.dateInvalid.current) || Object.values(problems).some(Boolean)) {
            return;
        }
        if (person === null && caps.accounts) {
            return;
        }
        // The date chip checked the cap then, and another device may have added a plan since.
        if (planDay !== null && !onCredit && after !== 0 && payoff.full(person?.account.id ?? null)) {
            setPayoffBlocked(true);
            return;
        }
        const current = { ...ledger, books: ledgerBooks(db) };
        const id = person?.account.id ?? crypto.randomUUID();
        const made = newDebtRows(current, entry, id, at);
        if ("problem" in made) {
            setProblem(made.problem);
            return;
        }
        const planned =
            planDay === null || onCredit || after === 0
                ? null
                : payoffPlanRows(
                      current.books,
                      { accountId: id, balance: after, currency, name: entry.name },
                      planFor(current, person),
                      targetInstant(ledger, planDay),
                      crypto.randomUUID(),
                      at
                  );
        if (planDay !== null && !onCredit && after !== 0 && planned === null) {
            setProblem("rateMissing");
            return;
        }
        const settles = person !== null && before !== 0 && after === 0;
        const values: NewDebtValues = {
            amount: typed,
            categoryId: entry.categoryId,
            currency,
            move: {
                accountId: move.account?.id ?? move.state.accountId,
                cross: move.state.cross,
                day: move.state.day,
                usd: move.state.usd,
            },
            name: nameText,
            note: entry.note,
            planDay,
            verb,
        };
        void write(
            [...made.rows, ...(planned ?? [])],
            settles ? settledText(entry.name) : newForm.saved({ name: entry.name }).value,
            settles
        ).then((saved) => {
            if (!saved) {
                reopen({ draft: values, kind: "new", personId, verb });
            }
        });
        onClose();
    };
    const categoryError = verb === "sold" ? newForm.soldNeedsCategory : newForm.boughtNeedsCategory;
    const dim = Object.values(shown ?? {}).some(Boolean) || typed === null;
    return (
        <FlowDialog label={newForm.title}>
            <Dialog.Body className="w-full! min-w-0! gap-4.5">
                <DebtForm formId={formId} onSubmit={submit}>
                    <VerbTabs
                        onVerb={(next) => {
                            set.verb(next);
                            set.categoryId(null);
                            setProblem(null);
                        }}
                        verb={verb}
                    />
                    <AmountField
                        amount={typed}
                        autoFocus={preset !== null}
                        currency={currency}
                        invalid={shown?.amount ?? false}
                        onAmount={set.amount}
                    />
                    <Field invalid={shown?.name ?? false}>
                        <Field.Label className={LABEL}>{form.name}</Field.Label>
                        <PersonField
                            invalid={shown?.name ?? false}
                            label={form.name.value}
                            onText={(text) => {
                                set.name(text);
                                move.set({ accountId: undefined, cross: undefined });
                            }}
                            people={people.choices}
                            placeholder={form.namePlaceholder.value}
                            quick={onCredit ? undefined : people.quick}
                            text={nameText}
                        />
                        {shown?.name ? <Field.Error match>{form.nameRequired}</Field.Error> : null}
                    </Field>
                    {person === null && caps.accounts && nameText.trim() !== "" ? (
                        <CapStatus
                            count={caps.used.accounts}
                            onGetPro={() => {
                                onClose();
                                openPaywall("people");
                            }}
                            trigger="people"
                        />
                    ) : null}
                    {onCredit ? (
                        <CategoryField
                            error={shown?.category ? categoryError : null}
                            income={verb === "sold"}
                            onPick={set.categoryId}
                            value={entry.categoryId}
                        />
                    ) : (
                        <MoveFields
                            accountLabel={verb === "borrowed" ? form.into.value : form.from.value}
                            move={{ ...move, needsUsd: false }}
                            rows={accounts}
                            tried={tried}
                        />
                    )}
                    <CurrencyRow
                        accounts={accounts}
                        askCurrency={askCurrency}
                        currency={currency}
                        move={move}
                        onCurrency={set.currency}
                        usdInvalid={shown?.usd ?? false}
                    />
                    {onCredit ? null : (
                        <>
                            <NoteField onText={set.note} text={entry.note} />
                            <PlanSection
                                after={amount > 0 ? after : null}
                                currency={currency}
                                day={planDay}
                                invalid={shown?.plan ?? false}
                                onDay={(day) => {
                                    if (day === null) {
                                        setPlanDay(null);
                                        return;
                                    }
                                    if (payoff.full(person?.account.id ?? null)) {
                                        setPayoffBlocked(true);
                                        return;
                                    }
                                    setPayoffBlocked(false);
                                    setPlanDay(day);
                                }}
                                verb={verb}
                            />
                            {payoffBlocked ? (
                                <CapStatus
                                    count={payoff.used(person?.account.id ?? null)}
                                    onGetPro={() => {
                                        onClose();
                                        openPaywall("payoff_plans");
                                    }}
                                    trigger="payoff_plans"
                                />
                            ) : null}
                        </>
                    )}
                    <ProblemLine problem={problem} />
                </DebtForm>
            </Dialog.Body>
            <Footer dim={dim} formId={formId} label={form.save} onClose={onClose} />
        </FlowDialog>
    );
}

function payDays(today: string): Record<PayDay, string> {
    const tomorrow = addDays(today, 1);
    const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
    let friday = addDays(today, (FRIDAY - weekday + WEEK) % WEEK || WEEK);
    if (friday === tomorrow) {
        friday = addDays(friday, WEEK);
    }
    let endOfMonth = addDays(addMonths(`${today.slice(0, 8)}01`, 1), -1);
    if (endOfMonth === today) {
        endOfMonth = addDays(addMonths(`${today.slice(0, 8)}01`, 2), -1);
    }
    return { endOfMonth, friday, tomorrow };
}

function useWeekdayDay() {
    const { locale } = useLocale();
    const format = new Intl.DateTimeFormat(locale, { day: "numeric", timeZone: "UTC", weekday: "long" });
    return (day: string) => {
        const parts = format.formatToParts(new Date(`${day}T12:00:00Z`));
        const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((each) => each.type === type)?.value ?? "";
        const weekday = part("weekday");
        return `${weekday.charAt(0).toLocaleUpperCase(locale)}${weekday.slice(1)} ${part("day")}`;
    };
}

function SomethingIOwe({ draft: seed, onClose }: { draft?: OweValues; onClose: () => void }) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const { form, kinds, owe } = useIntlayer("dashboard-debts");
    const write = useWrite();
    const { reopen } = useDebtFlows();
    const caps = useAccountCaps();
    const payoff = usePayoffPlanGate();
    const { money } = useDisplayFormat();
    const weekdayDay = useWeekdayDay();
    const formId = useId();
    const { choices, people } = usePeopleChoices();
    const start = oweStart(seed);
    const [typed, setTyped] = useState<number | null>(start.amount);
    const [name, setName] = useState(start.name);
    const [note, setNote] = useState(start.note);
    const [categoryId, setCategoryId] = useState<string | null>(start.categoryId);
    const [payDay, setPayDay] = useState<PayDay | null>(start.payDay);
    const [payoffBlocked, setPayoffBlocked] = useState(false);
    const [moveState, setMove, setDateInvalid, dateInvalid] = useMoveState(start.move);
    const [tried, setTried] = useState(false);
    const [problem, setProblem] = useState<Problem>(null);
    const matched = matchPerson(choices, name);
    const person = people.find((row) => row.account.id === matched?.id) ?? null;
    const currency = person?.account.currency ?? ledger.currency;
    // A figure entered before the person is matched is restated at that person's currency precision.
    useOnChange([currency], () => {
        setTyped((last) => (last === null ? null : roundMoney(last, decimalsFor(currency))));
    });
    const amount = typed ?? 0;
    const days = payDays(ledger.today);
    const move: Move = {
        ...moveOf(ledger, { amount, fallback: null, personCurrency: currency, rows: [], state: moveState }),
        dateInvalid,
        set: setMove,
        setDateInvalid,
    };
    const problems = {
        amount: !(amount > 0),
        category: categoryId === null,
        name: name.trim() === "",
        usd: moveProblems(move).usd,
    };
    const shown = tried ? problems : null;
    const submit = (at: number) => {
        setTried(true);
        setProblem(null);
        if (Object.values(problems).some(Boolean)) {
            return;
        }
        if (person === null && caps.accounts) {
            return;
        }
        const after = roundMoney((person?.account.balance ?? 0) - amount, decimalsFor(currency));
        // The date chip checked the person matched then, and another device may have added a plan since.
        if (payDay !== null && after < 0 && payoff.full(person?.account.id ?? null)) {
            setPayoffBlocked(true);
            return;
        }
        const current = { ...ledger, books: ledgerBooks(db) };
        const id = person?.account.id ?? crypto.randomUUID();
        const trimmed = name.trim();
        const made = newDebtRows(
            current,
            {
                amount,
                categoryId,
                currency,
                move,
                name: trimmed,
                note: note.trim() === "" ? kinds.boughtOnCredit.value : note,
                person,
                usd: move.usd,
                verb: "bought",
            },
            id,
            at
        );
        if ("problem" in made) {
            setProblem(made.problem);
            return;
        }
        const planned =
            payDay === null || after >= 0
                ? []
                : payoffPlanRows(
                      current.books,
                      { accountId: id, balance: after, currency, name: trimmed },
                      planFor(current, person),
                      targetInstant(ledger, days[payDay]),
                      crypto.randomUUID(),
                      at
                  );
        if (planned === null) {
            setProblem("rateMissing");
            return;
        }
        const values: OweValues = {
            amount: typed,
            categoryId,
            move: {
                accountId: move.account?.id ?? move.state.accountId,
                cross: moveState.cross,
                day: moveState.day,
                usd: moveState.usd,
            },
            name,
            note,
            payDay,
        };
        void write(
            [...made.rows, ...planned],
            owe.saved({ amount: money(amount, currency), name: trimmed }).value
        ).then((saved) => {
            if (!saved) {
                reopen({ draft: values, kind: "owe" });
            }
        });
        onClose();
    };
    const dim = (shown !== null && Object.values(shown).some(Boolean)) || typed === null;
    const payChoices: readonly { label: ReactNode; value: PayDay | null }[] = [
        { label: owe.tomorrow, value: "tomorrow" },
        { label: weekdayDay(days.friday), value: "friday" },
        { label: owe.endOfMonth, value: "endOfMonth" },
        { label: owe.noDate, value: null },
    ];
    return (
        <FlowDialog label={owe.title}>
            <Dialog.Body className="w-full! min-w-0! gap-4.5">
                <DebtForm formId={formId} onSubmit={submit}>
                    <AmountField
                        amount={typed}
                        currency={currency}
                        invalid={shown?.amount ?? false}
                        onAmount={setTyped}
                    />
                    <Field invalid={shown?.name ?? false}>
                        <Field.Label className={LABEL}>{owe.who}</Field.Label>
                        <PersonField
                            invalid={shown?.name ?? false}
                            label={owe.who.value}
                            onText={setName}
                            people={choices}
                            placeholder={owe.whoPlaceholder.value}
                            text={name}
                        />
                        {shown?.name ? <Field.Error match>{owe.whoRequired}</Field.Error> : null}
                    </Field>
                    {person === null && caps.accounts && name.trim() !== "" ? (
                        <CapStatus
                            count={caps.used.accounts}
                            onGetPro={() => {
                                onClose();
                                openPaywall("people");
                            }}
                            trigger="people"
                        />
                    ) : null}
                    <div className="grid min-w-0 items-start gap-3.5 sm:grid-cols-2">
                        <NoteField
                            label={owe.whatFor.value}
                            onText={setNote}
                            placeholder={owe.whatForPlaceholder.value}
                            text={note}
                        />
                        <CategoryField
                            error={shown?.category ? owe.categoryRequired : null}
                            income={false}
                            onPick={setCategoryId}
                            placeholder={owe.choose.value}
                            value={categoryId}
                        />
                    </div>
                    {move.needsUsd ? (
                        <CrossField
                            amount={moveState.usd}
                            currency={USD}
                            invalid={shown?.usd ?? false}
                            onAmount={(usd) => move.set({ usd })}
                        />
                    ) : null}
                    <Field>
                        <Field.Label className={LABEL}>{owe.illPay}</Field.Label>
                        <Chips>
                            {payChoices.map(({ label, value }) => (
                                <Pick
                                    key={value ?? "none"}
                                    onPress={() => {
                                        if (value === null) {
                                            setPayDay(null);
                                            return;
                                        }
                                        if (payoff.full(person?.account.id ?? null)) {
                                            setPayoffBlocked(true);
                                            return;
                                        }
                                        setPayoffBlocked(false);
                                        setPayDay(value);
                                    }}
                                    pressed={payDay === value}
                                >
                                    {label}
                                </Pick>
                            ))}
                        </Chips>
                    </Field>
                    {payoffBlocked ? (
                        <CapStatus
                            count={payoff.used(person?.account.id ?? null)}
                            onGetPro={() => {
                                onClose();
                                openPaywall("payoff_plans");
                            }}
                            trigger="payoff_plans"
                        />
                    ) : null}
                    <ProblemLine problem={problem} />
                </DebtForm>
            </Dialog.Body>
            <Footer dim={dim} formId={formId} label={form.save} onClose={onClose} />
        </FlowDialog>
    );
}

/** A flow whose target is gone or is not a person closes itself: the dialog has nothing to ask. */
function Refused({ onClose }: { onClose: () => void }) {
    useOnMount(() => {
        onClose();
    });
    return null;
}

export function DebtDialogs({
    flow,
    onClose,
    onExited,
    onSwitch,
    open = true,
}: {
    flow: DebtFlow;
    onClose: () => void;
    onExited?: () => void;
    onSwitch: (flow: DebtFlow) => void;
    open?: boolean;
}) {
    const { model } = useDebts();
    if (flow.kind === "new") {
        return (
            <NewDebt
                draft={flow.draft}
                key={`${flow.personId}-${flow.verb}-${flow.draft ? "draft" : "fresh"}`}
                onClose={onClose}
                personId={flow.personId}
                verb={flow.verb}
            />
        );
    }
    if (flow.kind === "owe") {
        return <SomethingIOwe draft={flow.draft} key={flow.draft ? "draft" : "fresh"} onClose={onClose} />;
    }
    // Rename and delete belong to a person: a card or loan is renamed and removed from its account page.
    if (flow.kind === "rename" || flow.kind === "delete") {
        const person = peopleOf(model).find((each) => each.account.id === flow.accountId);
        if (!person) {
            return <Refused onClose={onClose} />;
        }
        return flow.kind === "delete" ? (
            <DeleteDialog
                key={`delete-${person.account.id}`}
                onClose={onClose}
                onExited={onExited}
                open={open}
                row={person}
            />
        ) : (
            <RenameDialog
                key={`rename-${person.account.id}`}
                onClose={onClose}
                onExited={onExited}
                open={open}
                row={person}
            />
        );
    }
    const row = [...peopleOf(model), ...model.cards].find((each) => each.account.id === flow.accountId);
    if (!row) {
        return <Refused onClose={onClose} />;
    }
    switch (flow.kind) {
        case "pay": {
            if (standingOf(row.account.balance, row.account.currency) === "settled") {
                return <Refused onClose={onClose} />;
            }
            return (
                <PayDialog
                    key={`pay-${row.account.id}-${flow.amount ?? "ask"}`}
                    onClose={onClose}
                    onExited={onExited}
                    open={open}
                    row={row}
                    start={flow.amount ?? null}
                />
            );
        }
        case "plan": {
            return takesPayoffPlan(row.account) ? (
                <PlanDialog
                    key={`plan-${row.account.id}`}
                    onClose={onClose}
                    onExited={onExited}
                    open={open}
                    row={row}
                />
            ) : (
                <Refused onClose={onClose} />
            );
        }
        default: {
            return (
                <SettleDialog
                    key={`settle-${row.account.id}`}
                    onClose={onClose}
                    onExited={onExited}
                    onSwitch={onSwitch}
                    open={open}
                    row={row}
                />
            );
        }
    }
}
