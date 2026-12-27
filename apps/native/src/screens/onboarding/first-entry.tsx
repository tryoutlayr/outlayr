import Camera01Icon from "@hugeicons-pro/core-stroke-rounded/Camera01Icon";
import Mic01Icon from "@hugeicons-pro/core-stroke-rounded/Mic01Icon";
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
import { currencySymbol, formatAmount, minorUnitsFor } from "@/domain/money";
import { useAiGate } from "@/hooks/use-ai-gate";
import { useFirstEntryDraft } from "@/hooks/use-first-entry-draft";
import { useFirstLineDoors } from "@/hooks/use-first-line-doors";
import { useOriOnboarding, useShortOnboarding } from "@/hooks/use-onboarding-arm";
import { useLanguage, useTranslation } from "@/i18n/context";
import { authClient } from "@/lib/auth-client";
import { useOnChange, useWhen } from "@/lib/lifecycle";
import { posthog } from "@/lib/posthog";
import { rememberAttempt } from "@/lib/research";
import { useColors } from "@/theme/use-colors";

import type { FirstEntrySeed } from "./first-entry-seed";
import { LiveReceipt } from "./live-receipt";
import { SHORT_STEP_PROGRESS, STEP_PROGRESS } from "./progress";
import type { EntryDoor } from "./scan-sign-in";
import { entryHeldForSignIn, holdEntryForSignIn } from "./scan-sign-in";
import { EntrySignInSheet } from "./scan-sign-in-sheet";

type Door = "auto" | EntryDoor | "type";

function captureDoor(door: Door) {
    if (door !== "auto") {
        rememberAttempt("entry");
    }
    posthog?.capture("onboarding_first_line", { door });
}

type EntryStep = "amount" | "category";

export function OnboardingFirstEntry() {
    const seed = useLocalSearchParams<FirstEntrySeed & { scanned?: string }>();
    const ori = useOriOnboarding();
    const [watched] = useMeta(useDatabase(), "onboardingPicks").priorities;
    // A scan that saved the expense returns here only to move on, so Back from Spend skips this form.
    if (seed.scanned === "1") {
        return <Redirect href="/onboarding/spend" />;
    }
    // Remount the form when scan or voice returns a new draft.
    return (
        <FirstEntryStep
            key={`${seed.source}|${seed.amount}|${seed.categoryId}|${seed.merchant}`}
            seed={seed}
            watched={ori ? watched : undefined}
        />
    );
}

function FirstEntryStep({ seed, watched }: { seed: FirstEntrySeed; watched: string | undefined }) {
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
    const [typing, setTyping] = useState(
        !short ||
            seed.source === "voice" ||
            seed.amount !== undefined ||
            seed.categoryId !== undefined ||
            seed.merchant !== undefined
    );
    const [signInDoor, setSignInDoor] = useState<EntryDoor | null>(null);
    const { height } = useWindowDimensions();
    // The two-line ori title leaves a short screen room for the keypad or for her, not both.
    const tight = useOriOnboarding() && height < SHORT_SCREEN_HEIGHT;
    const [hop, setHop] = useState(0);
    // SAFETY: declared in global.css for both schemes, so it always resolves.
    const [ink] = useCSSVariable(["--color-fr-ink"]) as [string];
    const { amount, category, clearFailure, failed, figure, ready, save, saving, setAmount, setPickedId } =
        useFirstEntryDraft({
            categories,
            currency,
            db,
            onSaved: () => router.replace("/onboarding/spend"),
            // The first category they chose to watch is the likeliest one, and one tap changes it.
            seed: { ...seed, categoryId: seed.categoryId ?? watched },
            source: short && seed.source === "voice" ? "voice" : "onboarding",
        });

    const hasAmount = figure > 0;
    useOnChange([hasAmount], ([now], [before]) => {
        if (now && !before) {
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
            <View className="flex-row flex-wrap justify-center gap-x-5 gap-y-2">
                {doors.scan ? (
                    <DoorButton
                        color={ink}
                        icon={Camera01Icon}
                        label={t(typing ? "onboarding.firstEntry.scan" : "onboarding.firstEntry.shortScan")}
                        onPress={() => capture("scan")}
                    />
                ) : null}
                {doors.auto ? (
                    <DoorButton
                        color={ink}
                        icon={Wallet01Icon}
                        label={t(typing ? "onboarding.firstEntry.auto" : "onboarding.firstEntry.shortAuto")}
                        onPress={() => {
                            captureDoor("auto");
                            router.push("/onboarding/auto-log");
                        }}
                    />
                ) : null}
            </View>
        ) : null;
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
                    label: t("common.save"),
                    onPress: save,
                }}
                aside={
                    <LiveReceipt
                        live={{ label: category?.name ?? undefined, value: liveEntry }}
                        ori={{ hop, pose: hasAmount ? "idea" : "thinking" }}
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
                    contentContainerClassName={cn("grow", tight ? "gap-1" : "gap-5")}
                >
                    <View className={cn("grow", tight ? "gap-1" : "gap-5", height >= SHORT_SCREEN_HEIGHT && "pt-8")}>
                        <View className="flex-row items-end gap-3">
                            {tight ? null : (
                                <UnlessAside>
                                    <Ori hop={hop} pose={hasAmount ? "idea" : "thinking"} size={84} />
                                </UnlessAside>
                            )}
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
                    {step === "category" ? (
                        <StepCategory
                            categories={categories}
                            onSelect={(next) => {
                                setPickedId(next.id);
                                setStep("amount");
                            }}
                            selectedId={category?.id ?? null}
                        />
                    ) : (
                        <View className={FIRST_RUN_KEYPAD}>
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

function DoorButton({
    color,
    icon,
    label,
    onPress,
}: {
    color: string;
    icon: IconSvgElement;
    label: string;
    onPress: () => void;
}) {
    return (
        <Button
            className="rounded-full"
            onPress={onPress}
            size="sm"
            startContent={<HugeiconsIcon color={color} icon={icon} size={18} strokeWidth={1.9} />}
            variant="ghost"
        >
            <Text className="font-sans-medium text-body text-fr-ink">{label}</Text>
        </Button>
    );
}
