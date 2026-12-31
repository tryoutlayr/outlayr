import type { AccountGroup, AccountTarget, AccountView, ImportChoices } from "@outlayr/importer/types";
import { useId } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Pick } from "@/components/ui/pick";
import type { PickGroup, PickOption } from "@/components/ui/pick";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { balanceCheck, fill, IMPORT_APP_NAMES } from "./model";
import type { Draft } from "./model";
import {
    AppScreen,
    BarButton,
    DraftRail,
    LineRow,
    Notice,
    ScreenTitle,
    SectionHead,
    TABLE_BODY,
    TD,
    TH,
} from "./parts";

const GROUPS: readonly AccountGroup[] = ["open", "hidden", "deleted"];
const TU_CAJA_CURRENCIES = ["VES", "USD", "EUR", "COP"] as const;

interface Props {
    draft: Draft;
    onAccountDestination: (uid: string, currency: string | null, target: AccountTarget) => void;
    onBack: () => void;
    onChoices: (choices: ImportChoices) => void;
}

const valueOf = (target: AccountTarget | undefined) => {
    switch (target?.kind) {
        case "existing": {
            return target.accountId;
        }
        case "merge": {
            return target.intoUid;
        }
        case "new": {
            return target.accountKind === "liability" ? "liability" : "asset";
        }
        case "skip": {
            return "skip";
        }
        default: {
            return null;
        }
    }
};

const tuCajaValueOf = (target: AccountTarget | undefined, view: AccountView) => {
    switch (target?.kind) {
        case "existing": {
            return target.accountId;
        }
        case "new": {
            return target.accountKind === "liability" ? "liability" : view.currency;
        }
        case "skip": {
            return "skip";
        }
        default: {
            return null;
        }
    }
};

const accountNameOf = (draft: Draft, id: string) =>
    draft.analysis.accounts.find((account) => account.uid === id)?.title ??
    draft.ledger.accounts.find((account) => account.id === id)?.name;

function fallbackOf(draft: Draft, target: AccountTarget | undefined) {
    if (target?.kind === "existing") {
        return accountNameOf(draft, target.accountId);
    }
    if (target?.kind === "merge") {
        return accountNameOf(draft, target.intoUid);
    }
    return undefined;
}

interface Choice {
    actions: Readonly<Record<string, () => void>>;
    fallbackLabel?: string;
    groups: readonly PickGroup[];
    value: string | null;
}

function DestinationPick({
    choice,
    invalid,
    labelledBy,
    placeholder,
}: {
    choice: Choice;
    invalid: boolean;
    labelledBy: string;
    placeholder: string;
}) {
    return (
        <Pick
            className="h-app-control w-full max-sm:min-h-11"
            fallbackLabel={choice.fallbackLabel}
            groups={choice.groups}
            invalid={invalid}
            labelledBy={labelledBy}
            onPick={(value) => choice.actions[value]?.()}
            placeholder={placeholder}
            value={choice.value}
        />
    );
}

function PhoneRow({
    balance,
    detail,
    invalid,
    placeholder,
    choice,
    view,
}: {
    balance: ReactNode;
    choice: Choice;
    detail: ReactNode;
    invalid: boolean;
    placeholder: string;
    view: AccountView;
}) {
    const labelId = useId();
    return (
        <li className="border-app-rule border-b px-3 py-3">
            <div className="flex min-w-0 items-baseline gap-3">
                <b className="text-app-body min-w-0 flex-1 font-medium wrap-anywhere" id={labelId}>
                    {view.title}
                </b>
                <span className="dash-figure text-muted-foreground text-app-label flex-none">{balance}</span>
            </div>
            <div className="text-muted-foreground text-app-caption mt-0.5">{detail}</div>
            <div className="mt-2">
                <DestinationPick choice={choice} invalid={invalid} labelledBy={labelId} placeholder={placeholder} />
            </div>
        </li>
    );
}

