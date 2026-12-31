import CheckmarkCircle02Icon from "@hugeicons/core-free-icons/CheckmarkCircle02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { currencyDisplayFor } from "@outlayr/money/currency";
import { readConsent, subscribeConsent } from "@outlayr/shared/analytics";
import { useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";

import { Frame, HEADLINE, QUIET, focusOnMount } from "./chrome";
import { HeardFromRows, sendHeardFrom } from "./heard-from";
import type { HeardFrom } from "./heard-from";
import { LedgerBand, LedgerPanel } from "./ledger-panel";
import type { LedgerDraft, ReminderAnswer } from "./ledger-panel";

function Fact({ figure = true, label, value }: { figure?: boolean; label: ReactNode; value: ReactNode }) {
    return (
        <div className="border-app-rule flex min-h-10 items-center justify-between gap-3 border-t py-2 first:border-t-0">
            <dt className="text-app-label text-muted-foreground">{label}</dt>
            <dd className={figure ? "dash-figure" : undefined}>{value}</dd>
        </div>
    );
}

export function Done({
    asksSource,
    begun,
    currency,
    draft,
    onOpen,
    reminder,
    reminderMinute,
}: {
    asksSource: boolean;
    begun: string;
    currency: string;
    draft: LedgerDraft | null;
    onOpen: () => void;
    reminder: string | null;
    reminderMinute: ReminderAnswer;
}) {
    const { done } = useIntlayer("dashboard-onboarding");
    const consent = useSyncExternalStore(subscribeConsent, readConsent, () => null);
    const [heardFrom, setHeardFrom] = useState<HeardFrom | null>(null);
    const open = () => {
        if (heardFrom) {
            sendHeardFrom(heardFrom);
        }
        onOpen();
    };
    return (
        <Frame
            current="done"
            band={<LedgerBand currency={currency} draft={draft} step="done" />}
            footer={
                <div className="flex flex-col gap-2">
                    <Button className="w-full" look="panel" onClick={open} ref={focusOnMount} size="lg">
                        {done.open}
                    </Button>
                    <p className={QUIET}>{done.footer}</p>
                </div>
            }
            panel={<LedgerPanel currency={currency} draft={draft} reminder={reminderMinute} step="done" />}
        >
            <div className="text-app-income app-rise-in mb-3">
                <HugeiconsIcon icon={CheckmarkCircle02Icon} size={28} strokeWidth={1.8} />
            </div>
            <h1 className={`mb-6 ${HEADLINE}`}>{done.title}</h1>
            <dl className="border-app-ink border-t">
                <Fact label={done.begun} value={begun} />
                <Fact label={done.keptIn} value={`${currency} · ${currencyDisplayFor(currency).name}`} />
                <Fact figure={reminder !== null} label={done.writtenAt} value={reminder ?? done.noReminder} />
                {asksSource && consent === "granted" ? (
                    <HeardFromRows onChange={setHeardFrom} value={heardFrom} />
                ) : null}
            </dl>
        </Frame>
    );
}
