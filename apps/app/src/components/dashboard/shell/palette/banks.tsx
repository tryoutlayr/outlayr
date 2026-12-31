import BankIcon from "@hugeicons/core-free-icons/BankIcon";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { useIntlayer } from "react-intlayer";

import { useCatchAllLabel } from "@/components/dashboard/settings/banks";
import { bankOverviewQuery, bankSearchQuery } from "@/lib/account-state";
import { BANKING_PROVIDERS, BANKING_READY } from "@/lib/banking-providers";
import { INITIAL_SYNC, readSync, subscribeSync } from "@/lib/sync-status";

import { RetryMark } from "./jobs";
import { PaletteList, rowIcon } from "./list";
import type { PaletteRow } from "./list";
import { usePalette } from "./pages";

/** What the page shows with no bank to pick: the search is on its way, or it failed and its row tries again. */
function Unanswered({ onRetry }: { onRetry: (() => void) | null }) {
    const copy = useIntlayer("dashboard-palette");
    const rows: PaletteRow[] =
        onRetry === null
            ? []
            : [
                  {
                      aside: <RetryMark>{copy.verbs.retry}</RetryMark>,
                      icon: rowIcon(BankIcon),
                      label: copy.banksFailed.value,
                      run: onRetry,
                      value: "banks-retry",
                      verb: "retry",
                  },
              ];
    return (
        <PaletteList
            empty={null}
            groups={[
                {
                    heading: copy.institutions,
                    key: "institutions",
                    note: onRetry === null ? copy.searchingBanks : null,
                    rows,
                },
            ]}
            status={(onRetry === null ? copy.searchingBanks : copy.banksFailed).value}
        />
    );
}

// A search holds while the connection is down, so without this it would say "searching" for good.
const useOffline = () => useSyncExternalStore(subscribeSync, readSync, () => INITIAL_SYNC).status === "failed";

function BankResults() {
    const { close, connectBank, query } = usePalette();
    const copy = useIntlayer("dashboard-palette");
    const labelOf = useCatchAllLabel();
    const offline = useOffline();
    // The privacy policy sends only the phone's region with a bank search, so the web sends none.
    const found = useQuery({
        ...bankSearchQuery(query.trim(), null, BANKING_PROVIDERS),
        placeholderData: keepPreviousData,
    });
    const waiting = found.isPending || found.isPlaceholderData;
    if (found.isError || (waiting && offline)) {
        return (
            <Unanswered
                onRetry={() => {
                    void found.refetch();
                }}
            />
        );
    }
    if (found.data === undefined) {
        return <Unanswered onRetry={null} />;
    }
    const known = query.trim() === "" || waiting || found.data.some((bank) => !bank.catchAll);
    const rows = (known ? found.data : []).map((bank): PaletteRow => {
        const { description, label } = labelOf(bank);
        return {
            detail: description,
            held: waiting,
            icon: bank.logo ? (
                <img alt="" className="rounded-app-xs size-4.5 shrink-0" loading="lazy" src={bank.logo} />
            ) : (
                rowIcon(BankIcon)
            ),
            label,
            run: () => {
                close();
                connectBank(bank);
            },
            value: bank.id,
            verb: "choose",
        };
    });
    const line = waiting ? copy.searchingBanks.value : copy.results({ count: rows.length }).value;
    if (rows.length === 0 && !waiting) {
        return <PaletteList groups={[]} status="" />;
    }
    return (
        <PaletteList
            empty={null}
            groups={[{ heading: copy.institutions, key: "institutions", note: line, rows }]}
            status={line}
        />
    );
}

/** Searches the banks that can be linked. The one picked goes on to the consent of the Banks settings. */
export function BanksPage() {
    const banks = useIntlayer("dashboard-banks");
    const overview = useQuery(bankOverviewQuery);
    const offline = useOffline();
    if (BANKING_READY && overview.data?.access === "allowed") {
        // Its own component: Convex sends a query that only `enabled` holds back, and with it what was typed.
        return <BankResults />;
    }
    if (BANKING_READY && (overview.isError || (overview.isPending && offline))) {
        return (
            <Unanswered
                onRetry={() => {
                    void overview.refetch();
                }}
            />
        );
    }
    if (BANKING_READY && overview.isPending) {
        return <Unanswered onRetry={null} />;
    }
    return (
        <PaletteList
            empty={
                <>
                    <span className="text-app-label text-foreground font-semibold">{banks.noAccessTitle}</span>
                    <span className="text-app-caption text-muted-foreground">{banks.works}</span>
                </>
            }
            groups={[]}
        />
    );
}
