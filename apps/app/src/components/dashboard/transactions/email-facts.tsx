import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { MerchantTile } from "@/components/ledger/tiles";
import { bankDomain } from "@/lib/bank-emails";
import type { EmailSource } from "@/lib/email-questions";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { logoUrl } from "@/lib/photo-src";

import { timeOfDay } from "../home/format";
import { useEmailSources } from "./use-email-questions";

export function BankLogo({ bank, size = "md" }: { bank: string; size?: "logo" | "md" }) {
    const domain = bankDomain(bank);
    return <MerchantTile imageUrl={domain ? logoUrl(domain) : undefined} name={bank} size={size} />;
}

export function QuestionMeta({ bank, held }: { bank: string; held: boolean }) {
    const words = useIntlayer("dashboard-email-review");
    return (
        <span className="min-w-0 truncate">
            {bank} · <span className="text-app-warn">{held ? words.needsDetails : words.chooseType}</span>
        </span>
    );
}

function Fact({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label border-border flex min-h-9 items-center justify-between gap-3 border-b">
            <span className="text-muted-foreground">{label}</span>
            <span className="min-w-0 text-end wrap-anywhere">{children}</span>
        </div>
    );
}

export function SourceRow({ bank, children, date }: { bank: string; children?: ReactNode; date: number }) {
    const { ledger } = useDashboard();
    const { clockTime } = useDisplayFormat();
    return (
        <div className="border-border flex min-h-13 items-center gap-3 border-b py-2 last:border-b-0">
            <BankLogo bank={bank} />
            <span className="min-w-0 flex-1">
                <span className="text-app-body block font-medium wrap-anywhere">{bank}</span>
                {children ? <span className="text-app-label text-muted-foreground block">{children}</span> : null}
            </span>
            <span className="text-muted-foreground text-app-label shrink-0 font-mono tabular-nums">
                {clockTime(timeOfDay(date, ledger.offsetAt(date)))}
            </span>
        </div>
    );
}

const Trust = ({ trust }: { trust: EmailSource["trust"] }) => {
    const words = useIntlayer("dashboard-email-review");
    return trust === "verified" ? (
        words.verified
    ) : (
        <>
            {words.byHand} · {words.unverified}
        </>
    );
};

/** Only the newest emails are known, so an older entry simply has none of this. */
export function EntryEmail({ entryId }: { entryId: string }) {
    const words = useIntlayer("dashboard-email-review");
    const source = useEmailSources().find((each) => each.entryId === entryId && each.transferId === null);
    if (!source) {
        return null;
    }
    return (
        <div className="mt-5 flex flex-col">
            <Fact label={words.payment}>{source.card ? words.byCard : words.byTransfer}</Fact>
            {source.reference === null ? null : (
                <Fact label={words.reference}>
                    <span className="font-mono tabular-nums">{source.reference}</span>
                </Fact>
            )}
            <SourceRow bank={source.bank} date={source.date}>
                <Trust trust={source.trust} />
            </SourceRow>
        </div>
    );
}

export function TransferEmails({ transferId }: { transferId: string }) {
    const words = useIntlayer("dashboard-email-review");
    const sources = useEmailSources()
        .filter((each) => each.transferId === transferId)
        .toReversed();
    return sources.length === 0 ? null : (
        <section className="mt-5">
            <h3 className="text-app-title pb-1 font-semibold">{words.matched}</h3>
            {sources.map(({ bank, date, id, trust }) => (
                <SourceRow bank={bank} date={date} key={id}>
                    <Trust trust={trust} />
                </SourceRow>
            ))}
        </section>
    );
}
