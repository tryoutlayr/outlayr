import { useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
    GUIDE_STEPS,
    bankSenders,
    gmailFilter,
    googleLink,
    guideStep,
    hasEntry,
    ruleEmail,
    senderNames,
    writeGuide,
} from "@/lib/bank-emails";
import type { Guide, MailService } from "@/lib/bank-emails";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { useSaveSettings } from "../parts";
import {
    GmailActionPicture,
    GmailAddPicture,
    GmailFilterPicture,
    GmailSettingsPicture,
    GmailVerifyPicture,
    OutlookConditionPicture,
    OutlookRedirectPicture,
    OutlookRulesPicture,
} from "./drawn";
import { FiledRow, useRecentEmails, useSenders } from "./emails";
import { useAccountNames } from "./intro";
import {
    AddressPart,
    CopyBox,
    Foot,
    GetHelp,
    Lead,
    ListRow,
    Logo,
    PAGE,
    Part,
    Say,
    SideTitle,
    Split,
    ViewButton,
} from "./parts";
import type { Setup } from "./setup";

const SERVICES = {
    gmail: { domain: "gmail.com", name: "Gmail", url: "https://mail.google.com/" },
    outlook: { domain: "outlook.com", name: "Outlook", url: "https://outlook.live.com/mail/" },
} as const satisfies Record<MailService, { domain: string; name: string; url: string }>;

export function useGuide() {
    const save = useSaveSettings();
    const navigate = useNavigate();
    const show = (view: "guide" | undefined) => {
        void navigate({ search: { view }, to: PAGE, viewTransition: viewTransition("push-left") });
    };
    return {
        finish: () => {
            save(writeGuide(null));
            show(undefined);
        },
        move: (guide: Guide, step: number) => save(writeGuide({ ...guide, at: Date.now(), step })),
        save: (guide: Guide) => save(writeGuide(guide)),
        start: (service: MailService, senders: readonly string[]) => {
            save(writeGuide({ at: Date.now(), senders, service, step: 0 }));
            show("guide");
        },
    };
}

export function ChooseService() {
    const { common } = useIntlayer("dashboard-bank-emails");
    const { service } = useIntlayer("dashboard-bank-email-guide");
    const names = useAccountNames();
    const { start } = useGuide();
    const held = bankSenders(names).flatMap(({ domains, held: owned }) => (owned ? domains : []));
    return (
        <Split side={<p>{service.privacy}</p>}>
            <Lead title={service.heading}>{service.body}</Lead>
            <Part title={service.where}>
                <div className="flex flex-col">
                    {(["gmail", "outlook"] as const).map((each) => (
                        <ListRow
                            key={each}
                            leading={<Logo domain={SERVICES[each].domain} name={SERVICES[each].name} size="logo" />}
                            title={SERVICES[each].name}
                        >
                            <Button
                                aria-label={`${service.choose.value}: ${SERVICES[each].name}`}
                                className="max-sm:h-11"
                                onClick={() => start(each, held)}
                                size="sm"
                                variant="outline"
                            >
                                {service.choose}
                            </Button>
                        </ListRow>
                    ))}
                    <ListRow title={service.other}>
                        <GetHelp className="max-sm:h-11" />
                    </ListRow>
                </div>
            </Part>
            <Say>{service.computer}</Say>
            <Say>{common.onlyNew}</Say>
            <Foot
                start={
                    <ViewButton back view={undefined}>
                        {common.back}
                    </ViewButton>
                }
            />
        </Split>
    );
}

const SHORT_LIST = 6;

