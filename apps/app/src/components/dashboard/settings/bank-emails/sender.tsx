import { api } from "@outlayr/backend/convex/_generated/api";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { LoadError, useKeptFailure } from "@/components/ui/load-error";
import { bankEmailSendersQuery } from "@/lib/account-state";
import { senderOf } from "@/lib/bank-emails";
import { convexClient } from "@/lib/convex";
import { viewTransition } from "@/lib/motion";
import { settleJob } from "@/lib/settle";

import { EmailList, useRecentEmails } from "./emails";
import type { Email } from "./emails";
import { Problem } from "./intro";
import { Foot, GetHelp, Lead, ListRow, Logo, PAGE, Part, Say, Split, ViewButton, Waiting, useWhen } from "./parts";

export function DecideSender({ id }: { id: string | undefined }) {
    const { common, sender: copy, unverified } = useIntlayer("dashboard-bank-emails");
    const navigate = useNavigate();
    const when = useWhen();
    const senders = useQuery(bankEmailSendersQuery);
    const failure = useKeptFailure(senders.error, senders.isPending);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    if (senders.data === undefined) {
        return failure.error === null ? (
            <Waiting />
        ) : (
            <LoadError
                error={failure.error}
                kind="dock"
                onRetry={() => senders.refetch()}
                retrying={failure.retrying}
                title={common.loadFailed}
            />
        );
    }
    const sender = senders.data.find((each) => each.id === id);
    // The answer reaches this list before the page has left.
    if (sender === undefined || (sender.status !== "waiting" && !busy)) {
        return (
            <Split>
                <Lead title={copy.answered} />
                <Foot start={<GetHelp />}>
                    <ViewButton back variant="default" view="manage">
                        {unverified.back}
                    </ViewButton>
                </Foot>
            </Split>
        );
    }
    const decide = (decision: "allow" | "block") => {
        setBusy(true);
        setProblem(null);
        void settleJob(
            async () => {
                const { kind } = await convexClient().mutation(api.bankEmail.decideSender, {
                    decision,
                    senderId: sender.id,
                });
                if (kind !== "saved") {
                    setProblem(common.failed.value);
                    return;
                }
                await navigate({ search: {}, to: PAGE, viewTransition: viewTransition("push-left", { back: true }) });
            },
            { done: () => setBusy(false), failed: () => setProblem(common.failed.value) }
        );
    };
    const { domain } = senderOf(sender.sender);
    return (
        <Split>
            <Lead title={copy.heading}>{copy.body}</Lead>
            <Part title={copy.from}>
                <ListRow
                    detail={<span className="font-app-mono tabular-nums">{when(sender.firstSeenAt)}</span>}
                    leading={<Logo domain={domain} name={domain} size="logo" />}
                    title={sender.sender}
                />
            </Part>
            <Say>{copy.allowBody}</Say>
            <Say>{copy.unsure}</Say>
            <Problem>{problem}</Problem>
            <Foot start={<GetHelp />}>
                <Button disabled={busy} onClick={() => decide("block")} variant="outline">
                    {copy.deny}
                </Button>
                <Button disabled={busy} onClick={() => decide("allow")} variant="default">
                    {copy.allow}
                </Button>
            </Foot>
        </Split>
    );
}

export function UnverifiedEmail({ email }: { email: Email | undefined }) {
    const { manage, status, unverified } = useIntlayer("dashboard-bank-emails");
    const recent = useRecentEmails();
    const when = useWhen();
    const from = email?.sender ? senderOf(email.sender) : null;
    return (
        <Split>
            <Lead title={unverified.heading}>{unverified.body}</Lead>
            {email ? (
                <Part title={unverified.details}>
                    <ListRow
                        detail={<span className="font-app-mono tabular-nums">{when(email.receivedAt)}</span>}
                        leading={from ? <Logo domain={from.domain} name={from.name} size="logo" /> : null}
                        title={from ? unverified.claims({ sender: from.name }) : status.unknownSender}
                    />
                </Part>
            ) : null}
            <Say>{unverified.check}</Say>
            {recent.length > 1 ? (
                <Part title={manage.recent}>
                    <EmailList emails={recent.filter(({ id }) => id !== email?.id)} />
                </Part>
            ) : null}
            <Foot start={<GetHelp />}>
                <ViewButton back variant="default" view="manage">
                    {unverified.back}
                </ViewButton>
            </Foot>
        </Split>
    );
}
