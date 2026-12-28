import CheckmarkCircle02Solid from "@hugeicons-pro/core-solid-rounded/CheckmarkCircle02Icon";
import Building03Icon from "@hugeicons-pro/core-stroke-rounded/Building03Icon";
import CheckmarkCircle02Icon from "@hugeicons-pro/core-stroke-rounded/CheckmarkCircle02Icon";
import CircleIcon from "@hugeicons-pro/core-stroke-rounded/CircleIcon";
import Search01Icon from "@hugeicons-pro/core-stroke-rounded/Search01Icon";
import Wallet01Icon from "@hugeicons-pro/core-stroke-rounded/Wallet01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Image } from "expo-image";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { CategoryIconTile } from "@/components/category-icon-tile";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import {
    LARGEST_TITLE_FONT_SCALE,
    useAccessibilityTextSize,
    useCappedLineHeight,
} from "@/hooks/use-accessibility-text-size";
import { useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { useColors } from "@/theme/use-colors";

import { Arriving } from "./ori-arrival";
import type { OriChange, OriChatViewProps, OriCompany, OriDraft, OriMoney } from "./ori-chat-props";
import { useOriMoney } from "./use-ori-money";

const CHECK_SIZE = 24;
const TILE_SIZE = 36;
/** Brings the tile to 48 points across. */
const TILE_SLOP = 6;
const CHANGE_COMPANY = "changeCompany";

/** The changes that Save would write. */
export const draftCount = ({ changes }: OriDraft) =>
    changes.filter(({ checked, problem }) => checked !== false && problem === null).length;

/** Every change is still being written for the first time, so there is no count to give yet. */
export const draftArrives = ({ changes, settled }: OriDraft) => !settled && changes.every(({ touched }) => touched);

export function draftTitle(draft: OriDraft, t: TranslateFn): string {
    if (draftArrives(draft)) {
        return t("chat.arriving");
    }
    const count = draftCount(draft);
    if (count === 0) {
        return t(draft.changes.some(({ problem }) => problem === null) ? "voice.plan.which" : "voice.plan.none");
    }
    return t(draft.asks === "delete" ? "voice.plan.toDelete" : "voice.plan.toSave", { count });
}

export function OriDraftTitle({ draft }: { draft: OriDraft }) {
    const t = useTranslation();
    const lineHeight = useCappedLineHeight(27, LARGEST_TITLE_FONT_SCALE);
    return (
        <View className="border-border mx-6 border-t pt-4 pb-1">
            <Text
                accessibilityRole="header"
                className="font-sans-bold text-foreground text-[22px] tracking-[-0.4px]"
                maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                style={{ lineHeight }}
            >
                {draftTitle(draft, t)}
            </Text>
        </View>
    );
}

/** The tick fills in over its outline once it can be changed, so the row does not blink. */
function Check({ checked, settled }: { checked: boolean; settled: boolean }) {
    const colors = useColors();
    return (
        <View>
            <HugeiconsIcon
                color={colors.subtle}
                icon={checked ? CheckmarkCircle02Icon : CircleIcon}
                size={CHECK_SIZE}
                strokeWidth={1.6}
            />
            <Arriving className="absolute" value={String(settled)}>
                {checked && settled ? (
                    <HugeiconsIcon color={colors.foreground} icon={CheckmarkCircle02Solid} size={CHECK_SIZE} />
                ) : null}
            </Arriving>
        </View>
    );
}

const COMPANY_ICON = { lookingUp: Search01Icon, noPicture: Building03Icon, none: Wallet01Icon } as const;

const TILE_RADIUS = 10;

/** One box for every state, so finding the logo moves nothing. */
function CompanyTile({ company }: { company: OriCompany }) {
    const colors = useColors();
    if (company.kind === "store") {
        const { color, emoji, icon } = company.identity;
        return (
            <Arriving value={`${company.uri}:${color}:${icon ?? emoji}`}>
                <CategoryIconTile
                    color={color}
                    emoji={emoji}
                    icon={icon}
                    imageUri={company.uri}
                    radius={TILE_RADIUS}
                    size={TILE_SIZE}
                    type="solid"
                />
            </Arriving>
        );
    }
    return (
        <View style={{ height: TILE_SIZE, width: TILE_SIZE }}>
            <Arriving className="flex-1 items-center justify-center" value={company.kind}>
                {company.kind === "found" ? (
                    <Image
                        accessibilityIgnoresInvertColors
                        accessible={false}
                        contentFit="cover"
                        source={{ uri: company.uri }}
                        style={{ borderRadius: TILE_RADIUS, height: TILE_SIZE, width: TILE_SIZE }}
                    />
                ) : (
                    <HugeiconsIcon
                        color={company.kind === "lookingUp" ? colors.tint : colors.muted}
                        icon={COMPANY_ICON[company.kind]}
                        size={22}
                        strokeWidth={1.8}
                    />
                )}
            </Arriving>
        </View>
    );
}

/** What there was and what it becomes, or whichever of them has arrived. */
function moneyText({ before, money }: OriChange, format: (amount: number, code: string) => string, t: TranslateFn) {
    const worded = ({ amount, currency }: OriMoney) => (amount === null ? currency : format(amount, currency));
    if (before === null) {
        return { now: money === null ? "" : worded(money), was: null };
    }
    return money === null || money.amount === null
        ? { now: `${t("chat.before")} · ${worded(before)}`, was: null }
        : { now: worded(money), was: worded(before) };
}

function Guess({ change, onGuess }: { change: OriChange; onGuess: OriChatViewProps["on"]["guess"] }) {
    const t = useTranslation();
    const { guess, key, name } = change;
    if (guess === null) {
        return null;
    }
    const answers = [
        { label: t("voice.brand.use", { name: guess }), right: true, tone: "text-tint font-sans-semibold" },
        { label: t("voice.brand.keep", { name: name ?? "" }), right: false, tone: "text-muted font-sans-medium" },
    ];
    return (
        <View className="pb-2 pl-[84px]">
            <Text className="text-callout text-foreground font-sans-medium">
                {t("voice.brand.ask", { name: guess })}
            </Text>
            {answers.map(({ label, right, tone }) => (
                <Pressable
                    accessibilityRole="button"
                    className="android:min-h-12 min-h-11 justify-center active:opacity-60"
                    key={label}
                    onPress={() => onGuess(key, right)}
                >
                    <Text className={cn("text-callout", tone)}>{label}</Text>
                </Pressable>
            ))}
        </View>
    );
}

interface ChangeRowProps {
    change: OriChange;
    /** Right under the title, which needs no line below it. */
    first: boolean;
    on: Pick<OriChatViewProps["on"], "chooseCompany" | "guess" | "pressChange">;
    settled: boolean;
}

function Tappable({
    children,
    className,
    onPress,
}: {
    children: ReactNode;
    className?: string;
    onPress: (() => void) | null;
}) {
    return onPress === null ? (
        <View className={className}>{children}</View>
    ) : (
        <Pressable accessibilityRole="button" className={cn(className, "active:opacity-60")} onPress={onPress}>
            {children}
        </Pressable>
    );
}

function ChangeMoney({ change, className, strong }: { change: OriChange; className: string; strong: boolean }) {
    const t = useTranslation();
    const { shown } = useOriMoney();
    const { now, was } = moneyText(change, shown, t);
    const gains = strong && change.gain && (change.money?.amount ?? null) !== null;
    const tone = strong ? "text-foreground" : "text-muted";
    return (
        <View className={cn("flex-row flex-wrap items-center gap-x-1.5", className)}>
            {was === null ? null : <Text className="text-body text-muted tabular-nums">{`${was} →`}</Text>}
            {now === "" ? null : (
                <Arriving value={now}>
                    <Text
                        className={cn(
                            "text-body font-sans-semibold text-right tabular-nums",
                            gains ? "text-income" : tone
                        )}
                    >
                        {now}
                    </Text>
                </Arriving>
            )}
        </View>
    );
}

/** The store of an entry is changed with its name, not by picking a logo. */
const picksCompany = ({ company, problem }: OriChange) =>
    company !== null && company.kind !== "store" && problem === null;

/** The website tells a real company without a picture from a plain account. */
const detailOf = ({ company, detail }: OriChange) =>
    [company?.kind === "noPicture" ? company.brand.domain : null, detail].filter(Boolean).join(" · ");

function ChangeWords({ change, strong }: { change: OriChange; strong: boolean }) {
    const { name, problem } = change;
    return (
        <>
            <Arriving value={name ?? ""}>
                <Text
                    className={cn("text-body font-sans-semibold", strong ? "text-foreground" : "text-muted")}
                    numberOfLines={2}
                >
                    {/* Holds the line until the name arrives. */}
                    {name ?? "\u00A0"}
                </Text>
            </Arriving>
            <Text className="text-footnote text-muted">{detailOf(change) || "\u00A0"}</Text>
            {problem === null ? null : <Text className="text-footnote text-danger">{problem.text}</Text>}
        </>
    );
}

function ChangeBody({ change, on, settled }: Pick<ChangeRowProps, "change" | "on" | "settled">) {
    const stacked = useAccessibilityTextSize();
    const { checked, company, edit, key, problem, touched } = change;
    // While Ori writes, the ones she is on stand out. After that, the ones that will be saved do.
    const strong = problem === null && (settled ? checked !== false : touched);
    const pickable = picksCompany(change);
    return (
        <View className="min-h-[64px] flex-row items-center gap-3 py-2.5">
            {checked === null ? null : <Check checked={checked && problem === null} settled={settled} />}
            {company === null ? null : (
                <Pressable
                    accessible={false}
                    className="active:opacity-60"
                    disabled={!settled || !pickable}
                    hitSlop={TILE_SLOP}
                    onPress={() => on.chooseCompany(key)}
                >
                    <CompanyTile company={company} />
                </Pressable>
            )}
            <View className={cn("min-w-0 flex-1", stacked ? "gap-1" : "flex-row items-center gap-3")}>
                <Tappable className={cn(!stacked && "min-w-0 flex-1")} onPress={edit?.name ?? null}>
                    <ChangeWords change={change} strong={strong} />
                </Tappable>
                <Tappable
                    className={cn("android:min-h-12 min-h-11 justify-center", !stacked && "max-w-[55%]")}
                    onPress={edit?.money ?? null}
                >
                    <ChangeMoney change={change} className={stacked ? "self-start" : "justify-end"} strong={strong} />
                </Tappable>
            </View>
        </View>
    );
}

function rowRoleOf({ checked, problem }: OriChange) {
    if (problem !== null) {
        return problem.fixable ? "button" : "text";
    }
    return checked === null ? "text" : "checkbox";
}

export function OriChangeRow({ change, first, on, settled }: ChangeRowProps) {
    const t = useTranslation();
    const haptics = useHaptics();
    const { spoken } = useOriMoney();
    const { checked, edit, fields, key, name, problem } = change;
    const { now, was } = moneyText(change, spoken, t);
    const role = rowRoleOf(change);
    const presses = settled && role !== "text";
    const body = <ChangeBody change={change} on={on} settled={settled} />;
    return (
        <View className={cn("mx-6", !first && "border-border border-t")}>
            {edit === null ? (
                <Pressable
                    accessibilityActions={
                        settled && picksCompany(change)
                            ? [{ label: t("voice.brand.change"), name: CHANGE_COMPANY }]
                            : undefined
                    }
                    accessibilityLabel={[name, detailOf(change), problem?.text, was === null ? now : `${was} → ${now}`]
                        .filter(Boolean)
                        .join(", ")}
                    accessibilityRole={role}
                    accessibilityState={
                        role === "checkbox" ? { checked: checked === true, disabled: !presses } : undefined
                    }
                    className={cn(presses && "active:opacity-60")}
                    onAccessibilityAction={({ nativeEvent }) => {
                        if (nativeEvent.actionName === CHANGE_COMPANY) {
                            on.chooseCompany(key);
                        }
                    }}
                    onPress={
                        presses
                            ? () => {
                                  haptics("selection");
                                  on.pressChange(key);
                              }
                            : undefined
                    }
                >
                    {body}
                </Pressable>
            ) : (
                body
            )}
            {settled && checked !== false ? <Guess change={change} onGuess={on.guess} /> : null}
            <Arriving value={String(settled)}>{fields}</Arriving>
        </View>
    );
}
