import { ChartSpan } from "@/components/ui/chart-motion";
import { useNumberLocale } from "@/lib/exchange-locale";
import { wholePercentFormat } from "@/lib/percent-format";

/** The shared plan progress bar: a quiet ink fill over the app track. */
export function Progress({
    className = "",
    compact = false,
    label,
    share,
    tone = "bg-app-tint",
}: {
    className?: string;
    compact?: boolean;
    label: string;
    share: number;
    tone?: string;
}) {
    const clamped = Math.max(0, Math.min(1, share));
    const width = Math.round(clamped * 100);
    const percent = wholePercentFormat(useNumberLocale());
    return (
        <span className={`flex min-w-0 items-center gap-2.5 ${className}`}>
            <span
                aria-hidden
                className={`bg-app-fill flex min-w-0 flex-1 overflow-hidden rounded-full ${compact ? "h-1.5" : "h-2"}`}
            >
                <ChartSpan className={`block h-full rounded-full ${tone}`} value={width} />
            </span>
            <span
                className={
                    compact
                        ? "sr-only"
                        : "dash-figure text-muted-foreground text-app-caption w-8 shrink-0 text-end tabular-nums"
                }
            >
                <span className="sr-only">{label} </span>
                {percent(clamped)}
            </span>
        </span>
    );
}
