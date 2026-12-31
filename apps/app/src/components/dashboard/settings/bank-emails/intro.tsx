import Mail01Icon from "@hugeicons/core-free-icons/Mail01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { api } from "@outlayr/backend/convex/_generated/api";
import { AI_CONSENT_VERSION } from "@outlayr/money/contract";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { SiteLink } from "@/components/site-link";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { convexClient } from "@/lib/convex";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { switchToProfile } from "@/lib/profile-switch";
import { settleJob } from "@/lib/settle";

import { Foot, GetHelp, Lead, ListRow, Logo, Numbered, PAGE, Part, Say, SideTitle, Split } from "./parts";

/** Asks for an address, or wakes one that is paused. What comes next shows in `setup`, which is live. */
export function useTurnOn() {
    const { common } = useIntlayer("dashboard-bank-emails");
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const turnOn = (args: { aiConsent?: number }) => {
        setBusy(true);
        setProblem(null);
        void settleJob(
            async () => {
                const { kind } = await convexClient().mutation(api.bankEmail.turnOn, args);
                if (kind === "tooMany") {
                    setProblem(common.tooMany.value);
                } else if (kind !== "on" && kind !== "creating") {
                    setProblem(common.failed.value);
                }
            },
            { done: () => setBusy(false), failed: () => setProblem(common.failed.value) }
        );
    };
    return { busy, problem, turnOn };
}

export const Problem = ({ children }: { children: string | null }) => (
    <p aria-live="polite" className="text-app-warn empty:hidden">
        {children}
    </p>
);

export function ConsentCheck({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
    const { start } = useIntlayer("dashboard-bank-emails");
    const id = useId();
    return (
        <div className="border-app-rule flex min-h-13 items-start gap-3 border-y py-3.5">
            <Checkbox
                checked={checked}
                className="mt-0.5"
                id={id}
                onCheckedChange={(next) => onChange(next === true)}
            />
            <label className="min-w-0 flex-1 cursor-pointer leading-[1.45] font-medium" htmlFor={id}>
                {start.consent}
            </label>
        </div>
    );
}

/** What the permission sends and how long it is kept. */
export function AiNotice() {
    const { common } = useIntlayer("dashboard-bank-emails");
    const { privacy } = useIntlayer("ai-consent");
    return (
        <Say>
            {common.ai}{" "}
            <SiteLink className="text-app-ink underline underline-offset-2" target="_blank" to="/privacy">
                {privacy}
            </SiteLink>
        </Say>
    );
}

const EXAMPLE = { account: "4816", amount: 864.2, currency: "VES", reference: "7842916", time: "09:24" } as const;

export function ProIntro() {
    const { pro, row, status } = useIntlayer("dashboard-bank-emails");
    const { clockTime, money } = useDisplayFormat();
    const time = clockTime(EXAMPLE.time);
    return (
        <Split>
            <Lead title={pro.heading} />
            <Part title={pro.forward}>
                <ListRow
                    detail={
                        <>
                            {pro.card({ last4: EXAMPLE.account })} · {money(EXAMPLE.amount, EXAMPLE.currency)}
                            <span className="block">{pro.reference({ number: EXAMPLE.reference })}</span>
                        </>
                    }
                    leading={
                        <span className="bg-app-fill text-app-muted rounded-app-md grid size-8.5 shrink-0 place-items-center">
                            <HugeiconsIcon icon={Mail01Icon} size={17} />
                        </span>
                    }
                    title="Banesco"
                >
                    <span className="text-app-muted font-app-mono text-app-label tabular-nums">{time}</span>
                </ListRow>
            </Part>
            <Part title={pro.ready}>
                <ListRow
                    detail={`Banesco ••${EXAMPLE.account} · ${time}`}
                    leading={<Logo domain="banesco.com" name="Banesco" size="logo" />}
                    title={status.card}
                >
                    <span className="font-app-mono font-medium tabular-nums">
                        {money(-EXAMPLE.amount, EXAMPLE.currency)}
                    </span>
                </ListRow>
            </Part>
            <Say>{pro.privacy}</Say>
            <Foot start={<GetHelp />}>
                <Button
                    render={<Link to="/settings/plan" viewTransition={viewTransition("dissolve")} />}
                    variant="default"
                >
                    {row.seePro}
                </Button>
            </Foot>
        </Split>
    );
}

export function Start() {
    const { start } = useIntlayer("dashboard-bank-emails");
    const [allowed, setAllowed] = useState(false);
    const { busy, problem, turnOn } = useTurnOn();
    return (
        <Split
            side={
                <>
                    <SideTitle>{start.how}</SideTitle>
                    <Numbered
                        items={[
                            { key: "forward", text: start.how1 },
                            { key: "check", text: start.how2 },
                            { key: "rule", text: start.how3 },
                        ]}
                    />
                </>
            }
        >
            <Lead title={start.heading}>{start.body}</Lead>
            <Part title={start.before}>
                <Say>{start.receives}</Say>
                <Say>{start.reviews}</Say>
            </Part>
            <ConsentCheck checked={allowed} onChange={setAllowed} />
            <AiNotice />
            <Problem>{problem}</Problem>
            <Foot start={<GetHelp />}>
                <Button
                    aria-busy={busy || undefined}
                    disabled={!allowed || busy}
                    onClick={() => turnOn({ aiConsent: AI_CONSENT_VERSION })}
                    variant="default"
                >
                    {start.show}
                </Button>
            </Foot>
        </Split>
    );
}

const MAKING = {
    creating: { body: "creatingBody", title: "creating" },
    full: { body: "fullBody", title: "full" },
    late: { body: "lateBody", title: "late" },
} as const;

export function Making({ kind }: { kind: keyof typeof MAKING }) {
    const { common, making } = useIntlayer("dashboard-bank-emails");
    const { busy, problem, turnOn } = useTurnOn();
    const words = MAKING[kind];
    return (
        <Split>
            <Lead key="lead" title={making[words.title]}>
                {making[words.body]}
            </Lead>
            {kind === "full" ? null : (
                <Part key="address" title={common.address}>
                    <Skeleton className="rounded-app-sm h-12" />
                </Part>
            )}
            <Problem key="problem">{problem}</Problem>
            <Foot key="foot" start={kind === "full" ? null : <GetHelp />}>
                {kind === "full" ? <GetHelp variant="outline" /> : null}
                {kind === "creating" ? null : (
                    <Button aria-busy={busy || undefined} disabled={busy} onClick={() => turnOn({})} variant="default">
                        {making.tryAgain}
                    </Button>
                )}
            </Foot>
        </Split>
    );
}

/** Members share a profile's settings and never see bank emails, so everything here opens in Personal alone. */
export function InPersonal() {
    const { personal } = useIntlayer("dashboard-bank-emails");
    const { switchFailed } = useIntlayer("profiles");
    const [busy, setBusy] = useState(false);
    const open = () => {
        setBusy(true);
        void settleJob(() => switchToProfile(null, PAGE), {
            failed: () => {
                setBusy(false);
                toast.error(switchFailed.value);
            },
        });
    };
    return (
        <Split>
            <Lead title={personal.heading}>{personal.body}</Lead>
            <Foot start={<GetHelp />}>
                <Button aria-busy={busy || undefined} disabled={busy} onClick={open} variant="default">
                    {personal.open}
                </Button>
            </Foot>
        </Split>
    );
}

export const useAccountNames = () => {
    const { ledger } = useDashboard();
    return ledger.books.accounts.filter(({ deletedAt }) => deletedAt === null).map(({ name }) => name);
};
