import Camera01Icon from "@hugeicons-pro/core-stroke-rounded/Camera01Icon";
import CreditCardIcon from "@hugeicons-pro/core-stroke-rounded/CreditCardIcon";
import Mic01Icon from "@hugeicons-pro/core-stroke-rounded/Mic01Icon";
import ScanIcon from "@hugeicons-pro/core-stroke-rounded/ScanIcon";
import Wallet01Icon from "@hugeicons-pro/core-stroke-rounded/Wallet01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { IconSvgElement } from "@hugeicons/react-native";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { AmountNumpad } from "@/components/amount-numpad";
import { CategoryIcon } from "@/components/category-icon";
import { FIRST_RUN_KEYPAD, FirstRun, SHORT_SCREEN_HEIGHT, UnlessAside } from "@/components/first-run";
import { Ori } from "@/components/ori";
import { StepFrame } from "@/components/ori-step/step-frame";
import { Sentence } from "@/components/sentence/sentence";
import { SentenceValue } from "@/components/sentence/sentence-value";
import { Text } from "@/components/text";
import { StepCategory } from "@/components/transaction-form/stage/step-category";
import { cn } from "@/components/tw";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency, useMeta } from "@/data/app-meta";
import { useCategoriesByNamespace } from "@/data/categories";
import type { Category } from "@/data/categories-core";
import { useLedgerZone } from "@/data/ledger-zone";
import { useNow } from "@/data/use-now";
import { formatRelativeDay } from "@/domain/dates";
import { firstEntryShortcuts } from "@/domain/first-entry-category";
import { currencySymbol, formatAmount, minorUnitsFor } from "@/domain/money";
import { sameTimeYesterday } from "@/domain/transaction-form-labels";
import { useAiGate } from "@/hooks/use-ai-gate";
import { useFirstEntryDraft } from "@/hooks/use-first-entry-draft";
import { useFirstLineDoors } from "@/hooks/use-first-line-doors";
import { useOriOnboarding, useShortOnboarding } from "@/hooks/use-onboarding-arm";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { authClient } from "@/lib/auth-client";
import { useOnChange, useWhen } from "@/lib/lifecycle";
import { posthog } from "@/lib/posthog";
import { rememberAttempt } from "@/lib/research";
import { useColors } from "@/theme/use-colors";

import { seededDay } from "./first-entry-seed";
import type { FirstEntrySeed } from "./first-entry-seed";
import { LiveReceipt } from "./live-receipt";
import { OriEntryHead, ROOMY_WIDTH } from "./ori/entry-head";
import type { EntryStep } from "./ori/entry-head";
import { SHORT_STEP_PROGRESS, STEP_PROGRESS } from "./progress";
import type { EntryDoor } from "./scan-sign-in";
import { entryHeldForSignIn, holdEntryForSignIn } from "./scan-sign-in";
import { EntrySignInSheet } from "./scan-sign-in-sheet";

const SPACING = { body: "gap-5", head: "gap-7", keypad: FIRST_RUN_KEYPAD };
// Android's keys start from zero height, so without the minimum the rows above take room the keys then overflow.
const TIGHT_SPACING = { body: "gap-1", head: "ios:gap-3", keypad: `${FIRST_RUN_KEYPAD} android:min-h-46` };

type Door = "auto" | EntryDoor | "type";

function captureDoor(door: Door) {
    if (door !== "auto") {
        rememberAttempt("entry");
    }
    posthog?.capture("onboarding_first_line", { door });
}

export function OnboardingFirstEntry() {
    const seed = useLocalSearchParams<FirstEntrySeed & { scanned?: string }>();
    // A scan that saved the expense returns here only to move on, so Back from Spend skips this form.
    if (seed.scanned === "1") {
        return <Redirect href="/onboarding/spend" />;
    }
    // Remount the form when scan or voice returns a new draft.
    return (
        <FirstEntryStep
            key={`${seed.source}|${seed.amount}|${seed.categoryId}|${seed.date}|${seed.merchant}`}
            seed={seed}
        />
    );
}

const hasDraft = ({ amount, categoryId, merchant, source }: FirstEntrySeed) =>
    source === "voice" || amount !== undefined || categoryId !== undefined || merchant !== undefined;

