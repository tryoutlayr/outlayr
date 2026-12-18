import { useMirror } from "@outlayr/shared/lifecycle";
import { useHotkeys } from "@tanstack/react-hotkeys";

import { useDashboard } from "@/components/dashboard/shell/dashboard";

import { Calendar } from "./calendar";
import { calendarOf } from "./days";
import { EmptyOverview } from "./empty";
import { EvidenceInspector } from "./evidence";
import { defaultDayOf, headlineOf } from "./headline";
import { Lead } from "./lead";
import { LegendAndFooter } from "./legend";

const STYLES = `
@media (prefers-reduced-motion: no-preference) {
  [data-daybook="lead"] {
    animation: daybook-rise var(--duration-app-press) var(--ease-app-dissolve) both;
  }
  [data-daybook="cell"] {
    animation: daybook-rise var(--duration-app-dissolve) var(--ease-app-dissolve) both;
    transition:
      background-color var(--duration-app-press) var(--ease-app-dissolve),
      box-shadow var(--duration-app-press) var(--ease-app-dissolve);
  }
  [data-daybook="evidence"] {
    animation: daybook-evidence-in var(--duration-app-dissolve) var(--ease-app-dissolve) both;
  }
}
@keyframes daybook-rise {
  from {
    opacity: 0;
    transform: translateY(3px);
  }
}
@keyframes daybook-evidence-in {
  from {
    opacity: 0;
    transform: translateX(16px);
  }
}
@media (max-width: 767px) and (prefers-reduced-motion: no-preference) {
  [data-daybook="evidence"] {
    animation-name: daybook-evidence-up;
  }
}
@keyframes daybook-evidence-up {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
}
`;

function Daybook({ finding, setFinding }: { finding: string | null; setFinding?: (id: string | null) => void }) {
    const { filters, ledger } = useDashboard();
    const scope = { accounts: filters.accounts };
    const book = calendarOf(ledger, filters.span, scope);
    const fact = headlineOf(ledger, book, scope);
    const valid =
        finding !== null &&
        (book.kind === "year"
            ? book.months.some((month) => month.key === finding && !month.future)
            : book.days.some((day) => day.day === finding && !day.future));
    const selected = valid ? finding : null;
    const summary = selected ?? defaultDayOf(book, fact, ledger.today);
    const close = () => setFinding?.(null);
    useHotkeys([{ callback: close, hotkey: "Escape", options: { ignoreInputs: true } }], {
        ignoreDefaultPrevented: true,
    });
    useMirror([finding, selected, setFinding], () => {
        if (finding !== null && selected === null) {
            setFinding?.(null);
        }
    });
    if (book.entryCount === 0 && book.incomeCount === 0) {
        return <EmptyOverview mode="period" />;
    }
    const select = (key: string) => setFinding?.(key);
    return (
        <div className="flex min-w-0 items-start gap-4">
            <div className="@container min-w-0 flex-1">
                <Lead book={book} scope={scope} />
                <Calendar
                    book={book}
                    key={`${book.kind}:${book.period.key}`}
                    onSelect={select}
                    selected={selected}
                    summary={summary}
                />
                <LegendAndFooter book={book} />
            </div>
            <EvidenceInspector book={book} onClose={close} selected={selected} />
        </div>
    );
}

interface OverviewScreenProps {
    finding?: string | null;
    setFinding?: (id: string | null) => void;
}

export function OverviewScreen({ finding = null, setFinding }: OverviewScreenProps) {
    const { ledger } = useDashboard();
    return (
        <>
            <style>{STYLES}</style>
            {ledger.rows.length === 0 ? (
                <EmptyOverview mode="first" />
            ) : (
                <Daybook finding={finding} setFinding={setFinding} />
            )}
        </>
    );
}
