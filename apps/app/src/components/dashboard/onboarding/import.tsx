import ArrowLeft02Icon from "@hugeicons/core-free-icons/ArrowLeft02Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import DollarCircleIcon from "@hugeicons/core-free-icons/DollarCircleIcon";
import File01Icon from "@hugeicons/core-free-icons/File01Icon";
import Notion01Icon from "@hugeicons/core-free-icons/Notion01Icon";
import Pdf01Icon from "@hugeicons/core-free-icons/Pdf01Icon";
import Upload04Icon from "@hugeicons/core-free-icons/Upload04Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { PhoneButton } from "@/components/dashboard/home/setup";
import { SuggestDialog } from "@/components/dashboard/settings/about/suggest";
import { Button } from "@/components/ui/button";
import { FrameRow, FrameRowButton } from "@/components/ui/frame";
import { useLedgerSettings } from "@/lib/ledger-settings";

import { Frame, HEADLINE, QUIET, Tile } from "./chrome";
import { LedgerPanel } from "./ledger-panel";

const SOURCE = "border-app-rule min-h-14 gap-3 border-b px-1";

function Source({
    hint,
    icon,
    onOpen,
    title,
    waits,
}: {
    hint: ReactNode;
    icon: IconSvgElement;
    onOpen?: () => void;
    title: ReactNode;
    waits?: "phone";
}) {
    const { phoneHint } = useIntlayer("dashboard-home").setup;
    const inside = (
        <>
            <Tile>
                <HugeiconsIcon icon={icon} size={14} />
            </Tile>
            <span className="min-w-0 flex-1">
                <span className="block font-medium">{title}</span>
                <span className={`block ${QUIET}`}>{hint}</span>
            </span>
        </>
    );
    const chevron = <HugeiconsIcon className="text-muted-foreground" icon={ArrowRight01Icon} size={17} />;
    if (onOpen) {
        return (
            <FrameRowButton className={SOURCE} onClick={onOpen}>
                {inside}
                {chevron}
            </FrameRowButton>
        );
    }
    if (waits) {
        return (
            <FrameRow className={SOURCE} title={phoneHint.value}>
                {inside}
                <span className="sr-only">{phoneHint}</span>
                {chevron}
            </FrameRow>
        );
    }
    return <FrameRow className={SOURCE}>{inside}</FrameRow>;
}

function SourceGroup({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <section className="mt-6 first:mt-0">
            <h2 className="text-app-label font-medium">{label}</h2>
            <div className="border-app-rule mt-2 border-t">{children}</div>
        </section>
    );
}

export function ImportSources({ onMoneyManager, onSkip }: { onMoneyManager: () => void; onSkip: () => void }) {
    const { sources } = useIntlayer("dashboard-onboarding");
    const { currency } = useLedgerSettings();
    const [suggesting, setSuggesting] = useState(false);
    return (
        <Frame
            current="import"
            footer={
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <p className={`mr-auto ${QUIET}`}>{sources.privacy}</p>
                    <Button look="panel" onClick={() => setSuggesting(true)} size="sm" variant="ghost">
                        {sources.tellUs}
                    </Button>
                    <Button look="panel" onClick={onSkip} size="lg" variant="outline">
                        {sources.skip}
                    </Button>
                </div>
            }
            panel={<LedgerPanel currency={currency} draft={null} reminder="unset" step="welcome" />}
        >
            <h1 className={`mb-6 ${HEADLINE}`}>{sources.title}</h1>
            <SourceGroup label={sources.fromApp}>
                <Source
                    hint={sources.moneyManagerHint}
                    icon={DollarCircleIcon}
                    onOpen={onMoneyManager}
                    title="Money Manager"
                />
                <Source hint={sources.notionHint} icon={Notion01Icon} title="Notion" waits="phone" />
            </SourceGroup>
            <SourceGroup label={sources.fromFile}>
                <Source hint={sources.csvHint} icon={File01Icon} title={sources.csv} waits="phone" />
                <Source hint={sources.pdfHint} icon={Pdf01Icon} title={sources.pdf} />
            </SourceGroup>
            {/* Onboarding guards the app routes, so "Yes, show me" would land back here. */}
            <SuggestDialog answerKnown={false} onClose={() => setSuggesting(false)} open={suggesting} />
        </Frame>
    );
}

export function MoneyManagerSteps({ onBack }: { onBack: () => void }) {
    const { back, moneyManager } = useIntlayer("dashboard-onboarding");
    const { currency } = useLedgerSettings();
    const steps = [moneyManager.one, moneyManager.two, moneyManager.three];
    return (
        <Frame
            current="money-manager"
            footer={
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                    <span className={`mr-auto ${QUIET}`}>{moneyManager.fileHint}</span>
                    <Button look="panel" onClick={onBack} size="lg" variant="ghost">
                        <HugeiconsIcon icon={ArrowLeft02Icon} />
                        {back}
                    </Button>
                    <PhoneButton>
                        <HugeiconsIcon icon={Upload04Icon} />
                        {moneyManager.choose}
                    </PhoneButton>
                </div>
            }
            panel={<LedgerPanel currency={currency} draft={null} reminder="unset" step="welcome" />}
        >
            <h1 className={`mb-6 ${HEADLINE}`}>{moneyManager.title}</h1>
            <ol className="border-app-rule border-t">
                {steps.map((step, index) => (
                    <li className="border-app-rule flex min-h-11 items-center gap-4 border-b py-2.5" key={step.value}>
                        <span className={`dash-figure w-4 shrink-0 font-medium ${QUIET}`}>{index + 1}</span>
                        {step}
                    </li>
                ))}
            </ol>
        </Frame>
    );
}
