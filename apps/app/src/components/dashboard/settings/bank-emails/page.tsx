import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { LoadError, useKeptFailure } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { bankEmailQuery } from "@/lib/account-state";
import { GUIDE_KEY, hasEntry, isWatching, readGuide, setupStage } from "@/lib/bank-emails";
import type { Guide } from "@/lib/bank-emails";
import { useMetaValue } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { SectionHead, Tray } from "../parts";
import { FirstEmail, Landed } from "./address";
import { useRecentEmails, useSenders } from "./emails";
import { ChooseService, GuidePage, Resume, Watching } from "./guide";
import { NoConfirmation, NothingArrived } from "./help";
import { Making, ProIntro, Start, Unavailable } from "./intro";
import { Manage, Paused } from "./manage";
import { Split } from "./parts";
import { DecideSender, UnverifiedEmail } from "./sender";
import type { Setup } from "./setup";
import type { BankEmailView } from "./views";

interface Shown {
    content: ReactNode;
    title: ReactNode;
}

function useTitles() {
    const { row } = useIntlayer("dashboard-bank-emails");
    const { titles } = useIntlayer("dashboard-bank-email-guide");
    return {
        ...titles,
        ofGuide: (guide: Guide) => {
            if (guide.step === 0) {
                return titles.senders;
            }
            return isWatching(guide) ? titles.automatic : titles[guide.service];
        },
        page: row.title,
    };
}

function useShown(setup: Setup, view: BankEmailView | undefined, id: string | undefined): Shown {
    const titles = useTitles();
    const recent = useRecentEmails();
    const senders = useSenders();
    const saved = useMetaValue(GUIDE_KEY);
    const guide = readGuide(saved);
    if (view === "sender") {
        return { content: <DecideSender sender={senders.find((each) => each.id === id)} />, title: titles.page };
    }
    if (view === "email") {
        return { content: <UnverifiedEmail email={recent.find((each) => each.id === id)} />, title: titles.page };
    }
    if (setup.paused !== null && view !== "forwarding" && view !== "guide") {
        return { content: <Paused reason={setup.paused} />, title: titles.page };
    }
    if (view === "help") {
        return { content: <NothingArrived address={setup.address} />, title: titles.help };
    }
    if (view === "confirmation") {
        return { content: <NoConfirmation address={setup.address} />, title: titles.help };
    }
    if (view === "forwarding" || (view === "guide" && guide === null)) {
        return { content: <ChooseService />, title: titles.automatic };
    }
    if (view === "guide" && guide !== null) {
        return { content: <GuidePage guide={guide} setup={setup} />, title: titles.ofGuide(guide) };
    }
    if (view === "manage") {
        return { content: <Manage setup={setup} />, title: titles.page };
    }
    if (view === "address") {
        return { content: <FirstEmail address={setup.address} />, title: titles.page };
    }
    const stage = setupStage(setup.firstEmailAt, saved);
    if (guide !== null) {
        return stage === "watching"
            ? { content: <Watching guide={guide} setup={setup} />, title: titles.automatic }
            : { content: <Resume guide={guide} setup={setup} />, title: titles.resume };
    }
    if (stage === "first") {
        return { content: <FirstEmail address={setup.address} />, title: titles.page };
    }
    if (stage === "landed") {
        return {
            content: <Landed address={setup.address} email={recent.find(hasEntry) ?? null} />,
            title: titles.page,
        };
    }
    return { content: <Manage setup={setup} />, title: titles.page };
}

function Page({ children, title }: { children: ReactNode; title: ReactNode }) {
    const { sections } = useIntlayer("dashboard-settings");
    return (
        <Tray>
            <SectionHead
                action={
                    <Button
                        className="max-lg:hidden"
                        nativeButton={false}
                        render={
                            <Link
                                to="/settings/connections"
                                viewTransition={viewTransition("push-left", { back: true })}
                            />
                        }
                        size="sm"
                    >
                        {sections.connections}
                    </Button>
                }
                backTo="/settings/connections"
                title={title}
            />
            {children}
        </Tray>
    );
}

function WithAddress({ id, setup, view }: { id: string | undefined; setup: Setup; view: BankEmailView | undefined }) {
    const { content, title } = useShown(setup, view, id);
    return <Page title={title}>{content}</Page>;
}

const Waiting = () => (
    <Split>
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-12" />
        <Skeleton className="h-40" />
    </Split>
);

export function BankEmails({ id, view }: { id: string | undefined; view: BankEmailView | undefined }) {
    const { common, row } = useIntlayer("dashboard-bank-emails");
    const query = useQuery(bankEmailQuery);
    const failure = useKeptFailure(query.error, query.isPending);
    const setup = query.data;
    if (setup?.kind === "on") {
        return <WithAddress id={id} setup={setup} view={view} />;
    }
    let content = <Waiting />;
    if (setup === undefined && failure.error !== null) {
        content = (
            <LoadError
                error={failure.error}
                kind="dock"
                onRetry={() => query.refetch()}
                retrying={failure.retrying}
                title={common.loadFailed}
            />
        );
    } else if (setup?.kind === "unavailable") {
        content = <Unavailable />;
    } else if (setup?.kind === "notPro") {
        content = <ProIntro />;
    } else if (setup?.kind === "off") {
        content = <Start />;
    } else if (setup !== undefined) {
        content = <Making kind={setup.kind} />;
    }
    return <Page title={row.title}>{content}</Page>;
}
