import type {
    BankAccountView,
    BankOverview,
    FinishedLink,
    InstitutionView,
    LapsedBankAccountView,
} from "@outlayr/backend/confect/banking.spec";
import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";

export type BankOverviewView = typeof BankOverview.Type;
export type BankInstitution = typeof InstitutionView.Type;
export type LinkedBankAccount = typeof BankAccountView.Type;
/** Disconnected because the plan ended, with its records kept so that linking the bank again repeats no charge. */
export type KeptBankAccount = typeof LapsedBankAccountView.Type;

/** The link flow: the banks list and the Accounts add menu both push it. */
export const BANK_LINK_ROUTE = "/settings/integrations/banks/link";

// Search never filters by country, but every provider today serves only these, so only they are offered a link.
export function bankLinkRegion(region: string | undefined): boolean {
    const country = region?.toUpperCase();
    return country === "US" || country === "CA";
}

export type BankOverviewResult =
    | { kind: "error" }
    | { kind: "loading" }
    | { kind: "ready"; overview: BankOverviewView };

export type BankGate = "free" | "lapsed" | "personal" | "sync";

export type BanksScreen =
    | { kind: "entry" }
    | { kind: "failed" }
    | { kind: "gate"; gate: BankGate }
    | { kind: "hidden" }
    | { kind: "list"; accounts: readonly LinkedBankAccount[] }
    | { kind: "loading" };

export interface BanksScreenInput {
    /** `link` is the link screen itself: it never falls back to the list. */
    mode: "link" | "list";
    overview: BankOverviewResult;
    bankingReady: boolean;
    personal: boolean;
    signedIn: boolean;
    syncOn: boolean;
}

/** Accounts already linked stay listed whatever a gate says, so a lapsed plan can still unlink them. */
export function banksScreen({
    bankingReady,
    mode,
    overview,
    personal,
    signedIn,
    syncOn,
}: BanksScreenInput): BanksScreen {
    if (!(signedIn && bankingReady)) {
        return { kind: "hidden" };
    }
    if (overview.kind !== "ready") {
        return overview.kind === "error" ? { kind: "failed" } : { kind: "loading" };
    }
    const { access, accounts, lapsed = [] } = overview.overview;
    if (access === "unavailable") {
        return { kind: "hidden" };
    }
    if (mode === "list" && accounts.length > 0) {
        return { accounts, kind: "list" };
    }
    if (access === "plan") {
        return { gate: mode === "list" && lapsed.length > 0 ? "lapsed" : "free", kind: "gate" };
    }
    if (!syncOn) {
        return { gate: "sync", kind: "gate" };
    }
    // Bank charges arrive through the account-wide inbox, which only the Personal profile drains.
    if (!personal) {
        return { gate: "personal", kind: "gate" };
    }
    return { kind: "entry" };
}

export function bankEntryShown(overview: BankOverviewResult, bankingReady: boolean): boolean {
    return bankingReady && overview.kind === "ready" && overview.overview.access !== "unavailable";
}

export function accountTitle({ last4, name }: Pick<LinkedBankAccount, "last4" | "name">): string {
    return last4 === null ? name : `${name} ••${last4}`;
}

/** Names the bank too, unless the account's own name starts with it, as in "RBC Chequing". */
export function keptAccountTitle({ institution, last4, name }: KeptBankAccount): string {
    const named = name.toLowerCase().startsWith(institution.toLowerCase());
    return accountTitle({ last4, name: named ? name : `${institution} ${name}` });
}

export function bankAmount({ currency, currentMinor }: NonNullable<LinkedBankAccount["balance"]>): number {
    const digits = decimalsFor(currency);
    return roundMoney(currentMinor / 10 ** digits, digits);
}

export interface BankTotal {
    amount: number;
    /** The oldest of the figures added up. */
    asOf: number;
    currency: string;
}

// Money moved between two accounts counts twice, or not at all, when their figures come from different days.
const TOTAL_SPAN_MS = 86_400_000;

/** What one bank says its accounts hold. Null unless each reports a figure, in one currency, from about one day. */
export function bankTotal(accounts: readonly LinkedBankAccount[]): BankTotal | null {
    let minor = 0;
    let asOf = Number.POSITIVE_INFINITY;
    let newest = Number.NEGATIVE_INFINITY;
    let currency: string | null = null;
    for (const { balance, status } of accounts) {
        if (status !== "active" || balance === null || (currency !== null && balance.currency !== currency)) {
            return null;
        }
        ({ currency } = balance);
        minor += balance.currentMinor;
        asOf = Math.min(asOf, balance.asOf);
        newest = Math.max(newest, balance.asOf);
    }
    return currency === null || newest - asOf > TOTAL_SPAN_MS
        ? null
        : { amount: bankAmount({ asOf, currency, currentMinor: minor }), asOf, currency };
}

export { byInstitution } from "@outlayr/shared/linked-banks";

export function needsSignIn(overview: BankOverviewResult): LinkedBankAccount | null {
    return overview.kind === "ready"
        ? (overview.overview.accounts.find((account) => account.status === "relink") ?? null)
        : null;
}

/** The bank account to sign in again for balances: one active account filing into it. */
export function balanceSignInFor(overview: BankOverviewResult, accountId: string): LinkedBankAccount | null {
    if (overview.kind !== "ready") {
        return null;
    }
    const filing = overview.overview.accounts.filter(
        (account) => account.filesInto === accountId && account.status === "active"
    );
    const [only] = filing;
    // Two active accounts into one ledger account hide the comparison, so a balance promise would be empty.
    return filing.length === 1 && only !== undefined && !only.balances ? only : null;
}

export type RepairTarget = { kind: "found"; account: LinkedBankAccount } | { kind: "missing" } | { kind: "none" };

/** Tells a repair id whose account is gone from no repair id at all, so a stale route never starts a new link. */
export function repairTarget(accounts: readonly LinkedBankAccount[], repair: string | undefined): RepairTarget {
    if (repair === undefined) {
        return { kind: "none" };
    }
    const account = accounts.find((candidate) => candidate.id === repair);
    return account === undefined ? { kind: "missing" } : { account, kind: "found" };
}

/** A requested repair that came back unfixed fails even when the same link added other accounts. */
export function repairFailure(
    outcome: typeof FinishedLink.Type,
    repair: LinkedBankAccount["id"] | null
): "expired" | "unrepaired" | null {
    if (repair === null || outcome.kind !== "linked" || outcome.repaired) {
        return null;
    }
    return outcome.added.length === 0 ? "expired" : "unrepaired";
}