function FirstEntryStep({ seed }: { seed: FirstEntrySeed }) {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const currency = useGlobalCurrency(db);
    const categories = useCategoriesByNamespace(db, false);
    const doors = useFirstLineDoors();
    const gate = useAiGate();
    const [step, setStep] = useState<EntryStep>("amount");
    const short = useShortOnboarding();
    const ori = useOriOnboarding();
    const zone = useLedgerZone(db);
    const now = new Date(useNow());
    // Null follows the clock. The other arms never show a day, so they always save today.
    const [pickedDate, setPickedDate] = useState(() => (ori ? seededDay(seed, now, zone) : null));
    const { priorities } = useMeta(db, "onboardingPicks");
    const shortcuts = ori ? firstEntryShortcuts(categories, now.getHours(), priorities) : [];
    const [typing, setTyping] = useState(!short || hasDraft(seed));
    const [signInDoor, setSignInDoor] = useState<EntryDoor | null>(null);
    const { height } = useWindowDimensions();
    const tight = height < SHORT_SCREEN_HEIGHT;
    const spacing = ori && tight ? TIGHT_SPACING : SPACING;
    const [hop, setHop] = useState(0);
    const { amount, category, clearFailure, failed, figure, ready, save, saving, setAmount, setPickedId } =
        useFirstEntryDraft({
            categories,
            currency,
            date: pickedDate ?? undefined,
            db,
            onSaved: () => router.replace("/onboarding/spend"),
            // The first category they chose to watch is the likeliest one, and one tap changes it.
            seed: { ...seed, categoryId: seed.categoryId ?? shortcuts[0]?.id },
            source: short && seed.source === "voice" ? "voice" : "onboarding",
        });

    const hasAmount = figure > 0;
    const pose = hasAmount ? "idea" : "thinking";
    useOnChange([hasAmount], ([typed], [before]) => {
        if (typed && !before) {
            if (hop === 0) {
                captureDoor("type");
            }
            setHop((count) => count + 1);
        }
    });

    const closeSignIn = () => {
        holdEntryForSignIn(null);
        setSignInDoor(null);
    };
    const openEntry = (door: EntryDoor) => {
        // Back, a declined consent sheet or a failed capture all return to the editable sentence.
        setTyping(true);
        router.push(door === "voice" ? "/onboarding/voice" : "/onboarding/scan");
    };
    useWhen(gate === "signed-in" && entryHeldForSignIn() !== null, () => {
        const door = entryHeldForSignIn();
        if (door !== null) {
            closeSignIn();
            openEntry(door);
        }
    });

    const capture = (door: EntryDoor) => {
        captureDoor(door);
        if (gate === "signed-in" || (door === "scan" && authClient === null)) {
            openEntry(door);
            return;
        }
        setSignInDoor(door);
    };

    const later = () => {
        if (saving) {
            return;
        }
        clearFailure();
        posthog?.capture("onboarding_first_entry", { outcome: "skipped" });
        router.push("/onboarding/spend");
    };

    const liveEntry = hasAmount ? formatAmount(figure, currency, true, language) : "";

    const otherDoors =
        doors.auto || doors.scan ? (
            <OtherDoors
                long={typing}
                onAuto={
                    doors.auto
                        ? () => {
                              captureDoor("auto");
                              router.push("/onboarding/auto-log");
                          }
                        : undefined
                }
                onScan={doors.scan ? () => capture("scan") : undefined}
            />
        ) : null;
    const pickCategory = (id: string) => {
        setPickedId(id);
        setStep("amount");
    };
    const skip = { label: t("onboarding.firstEntry.later"), onPress: later };
    const title = t("onboarding.firstEntry.title");
    const signIn = (
        <EntrySignInSheet
            client={authClient}
            door={signInDoor ?? "scan"}
            onOpenChange={(open) => {
                if (!open) {
                    closeSignIn();
                }
            }}
            onType={() => {
                closeSignIn();
                setTyping(true);
            }}
            open={signInDoor !== null}
        />
    );

    // Voice needs the same cloud sign-in as scan, so a device that can't offer scan starts on the typed sentence.
    if (!typing && doors.scan) {
        return (
            <>
                <FirstRun layout="plain" progress={SHORT_STEP_PROGRESS["first-entry"]} skip={skip} title={title}>
                    <ScrollView alwaysBounceVertical={false} className="flex-1" contentContainerClassName="grow">
                        <VoicePrompt
                            currency={currency}
                            onDictate={() => capture("voice")}
                            onType={() => setTyping(true)}
                        />
                        {otherDoors ? <View className="border-fr-rule border-t pt-2">{otherDoors}</View> : null}
                    </ScrollView>
                </FirstRun>
                {signIn}
            </>
        );
    }

    return (
        <>
            <StepFrame
                action={{
                    disabled: !ready || saving,
                    ...saveLabel({ category: hasAmount ? category : null, ori, t }),
                    onPress: save,
                }}
                aside={
                    <LiveReceipt
                        live={{ label: category?.name ?? undefined, value: liveEntry }}
                        ori={{ hop, pose }}
                        through="entry"
                    />
                }
                error={failed ? t("transaction.save.failedBody") : null}
                layout="plain"
                oriTitle={t("onboarding.ori.firstEntry.title")}
                progress={short ? SHORT_STEP_PROGRESS["first-entry"] : STEP_PROGRESS["first-entry"]}
                skip={skip}
                step="first-entry"
                title={title}
            >
                <ScrollView
                    alwaysBounceVertical={false}
                    className="flex-1"
                    contentContainerClassName={cn("grow", spacing.body)}
                >
                    {ori ? (
                        <View className={cn("grow", spacing.head)}>
                            <OriEntryHead
                                categories={categories}
                                category={category}
                                currency={currency}
                                dayLabel={formatRelativeDay(pickedDate ?? now, now, language, zone)}
                                figure={figure}
                                hop={hop}
                                onCategory={pickCategory}
                                onDay={() => setPickedDate(pickedDate === null ? sameTimeYesterday(now, zone) : null)}
                                onStep={setStep}
                                pose={pose}
                                returnedId={seed.categoryId ?? null}
                                shortcuts={shortcuts}
                                step={step}
                            />
                            {otherDoors}
                        </View>
                    ) : (
                        <View className={cn("grow gap-5", !tight && "pt-8")}>
                            <View className="flex-row items-end gap-3">
                                <UnlessAside>
                                    <Ori hop={hop} pose={pose} size={84} />
                                </UnlessAside>
                                <View className="flex-1">
                                    <EntrySentence
                                        category={category}
                                        currency={currency}
                                        figure={figure}
                                        onStep={setStep}
                                        step={step}
                                    />
                                </View>
                            </View>
                            {otherDoors}
                        </View>
                    )}
                    {step === "category" ? (
                        <StepCategory
                            categories={categories}
                            onSelect={(next) => pickCategory(next.id)}
                            selectedId={category?.id ?? null}
                        />
                    ) : (
                        <View className={spacing.keypad}>
                            <AmountNumpad
                                code={currency}
                                fill
                                minorUnits={minorUnitsFor(currency)}
                                onChange={setAmount}
                                showDisplay={false}
                                value={amount}
                            />
                        </View>
                    )}
                </ScrollView>
            </StepFrame>
            {signIn}
        </>
    );
}