function ChooseSenders({ guide }: { guide: Guide }) {
    const { common } = useIntlayer("dashboard-bank-emails");
    const { senders: copy } = useIntlayer("dashboard-bank-email-guide");
    const names = useAccountNames();
    const { move, save } = useGuide();
    const id = useId();
    const chosen = new Set(guide.senders);
    const banks = bankSenders(names);
    const [all, setAll] = useState(false);
    // The order holds still while the user checks boxes, so only the first render decides who leads.
    const [leading] = useState(
        () =>
            new Set(
                banks
                    .filter(({ domains, held }) => held || domains.some((each) => chosen.has(each)))
                    .map((bank) => bank.name)
            )
    );
    const short = leading.size > 0 ? banks.filter(({ name }) => leading.has(name)) : banks.slice(0, SHORT_LIST);
    const shown = all ? banks : short;
    const toggle = (domains: readonly string[], on: boolean) =>
        save({
            ...guide,
            senders: on
                ? [...new Set([...guide.senders, ...domains])]
                : guide.senders.filter((each) => !domains.includes(each)),
        });
    const gmail = guide.service === "gmail";
    return (
        <Split
            side={
                <>
                    <SideTitle>{copy.before}</SideTitle>
                    <p>{gmail ? copy.check : copy.checkOutlook}</p>
                    <p>{common.onlyNew}</p>
                </>
            }
        >
            <Lead title={copy.heading}>{copy.body}</Lead>
            <Part title={copy.list}>
                <div className="grid min-w-0 gap-x-6 @2xl:grid-cols-2">
                    {shown.map(({ domains, name }) => {
                        const box = `${id}-${name}`;
                        const checked = domains.some((each) => chosen.has(each));
                        return (
                            <label
                                className="border-app-rule flex min-h-12 min-w-0 cursor-pointer items-center gap-3 border-b py-2"
                                htmlFor={box}
                                key={name}
                            >
                                <Checkbox checked={checked} id={box} onCheckedChange={(on) => toggle(domains, on)} />
                                <Logo domain={domains[0] ?? name} name={name} />
                                <span className="min-w-0 flex-1">
                                    <span className="block font-medium wrap-anywhere">{name}</span>
                                    <span className="text-app-muted text-app-caption font-app-mono block wrap-anywhere">
                                        {domains.join(", ")}
                                    </span>
                                </span>
                            </label>
                        );
                    })}
                </div>
                {all ? null : (
                    <Button className="-ms-3 self-start max-sm:h-11" onClick={() => setAll(true)} size="sm">
                        {copy.more}
                    </Button>
                )}
            </Part>
            {guide.senders.length === 0 ? (
                <Say key="none">{copy.pick}</Say>
            ) : (
                <Part key="paste" title={gmail ? copy.filter : copy.outlook}>
                    <SenderBoxes guide={guide} label={gmail ? copy.filter.value : copy.outlook.value} />
                </Part>
            )}
            <Foot start={<GetHelp />}>
                <Button disabled={guide.senders.length === 0} onClick={() => move(guide, 1)} variant="default">
                    {gmail ? copy.startGmail : copy.startOutlook}
                </Button>
            </Foot>
        </Split>
    );
}

/** Gmail takes every sender in one text. Outlook takes them one by one. */
const SenderBoxes = ({ guide, label }: { guide: Guide; label: string }) =>
    (guide.service === "gmail" ? [gmailFilter(guide.senders)] : guide.senders).map((value) => (
        <CopyBox key={guide.service === "gmail" ? "filter" : value} label={label} value={value} />
    ));

function useStepNames(service: MailService) {
    const { gmail, outlook } = useIntlayer("dashboard-bank-email-guide");
    return service === "gmail"
        ? [gmail.names.find, gmail.names.add, gmail.names.confirm, gmail.names.filter, gmail.names.create]
        : [outlook.names.name, outlook.names.senders, outlook.names.redirect];
}

function StepHead({ service, step }: { service: MailService; step: number }) {
    const { frame } = useIntlayer("dashboard-bank-email-guide");
    const total = GUIDE_STEPS[service];
    const { domain, name } = SERVICES[service];
    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
                <Logo domain={domain} name={name} size="sm" />
                <strong className="flex-1 font-semibold">{name}</strong>
                <span className="font-app-mono text-app-label tabular-nums">{frame.step({ step, total })}</span>
            </div>
            <div aria-hidden className="flex gap-1">
                {Array.from({ length: total }, (_, index) => (
                    <span className="bg-app-rule h-[3px] flex-1 overflow-hidden" key={index}>
                        <span
                            className={cn(
                                "bg-app-tint block h-full origin-left transition-transform duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) motion-reduce:transition-none",
                                index >= step && "scale-x-0"
                            )}
                        />
                    </span>
                ))}
            </div>
        </div>
    );
}

