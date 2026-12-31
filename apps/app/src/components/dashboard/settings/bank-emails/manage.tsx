import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { api } from "@outlayr/backend/convex/_generated/api";
import { AI_CONSENT_VERSION } from "@outlayr/money/contract";
import { isoDay } from "@outlayr/money/ledger-zone";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "@/components/ui/toast";
import { convexClient } from "@/lib/convex";
import { viewTransition } from "@/lib/motion";

import { SettingsConfirmDialog } from "../dialog-footer";
import { EmailList, seenSenders, useRecentEmails, useSenders } from "./emails";
import { useGuide } from "./guide";
import { AiNotice, ConsentCheck, Problem, useTurnOn } from "./intro";
import { AddressPart, Foot, GetHelp, Lead, ListRow, Logo, Part, Say, Split, ViewButton } from "./parts";
import type { Setup } from "./setup";

function ChangeAddress() {
    const { change, common } = useIntlayer("dashboard-bank-emails");
    const [open, setOpen] = useState(false);
    const { forget: forgetGuide } = useGuide();
    const replace = async () => {
        const { kind } = await convexClient().mutation(api.bankEmail.replaceAddress, {});
        if (kind !== "creating") {
            toast.error(kind === "tooMany" ? common.tooMany.value : common.failed.value);
            throw new Error(`The address was not replaced: ${kind}`);
        }
        forgetGuide();
    };
    return (
        <>
            <Button className="max-sm:h-11" onClick={() => setOpen(true)} size="sm">
                {common.changeAddress}
            </Button>
            <SettingsConfirmDialog
                action={common.changeAddress}
                body={change.body}
                cancel={common.cancel}
                onAction={replace}
                onOpenChange={setOpen}
                open={open}
                title={change.title}
                tone="destructive"
            />
        </>
    );
}

function TurnOff() {
    const { common, manage, off } = useIntlayer("dashboard-bank-emails");
    const [open, setOpen] = useState(false);
    const [forget, setForget] = useState(false);
    const id = useId();
    const { forget: forgetGuide } = useGuide();
    const turnOff = async () => {
        try {
            await convexClient().mutation(api.bankEmail.turnOff, { forget });
        } catch (cause) {
            toast.error(common.failed.value);
            throw cause;
        }
        forgetGuide();
    };
    return (
        <>
            <Button
                className="text-app-spend"
                onClick={() => {
                    setForget(false);
                    setOpen(true);
                }}
            >
                {manage.off}
            </Button>
            <SettingsConfirmDialog
                action={off.action}
                body={
                    <>
                        {off.body}
                        <span className="text-app-ink mt-4 flex items-start gap-3">
                            <Checkbox
                                checked={forget}
                                className="mt-0.5"
                                id={id}
                                onCheckedChange={(next) => setForget(next === true)}
                            />
                            <label className="min-w-0 flex-1 cursor-pointer" htmlFor={id}>
                                {off.forget}
                            </label>
                        </span>
                    </>
                }
                cancel={common.cancel}
                onAction={turnOff}
                onOpenChange={setOpen}
                open={open}
                title={off.title}
                tone="destructive"
            />
        </>
    );
}

function Emails({ title }: { title: ReactNode }) {
    const { common, manage } = useIntlayer("dashboard-bank-emails");
    const recent = useRecentEmails();
    return (
        <Part
            action={
                recent.length > 0 ? (
                    <Button
                        className="max-sm:h-11"
                        render={
                            <Link
                                search={{ span: "all", type: "review" }}
                                to="/transactions"
                                viewTransition={viewTransition("dissolve")}
                            />
                        }
                        size="sm"
                    >
                        {common.toReview}
                    </Button>
                ) : null
            }
            title={title}
        >
            {recent.length === 0 ? (
                <Say>{manage.none}</Say>
            ) : (
                <div className="flex flex-col">
                    <EmailList emails={recent} />
                </div>
            )}
        </Part>
    );
}