function saveLabel({ category, ori, t }: { category: Category | null; ori: boolean; t: TranslateFn }) {
    if (!ori) {
        return { label: t("common.save") };
    }
    return category === null
        ? { label: t("onboarding.firstEntry.save") }
        : { label: t("onboarding.firstEntry.saveIn", { category: category.name ?? "" }), oneLine: true };
}

function EntrySentence({
    category,
    currency,
    figure,
    onStep,
    step,
}: {
    category: ReturnType<typeof useFirstEntryDraft>["category"];
    currency: string;
    figure: number;
    onStep: (step: EntryStep) => void;
    step: EntryStep;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    return (
        <Sentence<"amount" | "category">
            slots={{
                amount: (
                    <SentenceValue
                        accessibilityLabel={t("transaction.field.amount")}
                        active={step === "amount"}
                        figure={{ amount: figure, code: currency }}
                        onPress={() => onStep("amount")}
                        swapKey="amount"
                        value={formatAmount(figure, currency, true, language)}
                    />
                ),
                category:
                    category === null ? null : (
                        <SentenceValue
                            accessibilityLabel={t("transaction.field.category")}
                            active={step === "category"}
                            onPress={() => onStep("category")}
                            value={category.name ?? ""}
                        >
                            <CategoryIcon color={category.color ?? colors.foreground} name={category.icon} size={20} />
                        </SentenceValue>
                    ),
            }}
            template={t("onboarding.firstEntry.sentence")}
        />
    );
}

function VoicePrompt({ currency, onDictate, onType }: { currency: string; onDictate: () => void; onType: () => void }) {
    const t = useTranslation();
    const { height } = useWindowDimensions();
    // SAFETY: the first-run background is defined in both schemes.
    const [ground] = useCSSVariable(["--color-fr-ground"]) as [string];
    return (
        <View className="grow items-center justify-center gap-3 py-4">
            <Ori pose="thinking" size={height < SHORT_SCREEN_HEIGHT ? 96 : 146} />
            <Sentence<"amount" | "category">
                slots={{
                    amount: (
                        <Text className="text-fr-vermilion font-sans-semibold text-[26px]">
                            {currencySymbol(currency)}__
                        </Text>
                    ),
                    category: <Text className="text-fr-vermilion font-sans-semibold text-[26px]">__</Text>,
                }}
                template={t("onboarding.firstEntry.example")}
                textClassName="text-fr-ink font-sans-semibold text-[26px] leading-[38px] tracking-tight"
            />
            <Pressable
                accessibilityRole="button"
                className="items-center gap-2 pt-4 active:opacity-60"
                onPress={onDictate}
            >
                <View className="bg-fr-ink size-25 items-center justify-center rounded-full">
                    <HugeiconsIcon icon={Mic01Icon} color={ground} size={44} />
                </View>
                <Text className="text-body text-fr-ink font-sans-semibold">{t("onboarding.firstEntry.dictate")}</Text>
            </Pressable>
            <Button className="rounded-full" onPress={onType} variant="ghost">
                <Text className="font-sans-medium text-body text-fr-ink">{t("onboarding.firstEntry.shortType")}</Text>
            </Button>
        </View>
    );
}

function OtherDoors({ long, onAuto, onScan }: { long: boolean; onAuto?: () => void; onScan?: () => void }) {
    const t = useTranslation();
    const ori = useOriOnboarding();
    const { width } = useWindowDimensions();
    // SAFETY: declared in global.css for both schemes, so it always resolves.
    const [ink] = useCSSVariable(["--color-fr-ink"]) as [string];
    // Two lines of doors would take the Ori step's keypad room on a narrow phone.
    const longAuto = ori ? width >= ROOMY_WIDTH : long;
    return (
        <View className={cn("flex-row flex-wrap justify-center gap-y-2", ori ? "gap-x-2" : "gap-x-5")}>
            {onScan ? (
                <DoorButton
                    className={ori ? "px-1.5 py-1" : undefined}
                    color={ink}
                    icon={ori ? ScanIcon : Camera01Icon}
                    label={t(long && !ori ? "onboarding.firstEntry.scan" : "onboarding.firstEntry.shortScan")}
                    onPress={onScan}
                />
            ) : null}
            {onAuto ? (
                <DoorButton
                    className={ori ? "px-1.5 py-1" : undefined}
                    color={ink}
                    icon={ori ? CreditCardIcon : Wallet01Icon}
                    label={t(longAuto ? "onboarding.firstEntry.auto" : "onboarding.firstEntry.shortAuto")}
                    onPress={onAuto}
                />
            ) : null}
        </View>
    );
}

function DoorButton({
    className,
    color,
    icon,
    label,
    onPress,
}: {
    className?: string;
    color: string;
    icon: IconSvgElement;
    label: string;
    onPress: () => void;
}) {
    return (
        <Button
            className={cn("rounded-full", className)}
            onPress={onPress}
            size="sm"
            startContent={<HugeiconsIcon color={color} icon={icon} size={18} strokeWidth={1.9} />}
            variant="ghost"
        >
            <Text className="font-sans-medium text-body text-fr-ink">{label}</Text>
        </Button>
    );
}
