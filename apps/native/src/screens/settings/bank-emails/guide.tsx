import { Redirect, Stack, useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { View } from "react-native";

import { SettingsSection } from "@/components/list/list-row";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import type { BankEmailOn } from "@/domain/bank-email";
import { GMAIL_ADD_ADDRESS, gmailSenders, GUIDE_STEPS } from "@/domain/bank-email-guide";
import type { MailService } from "@/domain/bank-email-guide";
import { useTranslation } from "@/i18n/context";
import { openInAppBrowser } from "@/lib/app-handoff";
import { useWhen } from "@/lib/lifecycle";

import { DrawnAddAddress, DrawnForwardTo, DrawnQuickSettings, DrawnSearchOptions, DrawnVerify } from "./drawn-gmail";
import { DrawnRedirect, DrawnRulesPage, DrawnSenderCondition } from "./drawn-outlook";
import { withAddress } from "./gate";
import { useGuide } from "./guide-place";
import { Body, CopyField, MAIL_NAMES, MailMark, Note, SectionLink, StepHeading, StepScreen } from "./parts";
import type { StepAction } from "./parts";
import { serviceOf } from "./senders";

const GMAIL_URL = "https://mail.google.com/mail/u/0/#settings/fwdandpop";

export const BankEmailGuideStep = withAddress(({ setup }) => {
    const params = useLocalSearchParams<{ service?: string; step?: string }>();
    const service = serviceOf(params.service);
    const step = Math.min(Math.max(Math.trunc(Number(params.step)) || 1, 1), GUIDE_STEPS[service]);
    const t = useTranslation();
    return (
        <>
            <Stack.Screen options={{ title: t("settings.bankEmails.guide.title", { service: MAIL_NAMES[service] }) }} />
            {service === "gmail" ? <GmailStep setup={setup} step={step} /> : <OutlookStep setup={setup} step={step} />}
        </>
    );
});

function StepProgress({ service, step }: { service: MailService; step: number }) {
    const t = useTranslation();
    const total = GUIDE_STEPS[service];
    return (
        <View className="gap-3 pt-4">
            <View className="flex-row items-center gap-3">
                <MailMark service={service} />
                <Text className="text-foreground text-body font-sans-semibold flex-1">{MAIL_NAMES[service]}</Text>
                <Text className="text-foreground text-caption font-mono">
                    {t("settings.bankEmails.stepOf", { step, total })}
                </Text>
            </View>
            <View
                accessibilityElementsHidden
                className="flex-row gap-1"
                importantForAccessibility="no-hide-descendants"
            >
                {Array.from({ length: total }, (_, index) => (
                    <View className={cn("h-[3px] flex-1", index < step ? "bg-tint" : "bg-border")} key={index} />
                ))}
            </View>
        </View>
    );
}

interface GuidePageProps {
    action: StepAction;
    body: string;
    children: ReactNode;
    service: MailService;
    step: number;
    title: string;
}

function GuidePage({ action, body, children, service, step, title }: GuidePageProps) {
    const t = useTranslation();
    const router = useRouter();
    return (
        <StepScreen
            action={action}
            link={{
                label: t("settings.bankEmails.onComputer"),
                onPress: () => router.push("/settings/integrations/emails/computer"),
            }}
        >
            <StepProgress service={service} step={step} />
            <StepHeading body={body} title={title} />
            {children}
        </StepScreen>
    );
}

function Picture({ children }: { children: ReactNode }) {
    const t = useTranslation();
    return <SettingsSection title={t("settings.bankEmails.lookFor")}>{children}</SettingsSection>;
}

function useStepper(service: MailService, step: number) {
    const router = useRouter();
    const { guide, reach } = useGuide();
    const senders = guide?.service === service ? guide.senders : [];
    const last = step === GUIDE_STEPS[service];
    return {
        furthest: guide?.service === service ? guide.step : 0,
        next: () => {
            reach(service, step + 1, senders);
            if (last) {
                router.push("/settings/integrations/emails/watch");
                return;
            }
            router.push({
                params: { service, step: String(step + 1) },
                pathname: "/settings/integrations/emails/guide",
            });
        },
        senders,
    };
}

interface StepProps {
    setup: BankEmailOn;
    step: number;
}

function GmailStep({ setup, step }: StepProps) {
    const t = useTranslation();
    const router = useRouter();
    const focused = useIsFocused();
    const { furthest, next, senders } = useStepper("gmail", step);
    const { address, forwarding, forwardingAt } = setup;
    const page = { service: "gmail", step } as const;
    const filter = gmailSenders(senders);

    // Google's answer is the only thing step 2 waits for, so its arrival opens step 3. Only once: someone who came
    // back from step 3 stays here.
    useWhen(focused && step === GMAIL_ADD_ADDRESS && furthest === GMAIL_ADD_ADDRESS && forwarding !== null, () => {
        next();
    });

    if (step === 1) {
        return (
            <GuidePage
                {...page}
                action={{ label: t("settings.bankEmails.gmail.find.next"), onPress: next }}
                body={t("settings.bankEmails.gmail.find.body")}
                title={t("settings.bankEmails.gmail.find.title")}
            >
                <Body className="pt-4">{t("settings.bankEmails.gmail.find.tab")}</Body>
                <Picture>
                    <DrawnQuickSettings />
                </Picture>
                <Note className="pt-5">{t("settings.bankEmails.website")}</Note>
            </GuidePage>
        );
    }
    if (step === GMAIL_ADD_ADDRESS) {
        return (
            <GuidePage
                {...page}
                action={
                    // The code expires within the hour, so someone back later finds only that Google once wrote.
                    furthest > GMAIL_ADD_ADDRESS || forwardingAt !== null
                        ? { label: t("common.next"), onPress: next }
                        : {
                              label: t("settings.bankEmails.gmail.open"),
                              onPress: () => openInAppBrowser(GMAIL_URL),
                              secondary: true,
                          }
                }
                body={t("settings.bankEmails.gmail.add.body")}
                title={t("settings.bankEmails.gmail.add.title")}
            >
                <View className="pt-5">
                    <CopyField label={t("settings.bankEmails.address")} value={address} />
                </View>
                <Picture>
                    <DrawnAddAddress />
                </Picture>
                <View className="gap-1.5 pt-6">
                    <View className="flex-row items-baseline justify-between gap-3">
                        <Text className="text-foreground text-body font-sans-semibold shrink">
                            {t("settings.bankEmails.gmail.add.waiting")}
                        </Text>
                        <SectionLink
                            label={t("settings.bankEmails.gmail.add.nothing")}
                            onPress={() =>
                                router.push({
                                    params: { topic: "google" },
                                    pathname: "/settings/integrations/emails/trouble",
                                })
                            }
                        />
                    </View>
                    <Note>
                        {t(
                            forwardingAt === null
                                ? "settings.bankEmails.gmail.add.willShow"
                                : "settings.bankEmails.gmail.add.answered"
                        )}
                    </Note>
                </View>
            </GuidePage>
        );
    }
    if (step === 3) {
        return <GmailConfirm next={next} page={page} setup={setup} />;
    }
    if (senders.length === 0) {
        return <Redirect href="/settings/integrations/emails/senders?service=gmail" />;
    }
    if (step === 4) {
        return (
            <GuidePage
                {...page}
                action={{ label: t("settings.bankEmails.gmail.filter.next"), onPress: next }}
                body={t("settings.bankEmails.gmail.filter.body")}
                title={t("settings.bankEmails.gmail.filter.title")}
            >
                <View className="pt-5">
                    <CopyField label={t("settings.bankEmails.gmail.filter.field")} value={filter} />
                </View>
                <Picture>
                    <DrawnSearchOptions senders={filter} />
                </Picture>
                <Body className="pt-5">{t("settings.bankEmails.gmail.filter.then")}</Body>
            </GuidePage>
        );
    }
    return (
        <GuidePage
            {...page}
            action={{ label: t("settings.bankEmails.watch"), onPress: next }}
            body={t("settings.bankEmails.gmail.forward.body")}
            title={t("settings.bankEmails.gmail.forward.title")}
        >
            <Note className="pt-4">{t("settings.bankEmails.gmail.keepOff")}</Note>
            <Picture>
                <DrawnForwardTo address={address} senders={filter} />
            </Picture>
            <Note className="pt-5">{t("settings.bankEmails.onlyNew")}</Note>
        </GuidePage>
    );
}

function GmailConfirm({
    next,
    page,
    setup,
}: {
    next: () => void;
    page: { service: "gmail"; step: number };
    setup: BankEmailOn;
}) {
    const t = useTranslation();
    const { address, forwarding } = setup;
    const code = forwarding?.code ?? null;
    const link = forwarding?.link ?? null;
    const onward = { label: t("settings.bankEmails.gmail.code.next"), onPress: next };

    if (code !== null) {
        return (
            <GuidePage
                {...page}
                action={onward}
                body={t("settings.bankEmails.gmail.code.body")}
                title={t("settings.bankEmails.gmail.code.title")}
            >
                <View className="gap-2 pt-5">
                    <CopyField label={t("settings.bankEmails.gmail.code.field")} value={code} />
                    <RequestedBy setup={setup} />
                </View>
                <Picture>
                    <DrawnVerify address={address} code={code} />
                </Picture>
                <Body className="pt-5">{t("settings.bankEmails.gmail.keepOff")}</Body>
            </GuidePage>
        );
    }
    if (link !== null) {
        return (
            <GuidePage
                {...page}
                action={onward}
                body={t("settings.bankEmails.gmail.link.body")}
                title={t("settings.bankEmails.gmail.link.title")}
            >
                <SettingsSection title={t("settings.bankEmails.gmail.link.section")}>
                    <View className="gap-2 pt-3">
                        <CopyField label={t("settings.bankEmails.address")} value={address} />
                        <RequestedBy setup={setup} />
                        <SectionLink
                            label={t("settings.bankEmails.gmail.link.open")}
                            onPress={() => openInAppBrowser(link)}
                        />
                    </View>
                </SettingsSection>
                <Body className="pt-5">{t("settings.bankEmails.gmail.link.then")}</Body>
                <Note className="pt-3">{t("settings.bankEmails.gmail.keepOff")}</Note>
            </GuidePage>
        );
    }
    // The code lives an hour. Someone who already used it only needs the way on.
    return (
        <GuidePage
            {...page}
            action={onward}
            body={t("settings.bankEmails.gmail.gone.body")}
            title={t("settings.bankEmails.gmail.gone.title")}
        >
            <View className="pt-5">
                <CopyField label={t("settings.bankEmails.address")} value={address} />
            </View>
            <Note className="pt-4">{t("settings.bankEmails.gmail.keepOff")}</Note>
        </GuidePage>
    );
}

/** Anyone who learns the address could ask Gmail to forward to it, so the asking account is named. */
function RequestedBy({ setup }: { setup: BankEmailOn }) {
    const t = useTranslation();
    const account = setup.forwarding?.requestedBy ?? null;
    return account === null ? null : <Note>{t("settings.bankEmails.gmail.requestedBy", { account })}</Note>;
}

function OutlookStep({ setup, step }: StepProps) {
    const t = useTranslation();
    const { next, senders } = useStepper("outlook", step);
    const page = { service: "outlook", step } as const;
    const ruleName = t("settings.bankEmails.outlook.name.value");
    const sender = senders[0] ?? "";

    if (step === 1) {
        return (
            <GuidePage
                {...page}
                action={{ label: t("settings.bankEmails.gmail.code.next"), onPress: next }}
                body={t("settings.bankEmails.outlook.name.body")}
                title={t("settings.bankEmails.outlook.name.title")}
            >
                <View className="gap-2 pt-5">
                    <Text className="text-foreground text-subtitle font-sans-semibold">
                        {t("settings.bankEmails.outlook.name.field")}
                    </Text>
                    <CopyField label={t("settings.bankEmails.outlook.name.field")} value={ruleName} />
                </View>
                <Picture>
                    <DrawnRulesPage />
                </Picture>
                <Note className="pt-5">{t("settings.bankEmails.outlook.name.verify")}</Note>
                <Note className="pt-3">{t("settings.bankEmails.website")}</Note>
            </GuidePage>
        );
    }
    if (senders.length === 0) {
        return <Redirect href="/settings/integrations/emails/senders?service=outlook" />;
    }
    if (step === 2) {
        return (
            <GuidePage
                {...page}
                action={{ label: t("settings.bankEmails.outlook.senders.next"), onPress: next }}
                body={t("settings.bankEmails.outlook.senders.body")}
                title={t("settings.bankEmails.outlook.senders.title")}
            >
                <View className="gap-2 pt-5">
                    {senders.map((domain) => (
                        <CopyField key={domain} label={t("settings.bankEmails.gmail.filter.field")} value={domain} />
                    ))}
                </View>
                <Picture>
                    <DrawnSenderCondition ruleName={ruleName} sender={sender} />
                </Picture>
                <Note className="pt-5">{t("settings.bankEmails.outlook.senders.match")}</Note>
            </GuidePage>
        );
    }
    return (
        <GuidePage
            {...page}
            action={{ label: t("settings.bankEmails.watch"), onPress: next }}
            body={t("settings.bankEmails.outlook.redirect.body")}
            title={t("settings.bankEmails.outlook.redirect.title")}
        >
            <View className="pt-5">
                <CopyField label={t("settings.bankEmails.address")} value={setup.address} />
            </View>
            <Picture>
                <DrawnRedirect sender={sender} />
            </Picture>
            <Body className="pt-5">{t("settings.bankEmails.outlook.redirect.why")}</Body>
        </GuidePage>
    );
}
