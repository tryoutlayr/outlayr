import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import { BottomSheetTextInput } from "@expo/ui/community/bottom-sheet";
import Add01Icon from "@hugeicons-pro/core-stroke-rounded/Add01Icon";
import Delete01Icon from "@hugeicons-pro/core-stroke-rounded/Delete01Icon";
import Link01Icon from "@hugeicons-pro/core-stroke-rounded/Link01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Button } from "panelui-native/components/button";
import { useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { CurrencyPickerSheet } from "@/components/currency-picker-sheet";
import { Text, ROUNDED } from "@/components/text";
import type { CalculatorProfile } from "@/data/calculator-profiles";
import { PAGO_MOVIL, suggestedCurrency } from "@/domain/calculator-share";
import type { CalculatorShareFormat } from "@/domain/calculator-share";
import { newId } from "@/domain/ids";
import { matchingBanks, pagoMovilBank, pagoMovilDetails } from "@/domain/pago-movil";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { ShareFormat } from "./share-format";

const DOCUMENT_TYPES = ["V", "E", "J", "G", "P"] as const;

interface ProfileEditorProps {
    onCancel: () => void;
    onDelete: (profile: CalculatorProfile) => void;
    onSave: (profile: CalculatorProfile) => void;
    profile: CalculatorProfile | null;
    saving: boolean;
    saveError: string | null;
}

interface EditableField {
    label: string;
    value: string;
}

interface SplitDocument {
    number: string;
    type: string;
}

function isDocumentType(value: string): value is (typeof DOCUMENT_TYPES)[number] {
    return DOCUMENT_TYPES.some((type) => type === value);
}

function splitDocument(value: string): SplitDocument {
    const [head = "", ...rest] = value.split("-");
    if (isDocumentType(head)) {
        return { number: rest.join("-"), type: head };
    }
    return { number: value, type: "V" };
}

export function ProfileEditor({ onCancel, onDelete, onSave, profile, saving, saveError }: ProfileEditorProps) {
    const t = useTranslation();
    const colors = useColors();
    const mobile = profile?.method === PAGO_MOVIL ? profile.fields : [];
    const initialDocument = splitDocument(mobile[1]?.value ?? "");
    const [method, setMethod] = useState<"other" | "pagoMovil">(
        profile !== null && profile.method !== PAGO_MOVIL ? "other" : "pagoMovil"
    );
    const [name, setName] = useState(profile?.name ?? "");
    const [bank, setBank] = useState(mobile[0]?.value ?? "");
    const [documentType, setDocumentType] = useState(initialDocument.type);
    const [documentNumber, setDocumentNumber] = useState(initialDocument.number);
    const [phone, setPhone] = useState(mobile[2]?.value ?? "");
    const [otherMethod, setOtherMethod] = useState(profile?.method === PAGO_MOVIL ? "" : (profile?.method ?? ""));
    const [fields, setFields] = useState<EditableField[]>(() => {
        if (profile === null || profile.method === PAGO_MOVIL) {
            return [
                { label: t("calculator.profile.holder"), value: "" },
                { label: t("calculator.profile.alias"), value: "" },
            ];
        }
        return profile.fields.map((field) => ({ ...field }));
    });
    const [extras, setExtras] = useState<EditableField[]>(() =>
        profile !== null && profile.method === PAGO_MOVIL ? profile.fields.slice(3).map((field) => ({ ...field })) : []
    );
    const [preferredCurrency, setPreferredCurrency] = useState<string | null | undefined>(
        profile !== null && profile.method !== PAGO_MOVIL ? profile.preferredCurrency : undefined
    );
    const [shareFormat, setShareFormat] = useState<CalculatorShareFormat>(profile?.shareFormat ?? "text");
    const [error, setError] = useState<string | null>(null);

    const currencyRef = useRef<BottomSheetModal>(null);
    const [choosingBank, setChoosingBank] = useState(false);
    const bankMatches = choosingBank ? matchingBanks(bank) : [];

    const cleanExtras = extras
        .map((field) => ({ label: field.label.trim(), value: field.value.trim() }))
        .filter((field) => field.label !== "" && field.value !== "");

    // Undefined keeps following the method's suggestion; an explicit null means the calculator's own currency.
    const currencyValue = preferredCurrency === undefined ? suggestedCurrency(otherMethod) : preferredCurrency;
    const canClearCurrency = preferredCurrency !== null && currencyValue !== null;

    const save = () => {
        const trimmedName = name.trim();
        if (trimmedName === "") {
            setError(t("calculator.profile.requiredName"));
            return;
        }
        const details = pagoMovilDetails(bank, `${documentType}-${documentNumber.trim()}`, phone);
        const missingOther =
            otherMethod.trim() === PAGO_MOVIL || !fields.some((field) => field.label.trim() && field.value.trim());
        const incomplete = (method === "pagoMovil" ? extras : fields).some(
            (field) => field.value.trim() && !field.label.trim()
        );
        if (incomplete || (method === "pagoMovil" ? !details : missingOther)) {
            setError(
                t(
                    method === "pagoMovil" && !pagoMovilBank(bank)
                        ? "calculator.profile.bankHint"
                        : "calculator.profile.requiredDetails"
                )
            );
            return;
        }
        let saved: CalculatorProfile;
        if (method === "pagoMovil" && details) {
            saved = {
                fields: [
                    { label: t("calculator.profile.bank"), value: details.bank },
                    {
                        label: t("calculator.profile.document"),
                        value: details.document,
                    },
                    { label: t("calculator.profile.phone"), value: details.phone },
                    ...cleanExtras,
                ],
                id: profile?.id ?? newId(),
                method: PAGO_MOVIL,
                name: trimmedName,
            };
        } else {
            const other = {
                fields: fields
                    .map((field) => ({ label: field.label.trim(), value: field.value.trim() }))
                    .filter((field) => field.label !== "" && field.value !== ""),
                id: profile?.id ?? newId(),
                method: otherMethod.trim() === "" ? t("calculator.profile.methodOther") : otherMethod.trim(),
                name: trimmedName,
                shareFormat,
            };
            saved = preferredCurrency === undefined ? other : { ...other, preferredCurrency };
        }
        setError(null);
        onSave(saved);
    };

    return (
        <View className="gap-4">
            <View>
                <Text className="text-muted text-caption font-sans-medium pb-2">{t("calculator.profile.method")}</Text>
                <View className="bg-surface flex-row rounded-xl p-1">
                    {(
                        [
                            { key: "pagoMovil", label: t("calculator.profile.methodPagoMovil") },
                            { key: "other", label: t("calculator.profile.methodOther") },
                        ] as const
                    ).map((choice) => {
                        const active = method === choice.key;
                        return (
                            <Pressable
                                accessibilityRole="radio"
                                accessibilityState={{ checked: active }}
                                className="flex-1 items-center justify-center rounded-lg py-2 active:opacity-65"
                                key={choice.key}
                                onPress={() => setMethod(choice.key)}
                                style={active ? { backgroundColor: colors.accent } : undefined}
                            >
                                <Text
                                    className="font-sans-medium text-callout"
                                    style={{ color: active ? colors.accentForeground : colors.muted }}
                                >
                                    {choice.label}
                                </Text>
                            </Pressable>
                        );
                    })}
                </View>
            </View>

            <Field
                label={t("calculator.profile.name")}
                onChange={setName}
                placeholder={t("calculator.profile.namePlaceholder")}
                value={name}
            />
            <Text className="text-muted text-caption -mt-2 font-sans">{t("calculator.profile.nameHint")}</Text>

            {method === "pagoMovil" ? (
                <>
                    <Field
                        label={t("calculator.profile.bank")}
                        onBlur={() => setChoosingBank(false)}
                        onChange={(value) => {
                            setBank(value);
                            setChoosingBank(true);
                        }}
                        placeholder={t("calculator.profile.bankPlaceholder")}
                        value={bank}
                    />
                    {bankMatches.length > 0 ? (
                        <View className="bg-surface -mt-2 overflow-hidden rounded-xl">
                            {bankMatches.map(([code, held], index) => (
                                <Pressable
                                    accessibilityRole="button"
                                    className={[
                                        "px-3.5 py-2.5 active:opacity-60",
                                        index === 0 ? "" : "border-border border-t",
                                    ].join(" ")}
                                    key={code}
                                    onPress={() => {
                                        setBank(`${code} ${held}`);
                                        setChoosingBank(false);
                                    }}
                                >
                                    <Text className="text-foreground text-callout">
                                        {code} · {held}
                                    </Text>
                                </Pressable>
                            ))}
                        </View>
                    ) : null}
                    <Text className="text-muted text-caption -mt-2 font-sans">{t("calculator.profile.bankHint")}</Text>

                    <View>
                        <Text className="text-muted text-caption font-sans-medium pb-2">
                            {t("calculator.profile.document")}
                        </Text>
                        <View className="flex-row gap-3">
                            <View className="bg-surface flex-row gap-1 rounded-xl p-1">
                                {DOCUMENT_TYPES.map((type) => {
                                    const active = documentType === type;
                                    return (
                                        <Pressable
                                            accessibilityLabel={`${t("calculator.profile.documentType")} ${type}`}
                                            accessibilityRole="radio"
                                            accessibilityState={{ checked: active }}
                                            className="items-center justify-center rounded-lg px-2.5 py-1.5 active:opacity-65"
                                            key={type}
                                            onPress={() => setDocumentType(type)}
                                            style={active ? { backgroundColor: colors.accent } : undefined}
                                        >
                                            <Text
                                                className="font-sans-medium text-callout"
                                                style={{ color: active ? colors.accentForeground : colors.muted }}
                                            >
                                                {type}
                                            </Text>
                                        </Pressable>
                                    );
                                })}
                            </View>
                            <View className="bg-surface flex-1 justify-center rounded-xl px-3.5">
                                <BottomSheetTextInput
                                    accessibilityLabel={t("calculator.profile.documentNumber")}
                                    autoCapitalize="characters"
                                    autoCorrect={false}
                                    onChangeText={setDocumentNumber}
                                    placeholder={t("calculator.profile.documentPlaceholder")}
                                    placeholderTextColor={colors.muted}
                                    style={{ color: colors.foreground, fontFamily: ROUNDED, fontSize: 17, padding: 0 }}
                                    value={documentNumber}
                                />
                            </View>
                        </View>
                    </View>

                    <Field
                        keyboardType="phone-pad"
                        label={t("calculator.profile.phone")}
                        onChange={setPhone}
                        placeholder={t("calculator.profile.phonePlaceholder")}
                        value={phone}
                    />
                    <ArbitraryFields fields={extras} onChange={setExtras} />
                </>
            ) : (
                <>
                    <Field
                        label={t("calculator.profile.paymentMethod")}
                        onChange={setOtherMethod}
                        placeholder={t("calculator.profile.paymentMethodPlaceholder")}
                        value={otherMethod}
                    />
                    <ArbitraryFields fields={fields} onChange={setFields} />
                </>
            )}

            <Text className="text-muted text-caption font-sans">{t("calculator.profile.includeHint")}</Text>

            {method === "other" ? (
                <SharePreferences
                    canClearCurrency={canClearCurrency}
                    currency={currencyValue}
                    onClearCurrency={() => setPreferredCurrency(null)}
                    onOpenCurrency={() => currencyRef.current?.present()}
                    onShareFormat={setShareFormat}
                    shareFormat={shareFormat}
                />
            ) : null}

            {error === null && saveError === null ? null : (
                <Text className="text-danger text-callout font-sans">{error ?? saveError}</Text>
            )}

            <View className="gap-2 pt-1">
                <Button className="rounded-full" disabled={saving} fullWidth onPress={save} size="lg" variant="primary">
                    {t("calculator.profile.save")}
                </Button>
                <Button className="rounded-full" onPress={onCancel} size="md" variant="ghost">
                    {t("common.cancel")}
                </Button>
                {profile === null ? null : (
                    <Button
                        className="rounded-full"
                        disabled={saving}
                        onPress={() => onDelete(profile)}
                        size="md"
                        variant="ghost"
                    >
                        {t("calculator.profile.delete")}
                    </Button>
                )}
            </View>

            {method === "other" ? (
                <CurrencyPickerSheet
                    onSelect={(code) => {
                        currencyRef.current?.dismiss();
                        setPreferredCurrency(code);
                    }}
                    ref={currencyRef}
                    selected={currencyValue ?? ""}
                />
            ) : null}
        </View>
    );
}

function SharePreferences({
    canClearCurrency,
    currency,
    onClearCurrency,
    onOpenCurrency,
    onShareFormat,
    shareFormat,
}: {
    canClearCurrency: boolean;
    currency: string | null;
    onClearCurrency: () => void;
    onOpenCurrency: () => void;
    onShareFormat: (mode: CalculatorShareFormat) => void;
    shareFormat: CalculatorShareFormat;
}) {
    const t = useTranslation();
    const currencyLabel = currency ?? t("calculator.profile.useCalculator");
    return (
        <>
            <View>
                <Text className="text-muted text-caption font-sans-medium pb-2">
                    {t("calculator.profile.currency")}
                </Text>
                <View className="bg-surface overflow-hidden rounded-xl">
                    <Pressable
                        accessibilityLabel={t("calculator.profile.currency")}
                        accessibilityRole="button"
                        accessibilityValue={{ text: currencyLabel }}
                        className="justify-center px-3.5 py-3 active:opacity-60"
                        onPress={onOpenCurrency}
                    >
                        <Text
                            adjustsFontSizeToFit
                            className="text-foreground font-sans-medium text-callout"
                            numberOfLines={1}
                        >
                            {currencyLabel}
                        </Text>
                    </Pressable>
                    {canClearCurrency ? (
                        <Pressable
                            accessibilityRole="button"
                            className="border-border border-t px-3.5 py-2.5 active:opacity-60"
                            onPress={onClearCurrency}
                        >
                            <Text className="text-tint font-sans-medium text-callout">
                                {t("calculator.profile.useCalculator")}
                            </Text>
                        </Pressable>
                    ) : null}
                </View>
            </View>

            <View>
                <Text className="text-muted text-caption font-sans-medium pb-2">{t("calculator.profile.format")}</Text>
                <ShareFormat allowDetails mode={shareFormat} onMode={onShareFormat} />
            </View>
        </>
    );
}

function ArbitraryFields({
    fields,
    onChange,
}: {
    fields: EditableField[];
    onChange: (fields: EditableField[]) => void;
}) {
    const t = useTranslation();
    const colors = useColors();
    const setField = (index: number, patch: Partial<EditableField>) => {
        onChange(fields.map((field, at) => (at === index ? { ...field, ...patch } : field)));
    };
    return (
        <>
            {fields.map((field, index) => (
                <View className="flex-row items-center gap-2" key={`field-${index}`}>
                    <View className="flex-1 flex-row flex-wrap gap-2">
                        <View className="grow basis-[156px]">
                            <Field
                                label={t("calculator.profile.fieldLabel")}
                                onChange={(value) => setField(index, { label: value })}
                                value={field.label}
                            />
                        </View>
                        <View className="grow basis-[156px]">
                            <Field
                                label={t("calculator.profile.fieldValue")}
                                onChange={(value) => setField(index, { value })}
                                value={field.value}
                            />
                        </View>
                    </View>
                    <Pressable
                        accessibilityLabel={t("calculator.profile.removeField")}
                        accessibilityRole="button"
                        className="h-11 w-8 items-center justify-center active:opacity-60"
                        hitSlop={8}
                        onPress={() => onChange(fields.filter((_, at) => at !== index))}
                    >
                        <HugeiconsIcon color={colors.muted} icon={Delete01Icon} size={19} />
                    </Pressable>
                </View>
            ))}
            <View className="flex-row gap-3">
                <TextAction
                    icon={Add01Icon}
                    label={t("calculator.profile.addField")}
                    onPress={() => onChange([...fields, { label: "", value: "" }])}
                />
                <TextAction
                    icon={Link01Icon}
                    label={t("calculator.profile.addLink")}
                    onPress={() => onChange([...fields, { label: t("calculator.profile.paymentLink"), value: "" }])}
                />
            </View>
        </>
    );
}

function Field({
    autoCapitalize,
    keyboardType,
    label,
    onChange,
    onBlur,
    placeholder,
    value,
}: {
    autoCapitalize?: "characters" | "none" | "sentences" | "words";
    keyboardType?: "default" | "phone-pad";
    label: string;
    onChange: (value: string) => void;
    onBlur?: () => void;
    placeholder?: string;
    value: string;
}) {
    const colors = useColors();
    return (
        <View className="bg-surface gap-0.5 rounded-xl px-3.5 py-2">
            <Text className="text-muted text-caption font-sans">{label}</Text>
            <BottomSheetTextInput
                accessibilityLabel={label}
                autoCapitalize={autoCapitalize}
                autoCorrect={false}
                keyboardType={keyboardType}
                onChangeText={onChange}
                onBlur={onBlur}
                placeholder={placeholder}
                placeholderTextColor={colors.muted}
                style={{ color: colors.foreground, fontFamily: ROUNDED, fontSize: 17, padding: 0 }}
                value={value}
            />
        </View>
    );
}

function TextAction({ icon, label, onPress }: { icon: typeof Add01Icon; label: string; onPress: () => void }) {
    const colors = useColors();
    return (
        <Pressable
            accessibilityRole="button"
            className="flex-row items-center gap-1.5 py-2 active:opacity-60"
            onPress={onPress}
        >
            <HugeiconsIcon color={colors.tint} icon={icon} size={18} />
            <Text className="text-tint font-sans-medium text-callout">{label}</Text>
        </Pressable>
    );
}
