import type { SiteLocale } from "@outlayr/shared/i18n";
import { LogoMark } from "@outlayr/shared/logo-mark";
import type { ReactNode } from "react";

import { formatMoney } from "@/components/app-ui/budgets-data";
import { AppFragment, DemoCastContext, SCREEN } from "@/components/app-ui/canvas";
import { plateCast } from "@/components/app-ui/cast";
import { DEMO_NOW, ledgerFor } from "@/components/app-ui/ledger";
import type { DaySection, DemoRow, Ledger } from "@/components/app-ui/ledger";
import { DayList } from "@/components/app-ui/list";
import { logLabel } from "@/components/app-ui/log";
import { LocalizedLink } from "@/components/localized-link";
import { StoreBadges } from "@/components/store-badges";
import { useCopy, useLocale } from "@/lib/copy";
import { CONTAINER } from "@/lib/layout";

import "@/components/home/landing.css";

const LOG_CROP_HEIGHT = 224;
const SECTION_DAYS = 7;

function headlineExpense(ledger: Ledger, sections: readonly DaySection[]): DemoRow {
    const visible = sections.flatMap((section) => section.rows);
    const preferred = ledger.row("fashion");
    const expense =
        visible.find((row) => row.id === preferred?.id && !row.income) ?? visible.find((row) => !row.income);
    if (!expense) {
        throw new Error("The landing ledger has no visible expense row.");
    }
    return expense;
}

function Accent({ children }: { children: ReactNode }) {
    return <span className="text-tint decoration-tint underline decoration-2 underline-offset-4">{children}</span>;
}

function LogCrop({
    locale,
    ledger,
    sections,
}: {
    locale: SiteLocale;
    ledger: Ledger;
    sections: readonly DaySection[];
}) {
    return (
        <AppFragment
            className="bg-background overflow-hidden rounded-3xl"
            fit
            height={LOG_CROP_HEIGHT}
            label={logLabel(ledger, locale)}
            locale={locale}
            theme="light"
            width={SCREEN.width}
        >
            <div className="bg-background absolute inset-0" style={{ paddingInline: 20, paddingTop: 4 }}>
                <DayList now={DEMO_NOW} sections={sections} />
            </div>
        </AppFragment>
    );
}

export function GetPage({ platform, search }: { platform: "android" | "ios" | null; search: string }) {
    const copy = useCopy("get");
    const { consent, home } = useCopy("site");
    const { locale } = useLocale();
    const cast = plateCast(locale);
    const ledger = ledgerFor(cast);
    const sections = ledger.daySections(DEMO_NOW, SECTION_DAYS);
    const expense = headlineExpense(ledger, sections);
    const headline = copy.headline({
        amount: (
            <Accent>{formatMoney(expense.amount, expense.currency, locale, !Number.isInteger(expense.amount))}</Accent>
        ),
        card: <Accent>{copy.card}</Accent>,
        merchant: <Accent>{expense.note}</Accent>,
    });

    return (
        <DemoCastContext value={cast}>
            <main
                className={`ld-page ${CONTAINER} pt-6 pb-12 md:flex md:min-h-dvh md:flex-col md:pt-10 md:pb-16`}
                id="main"
            >
                <LocalizedLink
                    aria-label={home}
                    className="inline-flex w-fit items-center gap-2 text-xl font-semibold tracking-tight"
                    to="/"
                >
                    <LogoMark className="h-7 w-7" />
                    outlayr
                </LocalizedLink>
                <div className="mx-auto mt-8 grid w-full max-w-5xl gap-10 md:mt-0 md:flex-1 md:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] md:content-center md:items-center md:gap-16">
                    <div className="max-w-[680px]">
                        <p className="text-muted mb-4 font-mono text-xs md:text-sm">{copy.line}</p>
                        <h1 className="ld-h2 text-foreground !leading-[1.09]">{headline}</h1>
                        <p className="text-muted mt-5 text-base leading-normal md:text-lg">{copy.body}</p>
                        <div className="mt-6 md:mt-8">
                            <StoreBadges placement="ad" platform={platform ?? undefined} search={search} size="lg" />
                        </div>
                    </div>
                    <div className="mx-auto w-full max-w-[402px] md:mx-0">
                        <LogCrop ledger={ledger} locale={locale} sections={sections} />
                    </div>
                </div>
                <LocalizedLink
                    className="text-muted hover:text-foreground fluid mt-10 inline-block w-fit text-xs underline underline-offset-4"
                    to="/privacy"
                >
                    {consent.privacy}
                </LocalizedLink>
            </main>
        </DemoCastContext>
    );
}
