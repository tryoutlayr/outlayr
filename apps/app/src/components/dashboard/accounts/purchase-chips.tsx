import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { installmentAppsIn, installmentRegion } from "@outlayr/money/institution-map";
import type { InstallmentApp } from "@outlayr/money/institution-map";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { FieldError } from "@/components/ui/field";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectSeparator,
    SelectTrigger,
} from "@/components/ui/select";
import type { LedgerBooks } from "@/lib/ledger-books";
import { cn } from "@/lib/utils";

const OTHER_APP = "other";

const CHIP =
    "text-app-body text-app-ink w-auto max-w-full min-w-0 gap-1.5 rounded-app-sm border-0 bg-transparent px-0 font-medium shadow-none hover:bg-transparent focus-visible:ring-2 [&_svg]:size-3.5";
const CHIP_BAD =
    "text-app-body text-app-ink w-auto max-w-full min-w-0 gap-1.5 rounded-app-sm border border-app-warn bg-app-input px-2 font-medium shadow-none ring-3 ring-app-warn/20 focus-visible:ring-app-warn/20 [&_svg]:size-3.5";

function browserRegion() {
    try {
        return installmentRegion(new Intl.Locale(navigator.language).region);
    } catch {
        return null;
    }
}

function CategoryDot({ color }: { color: string | null | undefined }) {
    return <i className="size-1.5 flex-none rounded-full" style={{ background: color ?? undefined }} />;
}

function NoCardsSelect({
    error,
    onAdd,
    onOther,
}: {
    error: boolean;
    onAdd: (app: InstallmentApp) => void;
    onOther: () => void;
}) {
    const { purchase } = useIntlayer("dashboard-accounts");
    const copy = useIntlayer("dashboard-purchase");
    const { locale } = useLocale();
    const region = browserRegion();
    const apps = installmentAppsIn(region);
    const regionName = region && new Intl.DisplayNames([locale], { style: "short", type: "region" }).of(region);
    return (
        <Select
            onValueChange={(next) => {
                const app = apps.find((each) => each.id === next);
                if (app) {
                    onAdd(app);
                } else if (next === OTHER_APP) {
                    onOther();
                }
            }}
            value={null}
        >
            <SelectTrigger
                aria-invalid={error || undefined}
                aria-label={purchase.account.value}
                className={cn(error ? CHIP_BAD : CHIP)}
            >
                <HugeiconsIcon className="text-app-muted" icon={CreditCardIcon} size={14} strokeWidth={1.6} />
                <span className="text-app-muted min-w-0 truncate">{purchase.account}</span>
            </SelectTrigger>
            <SelectContent>
                {apps.length > 0 ? (
                    <SelectGroup>
                        <SelectLabel>{copy.appsIn({ region: regionName ?? "" })}</SelectLabel>
                        {apps.map((app) => (
                            <SelectItem key={app.id} value={app.id}>
                                <span className="min-w-0 flex-1 truncate">{app.label}</span>
                                <span className="text-app-label text-app-tint pe-4 font-medium">{purchase.add}</span>
                            </SelectItem>
                        ))}
                    </SelectGroup>
                ) : null}
                {apps.length > 0 ? <SelectSeparator /> : null}
                <SelectItem value={OTHER_APP}>{purchase.other}</SelectItem>
            </SelectContent>
        </Select>
    );
}

export function AccountChip({
    cards,
    error,
    onAdd,
    onOther,
    onPick,
    value,
}: {
    cards: readonly LedgerBooks["accounts"][number][];
    error: boolean;
    onAdd: (app: InstallmentApp) => void;
    onOther: () => void;
    onPick: (id: string | null) => void;
    value: string | null;
}) {
    const { purchase } = useIntlayer("dashboard-accounts");
    const chosen = cards.find((row) => row.localId === value);
    return (
        <div className="flex min-w-0 flex-col gap-1">
            {cards.length === 0 ? (
                <NoCardsSelect error={error} onAdd={onAdd} onOther={onOther} />
            ) : (
                <Select
                    items={cards.map((row) => ({ label: row.name, value: row.localId }))}
                    onValueChange={(next) => {
                        if (next !== null) {
                            onPick(next);
                        }
                    }}
                    value={value}
                >
                    <SelectTrigger
                        aria-invalid={error || undefined}
                        aria-label={purchase.account.value}
                        className={cn(error ? CHIP_BAD : CHIP)}
                    >
                        <HugeiconsIcon className="text-app-muted" icon={CreditCardIcon} size={14} strokeWidth={1.6} />
                        <span className={cn("min-w-0 truncate", chosen ? undefined : "text-app-muted")}>
                            {chosen?.name ?? purchase.account}
                        </span>
                    </SelectTrigger>
                    <SelectContent align="start">
                        {cards.map((row) => (
                            <SelectItem key={row.localId} value={row.localId}>
                                <span className="min-w-0 flex-1 truncate">{row.name}</span>
                                <span className="text-app-caption text-app-muted pe-4 font-mono">{row.currency}</span>
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            )}
            {error ? <FieldError>{purchase.accountRequired}</FieldError> : null}
        </div>
    );
}

export function CategoryChip({ onPick, value }: { onPick: (id: string | null) => void; value: string | null }) {
    const { ledger } = useDashboard();
    const { purchase } = useIntlayer("dashboard-accounts");
    const categories = ledger.books.categories
        .filter((row) => row.deletedAt === null && !row.income && row.parentId === null)
        .toSorted((a, b) => a.sortOrder - b.sortOrder);
    const chosen = categories.find((row) => row.localId === value);
    return (
        <Select
            items={categories.map((row) => ({ label: row.name, value: row.localId }))}
            onValueChange={(next) => {
                if (next !== null) {
                    onPick(next);
                }
            }}
            value={value}
        >
            <SelectTrigger aria-label={purchase.category.value} className={CHIP}>
                {chosen ? <CategoryDot color={chosen.color} /> : null}
                <span className={cn("min-w-0 truncate", chosen ? undefined : "text-app-muted")}>
                    {chosen?.name ?? purchase.category}
                </span>
            </SelectTrigger>
            <SelectContent align="end">
                {categories.map((row) => (
                    <SelectItem key={row.localId} value={row.localId}>
                        <CategoryDot color={row.color} />
                        <span className="min-w-0 flex-1 truncate">{row.name}</span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
