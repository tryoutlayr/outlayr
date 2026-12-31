import { useQuery } from "@tanstack/react-query";
import { useIntlayer } from "react-intlayer";

import { Meter } from "@/components/dashboard/accounts/parts";
import { capOf, countOf, usageRowOf } from "@/components/dashboard/settings/plan-reason";
import { planCounts } from "@/components/dashboard/settings/plan-usage";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { limitsQuery } from "@/lib/account-state";
import { useLedgerBooks } from "@/lib/ledger-db";
import type { PaywallTrigger } from "@/lib/paywall-trigger";

import { BuyPanel } from "./buy-panel";
import { RefusedStatus } from "./cap-copy";

function useCapTitle(trigger: PaywallTrigger) {
    const { use, pro } = useIntlayer("plan");
    const profiles = useIntlayer("profiles");
    const row = usageRowOf(trigger);
    if (row !== null) {
        return use[row];
    }
    return trigger === "profiles" ? profiles.title : pro;
}

/** A refused push: the write rolled back, so the cap and the way past it sit over the page it came from. */
export function RefusedPaywall({ onClose, trigger }: { onClose: () => void; trigger: PaywallTrigger }) {
    const copy = useIntlayer("paywall");
    const books = useLedgerBooks();
    const counts = planCounts(books, useQuery(limitsQuery).data);
    const cap = capOf(trigger);
    const count = countOf(trigger, counts);
    const title = useCapTitle(trigger);
    return (
        <Dialog
            onOpenChange={(next) => {
                if (!next) {
                    onClose();
                }
            }}
            open
        >
            <DialogContent variant="inset" size="md">
                <DialogHeader>
                    <DialogTitle className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        {title}
                        {cap === null || count === null ? null : (
                            <span className="text-app-muted text-app-label shrink-0 font-mono font-normal whitespace-nowrap tabular-nums">
                                {count} / {cap}
                            </span>
                        )}
                    </DialogTitle>
                </DialogHeader>
                <DialogBody>
                    {cap === null || count === null ? null : (
                        <Meter
                            label={title.value}
                            max={cap}
                            value={Math.min(count, cap)}
                            valueText={copy.capUsed({ cap: String(cap), count: String(count) }).value}
                        />
                    )}
                    <RefusedStatus trigger={trigger} />
                    <BuyPanel onRestored={onClose} />
                </DialogBody>
                <DialogFooter>
                    <Button onClick={onClose} variant="secondary">
                        {copy.notNow}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
