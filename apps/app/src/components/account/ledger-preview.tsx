import { SUGGESTED_CATEGORY_PRESETS } from "@outlayr/money/category-rules";
import { useState } from "react";
import type { CSSProperties } from "react";
import { useIntlayer } from "react-intlayer";

import { logoUrl } from "@/components/dashboard/accounts/identity-picker";
import { useDateFormat } from "@/components/dashboard/home/format";
import { usePresetLabel } from "@/components/dashboard/settings/categories/preset-label";
import { MerchantTile } from "@/components/ledger/tiles";
import { useDisplayFormat } from "@/lib/ledger-settings";

const BALANCE = 1214.6;
const CURRENCY = "USD";
const DAY_MS = 86_400_000;
const MONTH_LENGTH = 7;

type Stagger = CSSProperties & { "--i": number };

const stagger = (index: number): Stagger => ({ "--i": index });

const PRESET_COLOR = new Map(
    [...SUGGESTED_CATEGORY_PRESETS.expense, ...SUGGESTED_CATEGORY_PRESETS.income].map((preset) => [
        preset.name,
        preset.color,
    ])
);
const colorOf = (name: string) => PRESET_COLOR.get(name) ?? "var(--color-app-strong)";

const KPIS = [
    { key: "netWorth", previous: 23_568.15, tone: "text-app-worth", value: 24_180.55 },
    { key: "income", previous: 5980, tone: "text-app-income", value: 6240 },
    { key: "spent", previous: 3122.4, tone: "text-app-trace", value: 3410.2 },
    { key: "left", previous: 1048.35, tone: "text-app-kept", value: BALANCE },
] as const;

const ROWS = [
    {
        account: "Visa ·· 4821",
        amount: -186.77,
        category: "Groceries",
        daysAgo: 0,
        domain: "costco.com",
        merchant: "Costco",
    },
    { account: "Visa ·· 4821", amount: -14.6, category: "Transport", daysAgo: 0, domain: "uber.com", merchant: "Uber" },
    {
        account: "Amex ·· 1005",
        amount: -24,
        category: "Shopping",
        daysAgo: 1,
        domain: "amazon.com",
        merchant: "Amazon",
    },
    {
        account: "Visa ·· 4821",
        amount: -11,
        category: "Dining Out",
        daysAgo: 2,
        domain: "chipotle.com",
        merchant: "Chipotle",
    },
    {
        account: "Amex ·· 1005",
        amount: -15.49,
        category: "Subscriptions",
        daysAgo: 4,
        domain: "netflix.com",
        merchant: "Netflix",
    },
    {
        account: "Wise ·· 4402",
        amount: 2400,
        category: "Freelance",
        daysAgo: 6,
        domain: "stripe.com",
        merchant: "Stripe",
    },
] as const;

const dayAgo = (now: number, monthStart: number, days: number) =>
    new Date(Math.max(monthStart, now - days * DAY_MS)).toISOString().slice(0, 10);

const startOfMonth = (now: number) => {
    const date = new Date(now);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
};

const kpiCell = (index: number) =>
    ["py-3", index % 2 === 0 ? "pr-4" : "border-app-rule border-l pl-4", index < 2 ? "" : "border-app-rule border-t"]
        .filter((part) => part !== "")
        .join(" ");

export function LedgerPreview() {
    const copy = useIntlayer("sign-in");
    const { transactions } = useIntlayer("dashboard").nav;
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const presetLabel = usePresetLabel();
    const [now] = useState(() => Date.now());
    const monthKey = new Date(now).toISOString().slice(0, MONTH_LENGTH);
    const monthStart = startOfMonth(now);
    const kpis = [
        { label: copy.netWorth, ...KPIS[0] },
        { label: copy.income, ...KPIS[1] },
        { label: copy.spent, ...KPIS[2] },
        { label: copy.leftThisMonth, ...KPIS[3] },
    ];
    return (
        <div className="app-rise-in border-app-rule bg-background rounded-app-xl w-full border p-5">
            <div className="flex items-baseline gap-3">
                <p className="text-app-heading font-semibold" suppressHydrationWarning>
                    {date.month(monthKey)}
                </p>
                <span className="text-muted-foreground text-app-caption">{copy.example}</span>
            </div>
            <div className="border-app-rule mt-4 grid grid-cols-2 border-y">
                {kpis.map((cell, index) => (
                    <div className={kpiCell(index)} key={cell.key}>
                        <p className="text-muted-foreground text-app-caption">{cell.label}</p>
                        <p className={`dash-figure text-app-title mt-1 font-semibold ${cell.tone}`}>
                            {money(cell.value, CURRENCY)}
                        </p>
                        <p className="text-muted-foreground text-app-caption mt-0.5">
                            {copy.lastMonth} <span className="dash-figure">{money(cell.previous, CURRENCY)}</span>
                        </p>
                    </div>
                ))}
            </div>
            <p className="text-app-label mt-5 mb-1 font-medium">{transactions}</p>
            <div>
                {ROWS.map((row, index) => (
                    <div
                        className="app-row-in border-app-rule grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-3 border-b py-2.5 last:border-b-0"
                        key={row.domain}
                        style={stagger(index)}
                    >
                        <MerchantTile imageUrl={logoUrl(row.domain)} name={row.merchant} size="logo" />
                        <span className="min-w-0">
                            <span className="text-app-body block truncate font-medium">{row.merchant}</span>
                            <span className="text-muted-foreground text-app-caption flex min-w-0 flex-wrap items-center gap-x-1.5">
                                <span
                                    aria-hidden
                                    className="size-1.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: colorOf(row.category) }}
                                />
                                <span className="min-w-0 flex-1 wrap-anywhere">{presetLabel(row.category)}</span>
                                <span className="basis-full">{row.account}</span>
                            </span>
                        </span>
                        {/* Server and browser clocks can sit on different UTC days. */}
                        <span className="dash-figure text-muted-foreground text-app-caption" suppressHydrationWarning>
                            {date.day(dayAgo(now, monthStart, row.daysAgo))}
                        </span>
                        <span
                            className={`dash-figure text-app-body text-right font-medium whitespace-nowrap ${row.amount > 0 ? "text-app-income" : "text-app-spend"}`}
                        >
                            {money(row.amount, CURRENCY, row.amount > 0 ? "always" : "auto")}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}
