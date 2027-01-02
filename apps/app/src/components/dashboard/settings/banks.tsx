import BankIcon from "@hugeicons/core-free-icons/BankIcon";
import Invoice01Icon from "@hugeicons/core-free-icons/Invoice01Icon";
import LockIcon from "@hugeicons/core-free-icons/LockIcon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { api } from "@outlayr/backend/convex/_generated/api";
import { isPerson } from "@outlayr/money/account-kind";
import { isoDay } from "@outlayr/money/ledger-zone";
import { useTimers } from "@outlayr/shared/lifecycle";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { Empty } from "@/components/dashboard/home/empty";
import { timeOfDay, useDateFormat } from "@/components/dashboard/home/format";
import { useEntryDay } from "@/components/dashboard/import/file-parts";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { SiteLink } from "@/components/site-link";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FormError } from "@/components/ui/form-error";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { LoadError, StaleLine, useKeptFailure } from "@/components/ui/load-error";
import { RecoveryMessage, RecoveryStatus, recoveryOf, useDeadlineActive } from "@/components/ui/recovery";
import type { RecoveryFailure } from "@/components/ui/recovery";
import { Select, SelectContent, SelectIcon, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { SwapText } from "@/components/ui/swap-text";
import { toast } from "@/components/ui/toast";
import { bankOverviewQuery, bankSearchQuery } from "@/lib/account-state";
import { BANKING_PROVIDERS, BANKING_READY } from "@/lib/banking-providers";
import { convexClient } from "@/lib/convex";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { errorCode } from "@/lib/error-ref";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { BANK_PROVIDER_NAMES, byInstitution, linkBank } from "@/lib/linked-banks";
import type {
    BankInstitution,
    BankLinkOutcome,
    InstitutionGroup,
    LapsedBankAccount,
    LinkedBankAccount,
} from "@/lib/linked-banks";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { SettingsConfirmDialog, SettingsDialogFrame } from "./dialog-footer";
import { SettingsSection } from "./parts";

type Shown = Omit<LinkedBankAccount, "id"> & { readonly id: string };
/** An account on its way out. `kept` is one whose plan ended, so only its data is left to delete. */
type Removal = Pick<Shown, "id" | "name"> & { readonly kept: boolean };
type Failure = "canceled" | "expired" | "failed" | "retired" | "unavailable";
interface LinkRequest {
    query: string;
    repair: LinkedBankAccount["id"] | null;
}
type Step =
    | {
          kind: "failed";
          bank: string;
          failure: Failure;
          institution: BankInstitution;
          provider: string;
          recovery: RecoveryFailure | null;
          request: LinkRequest;
      }
    | { kind: "link"; request: LinkRequest }
    | { kind: "consent"; institution: BankInstitution; request: LinkRequest }
    | { kind: "result"; added: ReadonlySet<string>; bank: string };

function Last4({ last4 }: { last4: string | null }) {
    return last4 === null ? null : <span className="text-app-muted font-app-mono font-normal"> ••{last4}</span>;
}

/** Two accounts can share a name, and only the digits tell which one is about to go. */
const numbered = ({ last4, name }: Pick<Shown, "last4" | "name">) => (last4 === null ? name : `${name} ••${last4}`);

function usePulledAt() {
    const { ledger } = useDashboard();
    const day = useEntryDay();
    const { clockTime } = useDisplayFormat();
    return {
        when: (at: number) => {
            const offset = ledger.offsetAt(at);
            return `${day(at)}, ${clockTime(timeOfDay(at, offset))}`;
        },
    };
}

function useFilingTargets(filesInto: string | null) {
    const { ledger } = useDashboard();
    const open = openAccounts(ledger.books).filter((row) => !isPerson(row));
    const kept = ledger.books.accounts.find((row) => row.localId === filesInto && row.deletedAt === null);
    const rows = kept === undefined || open.includes(kept) ? open : [kept, ...open];
    return rows.map((row) => ({ label: row.name, value: row.localId }));
}

function FilesInto({ account, onFile }: { account: Shown; onFile: (accountId: string) => void }) {
    const copy = useIntlayer("dashboard-banks");
    const targets = useFilingTargets(account.filesInto);
    const current = targets.find((target) => target.value === account.filesInto) ?? null;
    if (account.status === "disconnected") {
        return <span className="text-app-body">{current?.label}</span>;
    }
    return (
        <Select
            variant="spacious"
            onValueChange={(next) => {
                if (next === null) {
                    return;
                }
                const value = String(next);
                if (value !== current?.value) {
                    onFile(value);
                }
            }}
            value={current?.value ?? null}
        >
            <SelectTrigger
                aria-label={copy.filesInto.value}
                className={cn("max-w-full max-sm:h-11", !current && "text-app-warn")}
            >
                <span className="text-app-body min-w-0 flex-1 truncate">{current?.label ?? copy.chooseAccount}</span>
                <SelectIcon />
            </SelectTrigger>
            <SelectContent>
                {targets.map((target) => (
                    <SelectItem key={target.value} value={target.value}>
                        {target.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

function StatusText({ account }: { account: Shown }) {
    const copy = useIntlayer("dashboard-banks");
    if (account.status === "active") {
        return <span>{copy.statuses.active}</span>;
    }
    if (account.status === "relink") {
        return <span className="text-app-warn">{copy.statuses.relink}</span>;
    }
    return <span className="text-app-muted">{copy.statuses.disconnected}</span>;
}

function AccountName({ account, detail }: { account: Pick<Shown, "last4" | "name">; detail: ReactNode }) {
    return (
        <span className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="bg-app-fill text-app-muted rounded-app-sm grid size-8 shrink-0 place-items-center">
                <HugeiconsIcon icon={BankIcon} size={16} />
            </span>
            <span className="min-w-0">
                <span className="ph-no-capture flex flex-wrap items-center gap-1 font-medium">
                    <span className="min-w-0 wrap-anywhere">{account.name}</span>
                    <Last4 last4={account.last4} />
                </span>
                <span className="text-app-muted text-app-label block wrap-anywhere">{detail}</span>
            </span>
        </span>
    );
}

function BankAccountRow({
    canSignIn,
    account,
    group,
    onFile,
    onRetryUnlink,
    onSignIn,
    onUnlink,
    recovery,
}: {
    canSignIn: boolean;
    account: Shown;
    group: { readonly institution: string };
    onFile: (account: Shown, accountId: string) => void;
    onRetryUnlink: (account: Shown) => void;
    onSignIn: (account: Shown) => void;
    onUnlink: (account: Shown) => void;
    recovery: RecoveryFailure | null;
}) {
    const copy = useIntlayer("dashboard-banks");
    const { when } = usePulledAt();
    const gone = account.status === "disconnected";
    const unlinkBlocked = recovery !== null && (recovery.kind === "unavailable" || recovery.deadline !== null);
    return (
        <div
            className={cn(
                "border-app-rule flex min-w-0 flex-col gap-2 border-b py-3 last:border-b-0",
                gone && "text-app-muted"
            )}
        >
            <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2">
                <AccountName
                    account={account}
                    detail={
                        <>
                            {group.institution} · {copy.kinds[account.kind]} · <StatusText account={account} />
                        </>
                    }
                />
                <span className="flex shrink-0 items-center gap-1.5">
                    {account.status === "relink" && canSignIn ? (
                        <Button className="max-sm:h-11" onClick={() => onSignIn(account)} size="sm" variant="outline">
                            {copy.signInAgain}
                        </Button>
                    ) : null}
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={
                                <Button
                                    aria-label={copy.more({ name: account.name }).value}
                                    className="text-app-muted max-sm:size-11"
                                    size="icon-sm"
                                    type="button"
                                    variant="ghost"
                                />
                            }
                        >
                            <HugeiconsIcon icon={MoreHorizontalIcon} size={17} />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-60" sideOffset={4}>
                            <DropdownMenuItem
                                disabled={unlinkBlocked}
                                onClick={() => onUnlink(account)}
                                variant="destructive"
                            >
                                {copy.unlink}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </span>
            </div>
            {recovery ? (
                <RecoveryStatus
                    className="justify-end"
                    failure={recovery}
                    onRetry={() => onRetryUnlink(account)}
                    provider={BANK_PROVIDER_NAMES[account.provider]}
                />
            ) : null}
            <div className="flex min-w-0 flex-col">
                <div className="flex min-h-9 min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-app-body min-w-0 flex-1 font-medium">{copy.filesInto}</span>
                    <span className="ph-no-capture max-w-full min-w-0">
                        <FilesInto account={account} onFile={(accountId) => onFile(account, accountId)} />
                    </span>
                </div>
                <div className="flex min-h-9 min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-app-body min-w-0 flex-1 font-medium">{copy.lastPulled}</span>
                    <span className="text-app-muted text-app-body text-end">
                        {account.pulledAt === null ? copy.notPulled : when(account.pulledAt)}
                    </span>
                </div>
            </div>
        </div>
    );
}

function BankGroup({
    canSignIn,
    group,
    onFile,
    onRetryUnlink,
    onSignIn,
    onUnlink,
    recoveries,
}: {
    canSignIn: boolean;
    group: { readonly accounts: readonly Shown[]; readonly institution: string; readonly linkedAt: number };
    onFile: (account: Shown, accountId: string) => void;
    onRetryUnlink: (account: Shown) => void;
    onSignIn: (account: Shown) => void;
    onUnlink: (account: Shown) => void;
    recoveries: ReadonlyMap<string, RecoveryFailure>;
}) {
    return (
        <>
            {group.accounts.map((account) => (
                <BankAccountRow
                    account={account}
                    canSignIn={canSignIn}
                    group={group}
                    key={account.id}
                    onFile={onFile}
                    onRetryUnlink={onRetryUnlink}
                    onSignIn={onSignIn}
                    onUnlink={onUnlink}
                    recovery={recoveries.get(account.id) ?? null}
                />
            ))}
        </>
    );
}

/** The accounts we still hold for someone whose plan ended, until when, and the way to delete them now. */
function KeptAccounts({
    accounts,
    onDelete,
}: {
    accounts: readonly LapsedBankAccount[];
    onDelete: (account: LapsedBankAccount) => void;
}) {
    const copy = useIntlayer("dashboard-banks");
    const { ledger } = useDashboard();
    const date = useDateFormat();
    const until = ({ deletesAt }: LapsedBankAccount) =>
        deletesAt === null ? null : date.full(isoDay(deletesAt, ledger.offsetAt(deletesAt)));
    const days = new Set(accounts.map(until));
    const [day = null] = days;
    const shared = days.size === 1;
    return (
        <>
            <ul className="flex min-w-0 flex-col" data-flow-group>
                {accounts.map((account) => {
                    const ends = shared ? null : until(account);
                    return (
                        <li
                            className="border-app-rule flex min-w-0 items-center gap-3 border-b py-3 last:border-b-0"
                            key={account.id}
                        >
                            <AccountName
                                account={account}
                                detail={
                                    <>
                                        {account.institution} · {copy.kinds[account.kind]} ·{" "}
                                        {ends === null ? copy.statuses.disconnected : copy.keptUntil({ date: ends })}
                                    </>
                                }
                            />
                            <Button
                                aria-label={copy.deleteDataOf({ account: numbered(account) }).value}
                                className="text-destructive hover:text-destructive -me-3 max-sm:h-11"
                                onClick={() => onDelete(account)}
                                size="sm"
                                variant="ghost"
                            >
                                {copy.deleteData}
                            </Button>
                        </li>
                    );
                })}
            </ul>
            <p className="border-app-rule text-app-muted text-app-label border-t py-3 leading-[1.45]">
                {shared && day !== null ? copy.keptNote({ date: day }) : copy.keptRelink}
            </p>
        </>
    );
}

export function useCatchAllLabel() {
    const { catchAll } = useIntlayer("dashboard-banks");
    return (institution: BankInstitution) => {
        if (!institution.catchAll) {
            return { description: undefined, label: institution.name };
        }
        if (institution.country === "US") {
            return { description: catchAll.USDetail.value, label: catchAll.US.value };
        }
        if (institution.country === "CA") {
            return { description: catchAll.CADetail.value, label: catchAll.CA.value };
        }
        return { description: undefined, label: institution.name };
    };
}

// A repair can only sign in to the bank it names, so searching another provider would offer a dead end.
function searchProviders(repair: string | null, accounts: readonly Shown[]): readonly BankInstitution["provider"][] {
    if (repair === null) {
        return BANKING_PROVIDERS;
    }
    const provider = accounts.find((account) => account.id === repair)?.provider;
    if (provider === undefined) {
        return BANKING_PROVIDERS;
    }
    return BANKING_PROVIDERS.includes(provider) ? [provider] : [];
}

function Assurance({ icon, text }: { icon: IconSvgElement; text: ReactNode }) {
    return (
        <li className="flex items-start gap-3">
            <HugeiconsIcon className="text-app-muted mt-0.5 shrink-0" icon={icon} size={18} />
            <span className="text-app-body min-w-0">{text}</span>
        </li>
    );
}

function LinkDialog({
    accounts,
    onCancel,
    onContinue,
    request,
}: {
    accounts: readonly Shown[];
    onCancel: () => void;
    onContinue: (institution: BankInstitution) => void;
    request: LinkRequest;
}) {
    const copy = useIntlayer("dashboard-banks");
    const labelOf = useCatchAllLabel();
    const [query, setQuery] = useState(request.query);
    const [picked, setPicked] = useState<BankInstitution | null>(null);
    const providers = searchProviders(request.repair, accounts);
    const unavailable = providers.length === 0;
    // The privacy policy sends only the phone's region with a bank search, so the web sends none.
    const found = useQuery({
        ...bankSearchQuery(query.trim(), null, providers),
        enabled: !unavailable,
        placeholderData: keepPreviousData,
    });
    const rows = found.data ?? [];
    const noMatch = found.data !== undefined && query.trim() !== "" && !rows.some((row) => !row.catchAll);
    const provider = picked ? BANK_PROVIDER_NAMES[picked.provider] : null;
    let results: ReactNode = null;
    if (found.isError) {
        results = (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
                <FormError>{copy.searchFailed}</FormError>
                <Button onClick={() => found.refetch()} size="sm" variant="ghost">
                    {copy.tryAgain}
                </Button>
            </div>
        );
    } else if (found.data === undefined) {
        results = <span className="text-app-muted text-app-label py-3">{copy.searching}</span>;
    } else if (rows.length === 0 || (noMatch && rows.every((row) => row.catchAll))) {
        results = <span className="text-app-muted text-app-label py-3">{copy.noMatch({ query })}</span>;
    } else {
        results = (
            <ul className="border-app-rule rounded-app-sm max-h-72 min-w-0 overflow-y-auto border">
                {rows.map((row) => {
                    const { description, label } = labelOf(row);
                    const on = picked?.id === row.id;
                    return (
                        <li className="border-app-rule border-b last:border-b-0" key={row.id}>
                            <button
                                aria-pressed={on}
                                className="hover:bg-app-hover flex min-h-11 w-full min-w-0 items-center gap-3 px-3 py-2 text-left focus-visible:-outline-offset-2"
                                onClick={() => setPicked(row)}
                                type="button"
                            >
                                {row.logo ? (
                                    <img
                                        alt=""
                                        className="rounded-app-sm size-6.5 shrink-0"
                                        loading="lazy"
                                        src={row.logo}
                                    />
                                ) : (
                                    <span className="bg-app-fill text-app-muted rounded-app-sm grid size-6.5 shrink-0 place-items-center">
                                        <HugeiconsIcon icon={BankIcon} size={15} />
                                    </span>
                                )}
                                <span className="min-w-0 flex-1">
                                    <span className="text-app-body block font-medium wrap-anywhere">{label}</span>
                                    {description ? (
                                        <span className="text-app-muted text-app-label block leading-[1.45]">
                                            {description}
                                        </span>
                                    ) : null}
                                </span>
                                {on ? (
                                    <HugeiconsIcon className="text-app-ink shrink-0" icon={Tick02Icon} size={16} />
                                ) : null}
                            </button>
                        </li>
                    );
                })}
            </ul>
        );
    }
    return (
        <SettingsDialogFrame
            footer={
                <>
                    <Button onClick={onCancel} type="button" variant="secondary">
                        {copy.cancel}
                    </Button>
                    <Button disabled={picked === null} onClick={() => picked && onContinue(picked)} type="button">
                        {provider ? copy.continueTo({ provider }) : copy.continue}
                    </Button>
                </>
            }
            onOpenChange={(next) => next || onCancel()}
            open
            title={copy.link}
        >
            {unavailable ? (
                <p className="text-app-body">{copy.repairUnavailable}</p>
            ) : (
                <div className="flex min-w-0 flex-col gap-2">
                    <InputGroup>
                        <InputGroupAddon>
                            <HugeiconsIcon icon={Search01Icon} size={16} />
                        </InputGroupAddon>
                        <InputGroupInput
                            aria-label={copy.search.value}
                            autoFocus
                            onChange={(event) => {
                                const next = event.target.value;
                                setQuery(next);
                                setPicked((current) => (current && labelOf(current).label === next ? current : null));
                            }}
                            placeholder={copy.search.value}
                            value={query}
                        />
                    </InputGroup>
                    {results}
                    {noMatch && rows.some((row) => !row.catchAll) ? (
                        <p className="text-app-muted text-app-label">{copy.noMatch({ query })}</p>
                    ) : null}
                </div>
            )}
        </SettingsDialogFrame>
    );
}

function ConsentDialog({
    bank,
    institution,
    onCancel,
    onContinue,
}: {
    bank: string;
    institution: BankInstitution;
    onCancel: () => void;
    onContinue: () => void;
}) {
    const copy = useIntlayer("dashboard-banks");
    const provider = BANK_PROVIDER_NAMES[institution.provider];
    return (
        <SettingsDialogFrame
            footer={
                <>
                    <Button onClick={onCancel} type="button" variant="secondary">
                        {copy.cancel}
                    </Button>
                    <Button onClick={onContinue} type="button">
                        {copy.continueTo({ provider })}
                    </Button>
                </>
            }
            onOpenChange={(next) => next || onCancel()}
            open
            title={bank}
        >
            <ul className="flex min-w-0 flex-col gap-3">
                <Assurance icon={LockIcon} text={copy.consentLoginBy({ provider })} />
                <Assurance icon={BankIcon} text={copy.consentKeep} />
                <Assurance icon={Invoice01Icon} text={copy.consentEntries} />
            </ul>
            <SiteLink className="text-app-ink w-fit underline underline-offset-2" target="_blank" to="/privacy">
                {copy.privacyPolicy}
            </SiteLink>
        </SettingsDialogFrame>
    );
}

function ResultDialog({
    accounts,
    bank,
    expected,
    onFile,
    onDone,
}: {
    accounts: readonly Shown[];
    bank: string;
    expected: number;
    onFile: FileHandler;
    onDone: () => void;
}) {
    const copy = useIntlayer("dashboard-banks");
    const arriving = accounts.length < expected;
    return (
        <SettingsDialogFrame
            description={copy.resultBody}
            footer={
                <Button onClick={onDone} type="button">
                    {copy.done}
                </Button>
            }
            onOpenChange={(next) => next || onDone()}
            open
            title={copy.resultTitle({ bank })}
        >
            {arriving ? (
                <Skeleton className="rounded-app-sm h-20 w-full" />
            ) : (
                <ul className="border-app-rule rounded-app-sm min-w-0 border">
                    {accounts.map((account) => (
                        <li
                            className="border-app-rule flex min-w-0 flex-wrap items-center gap-3 border-b px-3 py-2.5 last:border-b-0"
                            key={account.id}
                        >
                            <span className="min-w-28 flex-1">
                                <b className="ph-no-capture block font-medium wrap-anywhere">
                                    {account.name}
                                    <Last4 last4={account.last4} />
                                </b>
                                <span className="text-app-muted text-app-label">{copy.kinds[account.kind]}</span>
                            </span>
                            <span className="ph-no-capture max-w-full min-w-0">
                                <FilesInto account={account} onFile={(accountId) => onFile(account, accountId)} />
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </SettingsDialogFrame>
    );
}

function FailedDialog({
    bank,
    failure,
    onClose,
    onRetry,
    provider,
    recovery,
}: {
    bank: string;
    failure: Failure;
    onClose: () => void;
    onRetry: () => void;
    provider: string;
    recovery: RecoveryFailure | null;
}) {
    const copy = useIntlayer("dashboard-banks");
    const deadline = recovery?.kind === "rateLimited" ? recovery.deadline : null;
    const active = useDeadlineActive(deadline);
    const limited = recovery?.kind === "rateLimited" && deadline !== null && active;
    let description: ReactNode = copy.failures[failure];
    if (recovery?.kind === "unavailable") {
        description = <RecoveryMessage failure={recovery} provider={provider} />;
    }
    const showWait = recovery?.kind === "rateLimited" && (deadline === null || active);
    return (
        <SettingsDialogFrame
            description={description}
            footer={
                <>
                    {showWait ? (
                        <span className="text-app-muted text-app-caption me-auto">
                            <RecoveryMessage failure={recovery} />
                        </span>
                    ) : null}
                    <Button onClick={onClose} type="button" variant="secondary">
                        {copy.notNow}
                    </Button>
                    <Button disabled={limited} onClick={onRetry} type="button">
                        {copy.tryAgain}
                    </Button>
                </>
            }
            onOpenChange={(next) => next || onClose()}
            open
            title={copy.failedTitle({ bank })}
        >
            {null}
        </SettingsDialogFrame>
    );
}

export type FileHandler = (account: Shown, accountId: string) => void;

export function useBankFiling(): FileHandler {
    const copy = useIntlayer("dashboard-banks");
    return async (shown, accountId) => {
        try {
            // SAFETY: account ids come from BankAccountView rows, so the string is the table's branded id.
            const id = shown.id as LinkedBankAccount["id"];
            const saved = await convexClient().mutation(api.banking.setFilesInto, { accountId, id });
            if (!saved) {
                toast.error(copy.filingFailed.value);
            }
        } catch {
            toast.error(copy.filingFailed.value);
        }
    };
}

export function useBankLink(accounts: readonly LinkedBankAccount[], first: Step | null = null) {
    const copy = useIntlayer("dashboard-banks");
    const { locale } = useLocale();
    const labelOf = useCatchAllLabel();
    const [step, setStep] = useState(first);
    const [busy, setBusy] = useState(false);

    const settle = (outcome: BankLinkOutcome, institution: BankInstitution, request: LinkRequest) => {
        const bank =
            accounts.find((account) => account.id === request.repair)?.institution ?? labelOf(institution).label;
        const provider = BANK_PROVIDER_NAMES[institution.provider];
        const fail = (failure: Failure, error?: Error) => {
            const recovery = error === undefined ? null : recoveryOf(error);
            setStep({
                bank,
                failure: recovery === null ? failure : "failed",
                institution,
                kind: "failed",
                provider,
                recovery,
                request,
            });
        };
        switch (outcome.kind) {
            case "linked": {
                const stillExpired = request.repair !== null && !outcome.repaired;
                if (outcome.added.length > 0) {
                    setStep({ added: new Set(outcome.added), bank, kind: "result" });
                    if (stillExpired) {
                        toast.warning(copy.stillExpired({ bank }).value);
                    }
                } else if (stillExpired) {
                    fail("expired");
                } else {
                    toast.success(copy.signedInAgain({ bank }).value);
                }
                return;
            }
            case "canceled":
            case "retired": {
                fail(outcome.kind);
                return;
            }
            case "failed": {
                fail(outcome.kind, outcome.error);
                return;
            }
            default: {
                fail("unavailable");
            }
        }
    };

    const run = async (institution: BankInstitution, request: LinkRequest) => {
        // Stripe draws its own modal, which the dialog's focus trap would hold keyboard focus away from.
        setStep(null);
        setBusy(true);
        const outcome = await linkBank(institution.id, request.repair, locale);
        setBusy(false);
        settle(outcome, institution, request);
    };

    return {
        busy,
        open: (request: LinkRequest) => setStep({ kind: "link", request }),
        run,
        setStep,
        step,
    };
}

export function BankLinkDialogs({
    accounts,
    link,
    onFile,
}: {
    accounts: readonly LinkedBankAccount[];
    link: ReturnType<typeof useBankLink>;
    onFile: FileHandler;
}) {
    const { step } = link;
    const fresh = step?.kind === "result" ? accounts.filter((account) => step.added.has(account.id)) : [];
    if (step === null) {
        return null;
    }
    if (step.kind === "link") {
        return (
            <LinkDialog
                accounts={accounts}
                onCancel={() => link.setStep(null)}
                onContinue={(institution) => link.setStep({ institution, kind: "consent", request: step.request })}
                request={step.request}
            />
        );
    }
    if (step.kind === "consent") {
        const bank =
            accounts.find((account) => account.id === step.request.repair)?.institution ?? step.institution.name;
        return (
            <ConsentDialog
                bank={bank}
                institution={step.institution}
                onCancel={() => link.setStep(null)}
                onContinue={() => {
                    void link.run(step.institution, step.request);
                }}
            />
        );
    }
    if (step.kind === "result") {
        return (
            <ResultDialog
                accounts={fresh}
                bank={step.bank}
                expected={step.added.size}
                onDone={() => link.setStep(null)}
                onFile={onFile}
            />
        );
    }
    return (
        <FailedDialog
            bank={step.bank}
            failure={step.failure}
            onClose={() => link.setStep(null)}
            onRetry={() => {
                if (step.failure === "retired" || step.failure === "unavailable") {
                    link.open(step.request);
                    return;
                }
                void link.run(step.institution, step.request);
            }}
            provider={step.provider}
            recovery={step.recovery}
        />
    );
}

/** Links a bank picked outside this screen, from the consent on. */
export function BankConsent({ institution }: { institution: BankInstitution }) {
    const { data } = useQuery(bankOverviewQuery);
    const accounts = data?.accounts ?? [];
    const link = useBankLink(accounts, { institution, kind: "consent", request: { query: "", repair: null } });
    return <BankLinkDialogs accounts={accounts} link={link} onFile={useBankFiling()} />;
}

function BankPlaceholder() {
    return (
        <div className="border-app-rule flex min-w-0 flex-col gap-2 border-b py-3 last:border-b-0">
            <div className="flex items-center gap-2.5">
                <Skeleton className="rounded-app-sm size-8 shrink-0" />
                <div className="flex flex-col gap-1.5">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-3 w-24" />
                </div>
            </div>
            <Skeleton className="rounded-app-sm h-8 w-full" />
        </div>
    );
}

/** Unlinks an account, or deletes what we kept of one. It leaves the list at once and comes back if that fails. */
function useUnlink() {
    const query = useQuery(bankOverviewQuery);
    const copy = useIntlayer("dashboard-banks");
    const timers = useTimers();
    const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
    const [recoveries, setRecoveries] = useState<ReadonlyMap<string, RecoveryFailure>>(() => new Map());
    const accounts = (query.data?.accounts ?? []).filter(({ id }) => !gone.has(id));
    const kept = (query.data?.lapsed ?? []).filter(({ id }) => !gone.has(id));

    const clearRecovery = (id: string) =>
        setRecoveries((current) => {
            if (!current.has(id)) {
                return current;
            }
            const next = new Map(current);
            next.delete(id);
            return next;
        });
    const putRecovery = (id: string, recovery: RecoveryFailure) => {
        setRecoveries((current) => new Map(current).set(id, recovery));
        if (recovery.kind === "rateLimited" && recovery.deadline !== null) {
            timers.after(Math.max(0, recovery.deadline - Date.now()), () => {
                setRecoveries((current) => {
                    if (current.get(id) !== recovery) {
                        return current;
                    }
                    const next = new Map(current);
                    next.delete(id);
                    return next;
                });
            });
        }
    };

    const unlink = async (removal: Removal) => {
        const account = (removal.kept ? kept : accounts).find((row) => row.id === removal.id);
        if (!account) {
            return;
        }
        const named = { account: removal.name };
        const failedText = removal.kept ? copy.deleteDataFailed(named) : copy.unlinkFailed(named);
        clearRecovery(account.id);
        setGone((current) => new Set(current).add(account.id));
        const restore = () =>
            setGone((current) => {
                const next = new Set(current);
                next.delete(account.id);
                return next;
            });
        try {
            const unlinked = await convexClient().action(api.banking.unlink, {
                id: account.id,
                // Left out of a normal unlink, because a server from before this argument refuses it.
                onlyIfLapsed: removal.kept ? true : undefined,
                recoveryErrors: true,
            });
            if (unlinked) {
                toast.success((removal.kept ? copy.dataDeleted(named) : copy.unlinked(named)).value);
                return;
            }
            restore();
            toast.error(failedText.value);
        } catch (cause) {
            // Another tab linked the bank again, so the account is not gone: it comes back as the linked one it is now.
            if (cause instanceof Error && errorCode(cause) === "BANK_LINKED_AGAIN") {
                await query.refetch();
                restore();
                return;
            }
            restore();
            void query.refetch();
            // Deleting what we kept asks no provider, so there is none to wait for or try again.
            const recovery = removal.kept ? null : recoveryOf(cause);
            if (recovery) {
                putRecovery(account.id, recovery);
                return;
            }
            toast.error(failedText.value);
        }
    };

    return { accounts, kept, recoveries, unlink };
}

function UnlinkDialog({
    onOpenChange,
    onUnlink,
    open,
    removal,
}: {
    onOpenChange: (open: boolean) => void;
    onUnlink: (removal: Removal) => Promise<void>;
    open: boolean;
    removal: Removal | null;
}) {
    const copy = useIntlayer("dashboard-banks");
    const account = removal?.name ?? "";
    const words = removal?.kept
        ? { action: copy.deleteData, body: copy.deleteDataBody, title: copy.deleteDataTitle({ account }) }
        : { action: copy.unlinkAction, body: copy.unlinkBody, title: copy.unlinkTitle({ account }) };
    return (
        <SettingsConfirmDialog
            {...words}
            cancel={copy.cancel}
            onAction={() => {
                // Not returned: the dialog would wait for it, and then close on the next account it asks about.
                if (removal) {
                    void onUnlink(removal);
                }
            }}
            onOpenChange={onOpenChange}
            open={open}
            tone="destructive"
        />
    );
}

function PlanEnded() {
    const copy = useIntlayer("dashboard-banks");
    return (
        <Empty
            action={
                <Button
                    className="max-sm:h-11"
                    render={<Link to="/settings/plan" viewTransition={viewTransition("dissolve")} />}
                    size="sm"
                    variant="outline"
                >
                    {copy.seePlans}
                </Button>
            }
            body={copy.planEndedBody}
            flush
            kind="dock"
            title={copy.planEndedTitle}
        />
    );
}

export function Banks() {
    const copy = useIntlayer("dashboard-banks");
    const query = useQuery(bankOverviewQuery);
    const { data } = query;
    const firstLoad = useKeptFailure(query.error, query.isPending);
    const failure = firstLoad.error ?? new Error("The banks did not load");
    const failed = query.isError;
    const firstLoadFailed = firstLoad.error !== null && data === undefined;
    const unavailable = !BANKING_READY || data?.access === "unavailable" || (data === null && !query.isPending);
    const loading = (data === undefined || (data === null && query.isPending)) && !firstLoadFailed;
    const [unlinking, setUnlinking] = useState<Removal | null>(null);
    const [unlinkOpen, setUnlinkOpen] = useState(false);
    const { accounts, kept, recoveries, unlink } = useUnlink();
    const link = useBankLink(accounts);
    const file = useBankFiling();

    const canLink = data?.access === "allowed";
    const groups: readonly InstitutionGroup[] = byInstitution(accounts);

    const askToUnlink = ({ id, name }: Pick<Shown, "id" | "name">, isKept: boolean) => {
        setUnlinking({ id, kept: isKept, name });
        setUnlinkOpen(true);
    };

    const linkButton = (
        <Button
            className="max-sm:h-11"
            disabled={link.busy}
            onClick={() => link.open({ query: "", repair: null })}
            size="sm"
            variant="outline"
        >
            <SwapText swapKey={link.busy}>{link.busy ? copy.linking : copy.link}</SwapText>
        </Button>
    );

    const action =
        unavailable || firstLoadFailed ? null : (
            <span className="flex items-center gap-2">
                {loading || accounts.length === 0 ? null : (
                    <span className="font-app-mono tabular-nums">{copy.accountsCount({ count: accounts.length })}</span>
                )}
                {canLink && accounts.length > 0 ? linkButton : null}
            </span>
        );

    let bankBody: ReactNode = null;
    if (firstLoadFailed) {
        bankBody = (
            <LoadError
                error={failure}
                kind="dock"
                onRetry={() => query.refetch()}
                retrying={firstLoad.retrying}
                title={copy.searchFailed}
                works={copy.works}
            />
        );
    } else if (unavailable) {
        bankBody = (
            <div className="py-3">
                <span className="text-app-body block font-medium">{copy.noAccessTitle}</span>
                <span className="text-app-muted text-app-label mt-0.5 block leading-[1.45]">{copy.works}</span>
            </div>
        );
    } else if (loading) {
        bankBody = (
            <div>
                <BankPlaceholder />
                <BankPlaceholder />
            </div>
        );
    } else if (accounts.length === 0 && kept.length > 0 && data?.access === "plan") {
        bankBody = <PlanEnded />;
    } else if (accounts.length === 0) {
        bankBody = (
            <Empty
                action={canLink ? linkButton : undefined}
                body={copy.emptyBody}
                kind="dock"
                title={copy.emptyTitle}
            />
        );
    } else {
        bankBody = (
            <div>
                {groups.map((group) => (
                    <BankGroup
                        canSignIn={canLink && !link.busy}
                        group={group}
                        key={group.institution}
                        onFile={file}
                        onRetryUnlink={(account) => {
                            void unlink({ id: account.id, kept: false, name: account.name });
                        }}
                        onSignIn={(account) => {
                            const target = accounts.find((row) => row.id === account.id);
                            if (target) {
                                link.open({
                                    query: group.institution,
                                    repair: target.id,
                                });
                            }
                        }}
                        onUnlink={(account) => askToUnlink(account, false)}
                        recoveries={recoveries}
                    />
                ))}
            </div>
        );
    }

    return (
        <>
            <SettingsSection action={action} field="connections.banks" title={copy.banks}>
                {failed && !firstLoadFailed && !unavailable ? (
                    <StaleLine
                        at={query.dataUpdatedAt}
                        error={failure}
                        onRetry={() => query.refetch()}
                        retrying={query.isFetching}
                        works={copy.works}
                    />
                ) : null}
                {bankBody}
                {!firstLoadFailed && !unavailable && !loading && accounts.length > 0 ? (
                    <div className="border-app-rule text-app-muted text-app-label flex flex-wrap items-center justify-between gap-2 border-t py-3 leading-[1.45]">
                        <span className="min-w-0">{copy.footer}</span>
                        <SiteLink className="text-app-ink underline underline-offset-2" target="_blank" to="/privacy">
                            {copy.privacy}
                        </SiteLink>
                    </div>
                ) : null}
                {kept.length > 0 ? (
                    <div className="border-app-rule flex min-w-0 flex-col border-t" data-flow-group>
                        <KeptAccounts
                            accounts={kept}
                            onDelete={(account) => askToUnlink({ id: account.id, name: numbered(account) }, true)}
                        />
                    </div>
                ) : null}
            </SettingsSection>
            <BankLinkDialogs accounts={accounts} link={link} onFile={file} />
            <UnlinkDialog onOpenChange={setUnlinkOpen} onUnlink={unlink} open={unlinkOpen} removal={unlinking} />
        </>
    );
}