function Progress({ service, step }: { service: MailService; step: number }) {
    const { frame } = useIntlayer("dashboard-bank-email-guide");
    const names = useStepNames(service);
    return (
        <>
            <SideTitle>{frame.progress}</SideTitle>
            <ol className="flex flex-col">
                {names.map((name, index) => (
                    <li
                        aria-current={index + 1 === step ? "step" : undefined}
                        className="border-app-rule aria-[current=step]:text-app-tint flex items-baseline gap-3 border-b py-3 transition-colors duration-(--duration-app-dissolve) aria-[current=step]:font-semibold"
                        key={name.value}
                    >
                        <span className="font-app-mono tabular-nums">{index + 1}</span>
                        <span className="min-w-0 wrap-anywhere">{name}</span>
                    </li>
                ))}
            </ol>
            <p>{frame.saved}</p>
            <GetHelp className="-ms-3 self-start" />
        </>
    );
}

interface Step {
    body: ReactNode;
    /** What the main button says, or null while this step waits for something. */
    next: ReactNode;
    title: ReactNode;
}

const Look = ({ children }: { children: ReactNode }) => {
    const { frame } = useIntlayer("dashboard-bank-email-guide");
    return <Part title={frame.look}>{children}</Part>;
};

function useGmailStep(guide: Guide, step: number, setup: Setup): Step {
    const { gmail, frame } = useIntlayer("dashboard-bank-email-guide");
    const { forwarding, forwardingAt } = setup;
    const filter = gmailFilter(guide.senders);
    if (step === 1) {
        const title = gmail.names.find;
        return {
            body: (
                <>
                    <Say>{gmail.find1}</Say>
                    <Say>{gmail.find2}</Say>
                    <Look>
                        <GmailSettingsPicture label={title.value} />
                    </Look>
                    <Say>{gmail.keepOpen}</Say>
                </>
            ),
            next: frame.nextAddress,
            title,
        };
    }
    if (step === 2) {
        const title = gmail.names.add;
        return {
            body: (
                <>
                    <Say>{gmail.add}</Say>
                    <AddressPart address={setup.address} />
                    <Look>
                        <GmailAddPicture label={title.value} />
                    </Look>
                    <Part
                        action={
                            <ViewButton size="sm" view="confirmation">
                                {gmail.nothingYet}
                            </ViewButton>
                        }
                        title={gmail.waiting}
                    >
                        <Say>{forwardingAt === null ? gmail.waitingBody : gmail.confirmed}</Say>
                    </Part>
                </>
            ),
            next: forwardingAt === null ? null : frame.nextConfirm,
            title,
        };
    }
    if (step === 3) {
        const link = googleLink(forwarding?.link ?? null);
        if (forwarding?.code) {
            return {
                body: (
                    <>
                        <Say>{gmail.codeBody}</Say>
                        <Part title={gmail.code}>
                            <CopyBox label={gmail.code.value} value={forwarding.code} />
                        </Part>
                        <Look>
                            <GmailVerifyPicture address={setup.address} label={gmail.names.confirm.value} />
                        </Look>
                        <Say>{gmail.keepOff}</Say>
                    </>
                ),
                next: frame.nextSenders,
                title: gmail.codeHeading,
            };
        }
        if (link !== null) {
            return {
                body: (
                    <>
                        <Say>{gmail.linkBody}</Say>
                        <Part title={gmail.linkAddress}>
                            <CopyBox label={gmail.linkAddress.value} value={setup.address} />
                            {forwarding?.requestedBy ? (
                                <Say>{gmail.requestedBy({ email: forwarding.requestedBy })}</Say>
                            ) : null}
                            <Button
                                className="self-start max-sm:h-11"
                                nativeButton={false}
                                render={
                                    <a
                                        aria-label={gmail.openLink.value}
                                        href={link}
                                        rel="noopener noreferrer"
                                        target="_blank"
                                    />
                                }
                                variant="outline"
                            >
                                {gmail.openLink}
                            </Button>
                        </Part>
                        <Say>{gmail.linkAfter}</Say>
                        <Say>{gmail.keepOff}</Say>
                    </>
                ),
                next: frame.nextSenders,
                title: gmail.linkHeading,
            };
        }
        return {
            body: (
                <>
                    <Say>{gmail.expiredBody}</Say>
                    <Look>
                        <GmailVerifyPicture address={setup.address} label={gmail.names.confirm.value} />
                    </Look>
                </>
            ),
            next: frame.nextSenders,
            title: gmail.expiredHeading,
        };
    }
    if (step === 4) {
        const title = gmail.names.filter;
        return {
            body: (
                <>
                    <Say>{gmail.filter1}</Say>
                    <Part title={gmail.text}>
                        <SenderBoxes guide={guide} label={gmail.text.value} />
                    </Part>
                    <Look>
                        <GmailFilterPicture filter={filter} label={title.value} />
                    </Look>
                    <Say>{gmail.filter2}</Say>
                </>
            ),
            next: frame.nextAction,
            title,
        };
    }
    const title = gmail.names.create;
    return {
        body: (
            <>
                <Say>{gmail.create}</Say>
                <AddressPart address={setup.address} />
                <Look>
                    <GmailActionPicture address={setup.address} filter={filter} label={title.value} />
                </Look>
            </>
        ),
        next: frame.watch,
        title,
    };
}