function NewSenders() {
    const { row } = useIntlayer("dashboard-bank-emails");
    const waiting = useSenders().filter(({ status }) => status === "waiting");
    return waiting.length === 0 ? null : (
        <Part title={row.newSender}>
            <div className="flex flex-col">
                {waiting.map(({ id, sender }) => (
                    <ListRow key={id} title={sender}>
                        <ViewButton className="max-sm:h-11" id={id} size="sm" variant="outline" view="sender">
                            <ReviewWord />
                        </ViewButton>
                    </ListRow>
                ))}
            </div>
        </Part>
    );
}

const ReviewWord = () => useIntlayer("dashboard-bank-emails").manage.review;

const RuleGuide = () => {
    const { manage } = useIntlayer("dashboard-bank-emails");
    return (
        <ViewButton view="forwarding">
            {manage.guide}
            <HugeiconsIcon icon={ArrowRight01Icon} size={15} />
        </ViewButton>
    );
};

export function Manage({ setup }: { setup: Setup }) {
    const { limit, manage } = useIntlayer("dashboard-bank-emails");
    const { ledger } = useDashboard();
    const seen = seenSenders(useRecentEmails(), useSenders());
    const { overLimitAt } = setup;
    const limited = overLimitAt !== null && isoDay(overLimitAt, ledger.offsetAt(overLimitAt)) === ledger.today;
    return (
        <Split>
            {limited ? (
                <Lead key="limit" title={limit.heading}>
                    {limit.body}
                </Lead>
            ) : null}
            <NewSenders key="new" />
            <AddressPart action={<ChangeAddress />} address={setup.address} key="address" />
            {seen.length > 0 ? (
                <Part key="senders" title={manage.sendersSeen}>
                    <div className="flex flex-wrap gap-x-6 gap-y-3 py-1">
                        {seen.map(({ domain, name }) => (
                            <span className="ph-no-capture flex min-w-0 items-center gap-2.5 font-medium" key={name}>
                                <Logo domain={domain} name={name} />
                                <span className="min-w-0 wrap-anywhere">{name}</span>
                            </span>
                        ))}
                    </div>
                </Part>
            ) : null}
            <Emails key="emails" title={manage.recent} />
            <Foot key="foot" start={limited ? <GetHelp /> : <RuleGuide />}>
                {limited ? (
                    <Button
                        render={<Link to="/transactions" viewTransition={viewTransition("dissolve")} />}
                        variant="default"
                    >
                        {limit.view}
                    </Button>
                ) : (
                    <TurnOff />
                )}
            </Foot>
        </Split>
    );
}

export function Paused({ reason }: { reason: "consent" | "proEnded" | "user" }) {
    const { ended, manage } = useIntlayer("dashboard-bank-emails");
    const [allowed, setAllowed] = useState(false);
    const { busy, problem, turnOn } = useTurnOn();
    const asks = reason === "consent";
    const body = { consent: ended.consentBody, proEnded: ended.body, user: ended.userBody }[reason];
    return (
        <Split>
            <Lead title={ended.heading}>{body}</Lead>
            {asks ? (
                <>
                    <ConsentCheck checked={allowed} onChange={setAllowed} />
                    <AiNotice />
                </>
            ) : null}
            <Part action={<RuleGuide />} title={ended.rule}>
                <Say>{ended.ruleBody}</Say>
            </Part>
            <Emails title={manage.recentBefore} />
            <Problem>{problem}</Problem>
            <Foot
                start={
                    <>
                        <GetHelp />
                        <TurnOff />
                    </>
                }
            >
                {reason === "proEnded" ? (
                    <Button
                        render={<Link to="/settings/plan" viewTransition={viewTransition("dissolve")} />}
                        variant="default"
                    >
                        {ended.renew}
                    </Button>
                ) : (
                    <Button
                        aria-busy={busy || undefined}
                        disabled={busy || (asks && !allowed)}
                        onClick={() => turnOn(asks ? { aiConsent: AI_CONSENT_VERSION } : {})}
                        variant="default"
                    >
                        {ended.resume}
                    </Button>
                )}
            </Foot>
        </Split>
    );
}
