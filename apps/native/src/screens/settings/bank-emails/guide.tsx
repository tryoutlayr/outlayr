import { useIsFocused, useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { View } from "react-native";

import { useArea } from "@/components/settings/area-context";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import type { BankEmailOn } from "@/domain/bank-email";
import { GMAIL_ADD_ADDRESS, gmailSenders, GUIDE_STEPS } from "@/domain/bank-email-guide";
import type { MailService } from "@/domain/bank-email-guide";
import { LARGEST_TITLE_FONT_SCALE, useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useTranslation } from "@/i18n/context";
import { openInAppBrowser } from "@/lib/app-handoff";
import { useWhen } from "@/lib/lifecycle";
import { PageRedirect, usePageRouter } from "@/navigation/page-router";
import { withAlpha } from "@/theme/shade";

import { DrawnAddAddress, DrawnForwardTo, DrawnQuickSettings, DrawnSearchOptions, DrawnVerify } from "./drawn-gmail";
import { DrawnRedirect, DrawnRulesPage, DrawnSenderCondition } from "./drawn-outlook";
import { withAddress } from "./gate";
import { useGuide } from "./guide-place";
import { CardText, CenteredLink, CopyCard, CopyRow, MAIL_NAMES, MailLogo, Note, StepScreen } from "./parts";
import type { StepAction } from "./parts";
import { serviceOf } from "./senders";

/** The steps still ahead, on the progress line. */
const AHEAD_ALPHA = 0.24;
/** The cap `AreaPicture` has on its own caption, so a line never outgrows the title beside it. */
const LARGEST_LINE_FONT_SCALE = 2;

const GMAIL_URL = "https://mail.google.com/mail/u/0/#settings/fwdandpop";

export const BankEmailGuideStep = withAddress(({ setup }) => {
    const params = useLocalSearchParams<{ service?: string; step?: string }>();
    const service = serviceOf(params.service);
    const step = Math.min(Math.max(Math.trunc(Number(params.step)) || 1, 1), GUIDE_STEPS[service]);
    return service === "gmail" ? <GmailStep setup={setup} step={step} /> : <OutlookStep setup={setup} step={step} />;
});

/** What to do now, over how far along the guide is. */
function StepTop({ body, service, step, title }: Pick<GuidePageProps, "body" | "service" | "step" | "title">) {
    const t = useTranslation();
    const { ink } = useArea();
    const largeText = useAccessibilityTextSize();
    const total = GUIDE_STEPS[service];
    return (
        <View>
            <View className="flex-row items-start gap-3">
                <View className="flex-1 gap-0.5">
                    <Text
                        className="text-footnote font-sans-bold"
                        maxFontSizeMultiplier={LARGEST_LINE_FONT_SCALE}
                        style={{ color: ink }}
                    >
                        {t("settings.bankEmails.stepOf", { step, total })}
                    </Text>
                    <Text
                        accessibilityRole="header"
                        className="font-sans-bold text-title"
                        maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                        style={{ color: ink }}
                    >
                        {title}
                    </Text>
                </View>
                {largeText ? null : (
                    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                        <MailLogo service={service} />
                    </View>
                )}
            </View>
            <Text
                className="text-caption font-sans-semibold pt-1"
                maxFontSizeMultiplier={LARGEST_LINE_FONT_SCALE}
                style={{ color: ink }}
            >
                {body}
            </Text>
            <View
                accessibilityElementsHidden
                className="flex-row gap-1.5 pt-3"
                importantForAccessibility="no-hide-descendants"
            >
                {Array.from({ length: total }, (_, index) => (
                    <View
                        className="h-1 flex-1 rounded-full"
                        key={index}
                        style={{ backgroundColor: index < step ? ink : withAlpha(ink, AHEAD_ALPHA) }}
                    />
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
    const router = usePageRouter();
    return (
        <StepScreen
            action={action}
            header={<StepTop body={body} service={service} step={step} title={title} />}
            link={{
                label: t("settings.bankEmails.onComputer"),
                onPress: () => router.push("/settings/integrations/emails/computer"),
            }}
            title={t("settings.bankEmails.guide.title", { service: MAIL_NAMES[service] })}
        >
            {children}
        </StepScreen>
    );
}

function Picture({ children }: { children: ReactNode }) {
    const t = useTranslation();
    return <SettingsCard title={t("settings.bankEmails.lookFor")}>{children}</SettingsCard>;
}

function useStepper(service: MailService, step: number) {
    const router = usePageRouter();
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
    const router = usePageRouter();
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
                <Picture>
                    <DrawnQuickSettings />
                </Picture>
                <Note strong>{t("settings.bankEmails.gmail.find.tab")}</Note>
                <Note>{t("settings.bankEmails.website")}</Note>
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
                          }
                }
                body={t("settings.bankEmails.gmail.add.body")}
                title={t("settings.bankEmails.gmail.add.title")}
            >
                <Picture>
                    <DrawnAddAddress />
                </Picture>
                <CopyCard label={t("settings.bankEmails.address")} value={address} />
                <SettingsCard>
                    <CardText
                        detail={t(
                            forwardingAt === null
                                ? "settings.bankEmails.gmail.add.willShow"
                                : "settings.bankEmails.gmail.add.answered"
                        )}
                        title={t("settings.bankEmails.gmail.add.waiting")}
                    />
                </SettingsCard>
                <CenteredLink
                    label={t("settings.bankEmails.gmail.add.nothing")}
                    onPress={() =>
                        router.push({ params: { topic: "google" }, pathname: "/settings/integrations/emails/trouble" })
                    }
                />
            </GuidePage>
        );
    }
    if (step === 3) {
        return <GmailConfirm next={next} page={page} setup={setup} />;
    }
    if (senders.length === 0) {
        return <PageRedirect href="/settings/integrations/emails/senders?service=gmail" />;
    }
    if (step === 4) {
        return (
            <GuidePage
                {...page}
                action={{ label: t("settings.bankEmails.gmail.filter.next"), onPress: next }}
                body={t("settings.bankEmails.gmail.filter.body")}
                title={t("settings.bankEmails.gmail.filter.title")}
            >
                <Picture>
                    <DrawnSearchOptions senders={filter} />
                </Picture>
                <CopyCard label={t("settings.bankEmails.gmail.filter.field")} value={filter} />
                <Note strong>{t("settings.bankEmails.gmail.filter.then")}</Note>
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
            <Picture>
                <DrawnForwardTo address={address} senders={filter} />
            </Picture>
            <Note strong>{t("settings.bankEmails.gmail.keepOff")}</Note>
            <Note>{t("settings.bankEmails.onlyNew")}</Note>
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
    // Anyone who learns the address could ask Gmail to forward to it, so the asking account is named.
    const account = forwarding?.requestedBy ?? null;
    const requestedBy = account === null ? undefined : t("settings.bankEmails.gmail.requestedBy", { account });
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
                <Picture>
                    <DrawnVerify address={address} code={code} />
                </Picture>
                <CopyCard footer={requestedBy} label={t("settings.bankEmails.gmail.code.field")} value={code} />
                <Note strong>{t("settings.bankEmails.gmail.keepOff")}</Note>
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
                <SettingsCard footer={requestedBy} title={t("settings.bankEmails.gmail.link.section")}>
                    <CopyRow label={t("settings.bankEmails.address")} value={address} />
                </SettingsCard>
                <CenteredLink label={t("settings.bankEmails.gmail.link.open")} onPress={() => openInAppBrowser(link)} />
                <Note strong>{t("settings.bankEmails.gmail.link.then")}</Note>
                <Note>{t("settings.bankEmails.gmail.keepOff")}</Note>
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
            <CopyCard label={t("settings.bankEmails.address")} value={address} />
            <Note>{t("settings.bankEmails.gmail.keepOff")}</Note>
        </GuidePage>
    );
}

function OutlookStep({ setup, step }: StepProps) {
    const t = useTranslation();
    const { next, senders } = useStepper("outlook", step);
    const page = { service: "outlook", step } as const;
    const sender = senders[0] ?? "";

    if (step === 1) {
        return (
            <GuidePage
                {...page}
                action={{ label: t("settings.bankEmails.gmail.code.next"), onPress: next }}
                body={t("settings.bankEmails.outlook.name.body")}
                title={t("settings.bankEmails.outlook.name.title")}
            >
                <Picture>
                    <DrawnRulesPage />
                </Picture>
                <CopyCard
                    label={t("settings.bankEmails.outlook.name.field")}
                    value={t("settings.bankEmails.outlook.name.value")}
                />
                <Note>{t("settings.bankEmails.outlook.name.verify")}</Note>
                <Note>{t("settings.bankEmails.website")}</Note>
            </GuidePage>
        );
    }
    if (senders.length === 0) {
        return <PageRedirect href="/settings/integrations/emails/senders?service=outlook" />;
    }
    if (step === 2) {
        return (
            <GuidePage
                {...page}
                action={{ label: t("settings.bankEmails.outlook.senders.next"), onPress: next }}
                body={t("settings.bankEmails.outlook.senders.body")}
                title={t("settings.bankEmails.outlook.senders.title")}
            >
                <Picture>
                    <DrawnSenderCondition sender={sender} />
                </Picture>
                <SettingsCard
                    footer={t("settings.bankEmails.outlook.senders.match")}
                    title={t("settings.bankEmails.gmail.filter.field")}
                >
                    {senders.map((domain) => (
                        <CopyRow key={domain} label={t("settings.bankEmails.gmail.filter.field")} value={domain} />
                    ))}
                </SettingsCard>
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
            <Picture>
                <DrawnRedirect />
            </Picture>
            <CopyCard label={t("settings.bankEmails.address")} value={setup.address} />
            <Note strong>{t("settings.bankEmails.outlook.redirect.why")}</Note>
        </GuidePage>
    );
}