function useOutlookStep(guide: Guide, step: number, setup: Setup): Step {
    const { frame, outlook, senders } = useIntlayer("dashboard-bank-email-guide");
    const sender = guide.senders[0] ?? "";
    if (step === 1) {
        const title = outlook.names.name;
        return {
            body: (
                <>
                    <Say>{outlook.name}</Say>
                    <Part title={outlook.ruleName}>
                        <CopyBox label={outlook.ruleName.value} value={outlook.ruleValue.value} />
                    </Part>
                    <Look>
                        <OutlookRulesPicture label={title.value} />
                    </Look>
                    <Say>{outlook.identity}</Say>
                </>
            ),
            next: frame.nextSenders,
            title,
        };
    }
    if (step === 2) {
        const title = outlook.names.senders;
        return {
            body: (
                <>
                    <Say>{outlook.senders}</Say>
                    <Part title={senders.outlook}>
                        <SenderBoxes guide={guide} label={senders.outlook.value} />
                    </Part>
                    <Look>
                        <OutlookConditionPicture
                            label={title.value}
                            ruleName={outlook.ruleValue.value}
                            sender={sender}
                        />
                    </Look>
                    <Say>{outlook.onlyThese}</Say>
                </>
            ),
            next: frame.nextRedirect,
            title,
        };
    }
    const title = outlook.names.redirect;
    return {
        body: (
            <>
                <Say>{outlook.redirect}</Say>
                <AddressPart address={setup.address} />
                <Look>
                    <OutlookRedirectPicture label={title.value} sender={sender} />
                </Look>
                <Say>{outlook.onlyRedirect}</Say>
            </>
        ),
        next: frame.watch,
        title,
    };
}

function StepPage({ content, guide, step }: { content: Step; guide: Guide; step: number }) {
    const { common } = useIntlayer("dashboard-bank-emails");
    const { frame } = useIntlayer("dashboard-bank-email-guide");
    const { move } = useGuide();
    const { service } = guide;
    const waits = content.next === null;
    const openLabel = service === "gmail" ? frame.openGmail : frame.openOutlook;
    const openService = (
        <Button
            nativeButton={false}
            render={
                <a
                    aria-label={openLabel.value}
                    href={SERVICES[service].url}
                    rel="noopener noreferrer"
                    target="_blank"
                />
            }
            variant={waits ? "outline" : "ghost"}
        >
            {openLabel}
        </Button>
    );
    return (
        <Split side={<Progress service={service} step={step} />}>
            <StepHead key="head" service={service} step={step} />
            <div className="flex min-w-0 flex-col gap-5.5" key={`${service}-${step}`}>
                <Lead title={content.title} />
                {content.body}
            </div>
            <Foot
                key="foot"
                start={
                    <Button key="back" onClick={() => move(guide, step - 1)}>
                        {common.back}
                    </Button>
                }
            >
                {openService}
                {waits ? null : (
                    <Button key="next" onClick={() => move({ ...guide }, step + 1)} variant="default">
                        {content.next}
                    </Button>
                )}
            </Foot>
        </Split>
    );
}

const GmailStep = ({ guide, setup, step }: { guide: Guide; setup: Setup; step: number }) => (
    <StepPage content={useGmailStep(guide, step, setup)} guide={guide} step={step} />
);

const OutlookStep = ({ guide, setup, step }: { guide: Guide; setup: Setup; step: number }) => (
    <StepPage content={useOutlookStep(guide, step, setup)} guide={guide} step={step} />
);

