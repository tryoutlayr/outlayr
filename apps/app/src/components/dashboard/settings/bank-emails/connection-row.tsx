import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Mail01Icon from "@hugeicons/core-free-icons/Mail01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Skeleton } from "@/components/ui/skeleton";
import { bankEmailQuery } from "@/lib/account-state";
import { GUIDE_KEY, hasEntry, readGuide } from "@/lib/bank-emails";
import { useMetaValue } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { SettingsSection } from "../parts";
import { seenSenders, useRecentEmails, useSenders } from "./emails";
import { PAGE, useWhen } from "./parts";

function useRowState(): { action: ReactNode; hint: ReactNode } | null {
    const { making, row } = useIntlayer("dashboard-bank-emails");
    const setup = useQuery(bankEmailQuery).data;
    const recent = useRecentEmails();
    const senders = useSenders();
    const guide = readGuide(useMetaValue(GUIDE_KEY));
    const when = useWhen();
    if (setup === undefined) {
        return null;
    }
    switch (setup.kind) {
        case "unavailable":
        case "notPro": {
            return { action: row.seePro, hint: row.hint };
        }
        case "off": {
            return { action: row.setUp, hint: row.hint };
        }
        case "creating":
        case "full":
        case "late": {
            return { action: row.manage, hint: making[setup.kind] };
        }
        case "on": {
            if (setup.paused !== null) {
                return { action: row.manage, hint: row.paused };
            }
            if (senders.some(({ status }) => status === "waiting")) {
                return { action: row.manage, hint: row.newSender };
            }
            if (guide !== null) {
                return { action: row.resume, hint: row.hint };
            }
            const last = recent.find(hasEntry);
            if (last === undefined) {
                return { action: row.manage, hint: setup.firstEmailAt === null ? row.waiting : row.hint };
            }
            const count = seenSenders(recent, senders).length;
            const latest = row.lastEntry({ when: when(last.receivedAt) });
            return {
                action: row.manage,
                hint:
                    count === 0 ? (
                        latest
                    ) : (
                        <>
                            {count === 1 ? row.oneSender : row.senders({ count })} · {latest}
                        </>
                    ),
            };
        }
        default: {
            return setup satisfies never;
        }
    }
}

export function BankEmailSection() {
    const { row } = useIntlayer("dashboard-bank-emails");
    const query = useQuery(bankEmailQuery);
    const state = useRowState();
    if (query.data?.kind === "unavailable" || (query.data === undefined && query.isError)) {
        return null;
    }
    return (
        <SettingsSection field="connections.bankEmails" title={row.section}>
            <Link
                className="hover:bg-app-hover focus-visible:ring-app-tint/25 rounded-app-sm -mx-2 flex min-h-11 min-w-0 items-center gap-3 px-2 py-3 text-left outline-none focus-visible:ring-2"
                to={PAGE}
                viewTransition={viewTransition("push-left")}
            >
                <span className="bg-app-fill text-app-muted rounded-app-sm grid size-7 shrink-0 place-items-center">
                    <HugeiconsIcon icon={Mail01Icon} size={15} />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="text-app-body block font-medium">{row.title}</span>
                    <span className="text-app-muted text-app-label block leading-[1.45]">
                        {state ? state.hint : <Skeleton className="my-0.5 h-3.5 w-40" />}
                    </span>
                </span>
                <span className="text-app-label shrink-0 font-medium">{state?.action}</span>
                <HugeiconsIcon className="text-app-muted size-4.5 shrink-0" icon={ArrowRight01Icon} />
            </Link>
        </SettingsSection>
    );
}