export function Accounts({ draft, onAccountDestination, onBack, onChoices }: Props) {
    const { money } = useDisplayFormat();
    const { accounts: copy, bar, overview } = useIntlayer("dashboard-import-app");
    const labelId = useId();
    const app = IMPORT_APP_NAMES[draft.app];
    const groupTitle = { deleted: copy.groupDeleted, hidden: copy.groupHidden, open: copy.groupOpen };
    const balance = balanceCheck(draft);
    const unresolvedCount = draft.unresolvedAccounts.length;
    const placeholder = draft.app === "tuCaja" ? copy.chooseCurrency.value : copy.chooseDestination.value;

    const choiceOf = (view: AccountView): Choice => {
        const target = draft.choices.accounts[view.uid];
        const actions: Record<string, () => void> = {};
        const set = (next: AccountTarget) =>
            onChoices({ ...draft.choices, accounts: { ...draft.choices.accounts, [view.uid]: next } });
        if (draft.app === "tuCaja") {
            const ledgerOptions: PickOption[] = draft.ledger.accounts.map((account) => {
                actions[account.id] = () =>
                    onAccountDestination(view.uid, account.currency, { accountId: account.id, kind: "existing" });
                return { label: account.name, secondary: account.currency, value: account.id };
            });
            const currencyOptions: PickOption[] = TU_CAJA_CURRENCIES.map((currency) => {
                actions[currency] = () =>
                    onAccountDestination(view.uid, currency, { accountKind: "asset", kind: "new" });
                return {
                    label: copy.currency[currency].value,
                    short: fill(copy.newCurrency.value, { currency }),
                    value: currency,
                };
            });
            const resolved = !draft.unresolvedAccounts.includes(view.uid);
            const otherOptions: PickOption[] = [
                { label: copy.asCard, short: copy.newCardShort, value: "liability" },
                { label: copy.skip, value: "skip" },
            ];
            actions.liability = () => onAccountDestination(view.uid, null, { accountKind: "liability", kind: "new" });
            actions.skip = () => onAccountDestination(view.uid, null, { kind: "skip" });
            const groups: PickGroup[] = [
                { label: "", options: [...ledgerOptions, ...currencyOptions] },
                // Left out, an account's entries still come in, so they need its currency first.
                ...(resolved ? [{ label: copy.other.value, options: otherOptions }] : []),
            ];
            return {
                actions,
                fallbackLabel: fallbackOf(draft, target),
                groups,
                value: tuCajaValueOf(target, view),
            };
        }
        const sameCurrency = draft.ledger.accounts.filter((account) => account.currency === view.currency);
        const others = draft.analysis.accounts.filter(
            (other) =>
                other.uid !== view.uid &&
                other.currency === view.currency &&
                draft.choices.accounts[other.uid]?.kind === "new"
        );
        const options: PickOption[] = [
            { label: copy.asNew, short: copy.newShort, value: "asset" },
            { label: copy.asCard, short: copy.newCardShort, value: "liability" },
            ...sameCurrency.map((account) => {
                actions[account.id] = () => set({ accountId: account.id, kind: "existing" });
                return { label: account.name, value: account.id };
            }),
            ...others.map((other) => {
                actions[other.uid] = () => set({ intoUid: other.uid, kind: "merge" });
                return { label: fill(copy.joinName.value, { name: other.title }), value: other.uid };
            }),
            { label: copy.skip, value: "skip" },
        ];
        actions.asset = () => set({ accountKind: "asset", kind: "new" });
        actions.liability = () => set({ accountKind: "liability", kind: "new" });
        actions.skip = () => set({ kind: "skip" });
        return {
            actions,
            fallbackLabel: fallbackOf(draft, target),
            groups: [{ label: "", options }],
            value: valueOf(target),
        };
    };

    return (
        <AppScreen
            bar={{
                actions: (
                    <BarButton onClick={onBack} variant="outline">
                        {bar.done}
                    </BarButton>
                ),
                onBack,
                phoneTitle: copy.title,
                title: app,
            }}
            rail={<DraftRail draft={draft} pageTitle={copy.title.value} />}
        >
            <ScreenTitle className="hidden @min-[56rem]:block">{copy.title}</ScreenTitle>
            {unresolvedCount > 0 ? <Notice title={copy.chooseCurrencyTitle} /> : null}
            {GROUPS.map((group) => {
                const rows = draft.analysis.accounts.filter((account) => account.group === group);
                if (rows.length === 0) {
                    return null;
                }
                const title = fill(groupTitle[group].value, { app });
                if (group !== "open") {
                    return (
                        <div className="mt-6 min-w-0" key={group}>
                            <SectionHead title={title} />
                            {rows.map((view) => {
                                const unresolved = draft.unresolvedAccounts.includes(view.uid);
                                const choice = choiceOf(view);
                                return (
                                    <div
                                        className="border-app-rule flex min-h-[56px] flex-wrap items-center gap-3 border-b px-3 py-2"
                                        key={view.uid}
                                    >
                                        <span className="min-w-0 flex-1">
                                            <b
                                                className="text-app-body block leading-5 font-medium wrap-anywhere"
                                                id={`${labelId}-${view.uid}`}
                                            >
                                                {view.title}
                                            </b>
                                            <small className="text-muted-foreground text-app-caption block leading-4">
                                                {fill(overview.entries.value, { n: view.entryCount.toLocaleString() })}
                                            </small>
                                        </span>
                                        <span className="w-full min-w-0 @min-[44rem]:w-56">
                                            <DestinationPick
                                                choice={choice}
                                                invalid={unresolved}
                                                labelledBy={`${labelId}-${view.uid}`}
                                                placeholder={placeholder}
                                            />
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    );
                }
                return (
                    <div className="min-w-0" key={group}>
                        <SectionHead
                            actions={fill(copy.summary.value, { n: rows.length.toLocaleString() })}
                            title={title}
                        />
                        <div className="hidden @min-[44rem]:block">
                            <Table>
                                <TableHeader>
                                    <TableRow className="hover:bg-transparent">
                                        <TableHead className={cn(TH, "w-[30%]")}>{copy.account}</TableHead>
                                        <TableHead className={cn(TH, "w-[14%]")}>{copy.entries}</TableHead>
                                        <TableHead align="end" className={cn(TH, "w-[24%] pr-8")}>
                                            {copy.balance}
                                        </TableHead>
                                        <TableHead className={cn(TH, "w-[32%]")}>{copy.bring}</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody className={TABLE_BODY}>
                                    {rows.map((view) => {
                                        const unresolved = draft.unresolvedAccounts.includes(view.uid);
                                        const choice = choiceOf(view);
                                        const balanceText =
                                            unresolved || view.balance === null
                                                ? ""
                                                : money(view.balance, view.currency);
                                        return (
                                            <TableRow className="hover:bg-transparent" key={view.uid}>
                                                <TableCell className={cn(TD, "py-3.5")}>
                                                    <b
                                                        className="font-medium wrap-anywhere"
                                                        id={`${labelId}-${view.uid}`}
                                                    >
                                                        {view.title}
                                                    </b>
                                                </TableCell>
                                                <TableCell className={cn(TD, "dash-figure text-app-label")}>
                                                    {view.entryCount.toLocaleString()}
                                                </TableCell>
                                                <TableCell
                                                    align="end"
                                                    className={cn(TD, "dash-figure text-app-label pr-8")}
                                                >
                                                    {balanceText}
                                                </TableCell>
                                                <TableCell className={cn(TD, "py-2")}>
                                                    <DestinationPick
                                                        choice={choice}
                                                        invalid={unresolved}
                                                        labelledBy={`${labelId}-${view.uid}`}
                                                        placeholder={placeholder}
                                                    />
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        </div>
                        <ul className="@min-[44rem]:hidden">
                            {rows.map((view) => {
                                const unresolved = draft.unresolvedAccounts.includes(view.uid);
                                const choice = choiceOf(view);
                                const balanceText =
                                    unresolved || view.balance === null ? "" : money(view.balance, view.currency);
                                return (
                                    <PhoneRow
                                        balance={balanceText}
                                        choice={choice}
                                        detail={`${view.entryCount.toLocaleString()} ${copy.entries.value}`}
                                        invalid={unresolved}
                                        key={view.uid}
                                        placeholder={placeholder}
                                        view={view}
                                    />
                                );
                            })}
                        </ul>
                    </div>
                );
            })}
            {draft.app === "tuCaja" ? (
                <p className="text-muted-foreground text-app-label mt-4 leading-5">{copy.noteTuCaja}</p>
            ) : null}
            {balance.compared.length > 0 && unresolvedCount === 0 ? (
                <div className="mt-6 min-w-0">
                    <SectionHead title={copy.balanceCheck} />
                    <LineRow
                        dense
                        title={copy.compared}
                        trailing={fill(copy.matchOf.value, {
                            matches: balance.matchCount,
                            total: balance.compared.length,
                        })}
                    />
                    <p className="text-muted-foreground text-app-label mt-2 leading-5">{copy.checkedAgain}</p>
                </div>
            ) : null}
        </AppScreen>
    );
}