export function GuidePage({ guide, setup }: { guide: Guide; setup: Setup }) {
    const step = guideStep(guide, setup.forwardingAt);
    if (step === 0) {
        return <ChooseSenders guide={guide} />;
    }
    if (step > GUIDE_STEPS[guide.service]) {
        return <Watching guide={guide} setup={setup} />;
    }
    return guide.service === "gmail" ? (
        <GmailStep guide={guide} setup={setup} step={step} />
    ) : (
        <OutlookStep guide={guide} setup={setup} step={step} />
    );
}

function SenderRows({ domains }: { domains: readonly string[] }) {
    return (
        <div className="flex flex-col">
            {senderNames(domains).map((name, index) => (
                <ListRow key={name} leading={<Logo domain={domains[index] ?? name} name={name} />} title={name} />
            ))}
        </div>
    );
}

export function Resume({ guide, setup }: { guide: Guide; setup: Setup }) {
    const { resume, senders } = useIntlayer("dashboard-bank-email-guide");
    const step = guideStep(guide, setup.forwardingAt);
    const total = GUIDE_STEPS[guide.service];
    const names = useStepNames(guide.service);
    const { domain, name } = SERVICES[guide.service];
    const { locale } = useLocale();
    const list = new Intl.ListFormat(locale, { type: "conjunction" });
    return (
        <Split>
            <Lead title={resume.heading}>{step === 0 ? resume.picking : resume[guide.service]({ step, total })}</Lead>
            <div className="border-app-rule flex flex-col border-t">
                <ListRow
                    detail={step === 0 ? senders.heading : names[step - 1]}
                    leading={<Logo domain={domain} name={name} size="logo" />}
                    title={name}
                >
                    <span className="font-app-mono text-app-label tabular-nums">{resume.count({ step, total })}</span>
                </ListRow>
                {guide.senders.length > 0 ? (
                    <ListRow title={resume.senders}>
                        <span className="max-w-[60%] text-end">{list.format(senderNames(guide.senders))}</span>
                    </ListRow>
                ) : null}
            </div>
            <AddressPart address={setup.address} />
            <Foot start={<GetHelp />}>
                <ViewButton view="forwarding">{resume.restart}</ViewButton>
                <ViewButton variant="default" view="guide">
                    {resume.action}
                </ViewButton>
            </Foot>
        </Split>
    );
}

export function Watching({ guide, setup }: { guide: Guide; setup: Setup }) {
    const { common, sender: senderCopy } = useIntlayer("dashboard-bank-emails");
    const { watching } = useIntlayer("dashboard-bank-email-guide");
    const recent = useRecentEmails();
    const strangers = useSenders();
    const { finish, move } = useGuide();
    const email = ruleEmail(recent, strangers, guide.at);
    if (email !== null && email.status !== "queued") {
        const waiting = strangers.find(({ sender, status }) => sender === email.sender && status === "waiting");
        let body: ReactNode = watching.worksBody;
        if (waiting) {
            body = watching.waitingBody;
        } else if (!hasEntry(email)) {
            body = watching.noEntryBody;
        }
        return (
            <Split>
                <Lead key="works" title={watching.works}>
                    {body}
                </Lead>
                {hasEntry(email) ? (
                    <Part key="entry" title={common.toReview}>
                        <FiledRow email={email} />
                    </Part>
                ) : null}
                <AddressPart address={setup.address} key="address" />
                <Say key="rule">{watching.inRule}</Say>
                <Foot key="foot" start={<GetHelp />}>
                    <Button onClick={finish} variant={waiting ? "outline" : "default"}>
                        {watching.manage}
                    </Button>
                    {waiting ? (
                        <ViewButton id={waiting.id} variant="default" view="sender">
                            {senderCopy.heading}
                        </ViewButton>
                    ) : null}
                </Foot>
            </Split>
        );
    }
    return (
        <Split>
            <Lead key="waiting" title={watching.heading}>
                {email === null ? watching.body : watching.reading}
            </Lead>
            <Part key="watching" title={watching.watching}>
                <SenderRows domains={guide.senders} />
            </Part>
            <AddressPart address={setup.address} key="address" />
            <Say key="leave">{watching.leave}</Say>
            <Foot
                key="foot"
                start={
                    <>
                        <Button onClick={() => move(guide, GUIDE_STEPS[guide.service])}>{common.back}</Button>
                        <ViewButton view="help">{common.nothingArrived}</ViewButton>
                    </>
                }
            >
                <ViewButton variant="default" view="manage">
                    {common.done}
                </ViewButton>
            </Foot>
        </Split>
    );
}
