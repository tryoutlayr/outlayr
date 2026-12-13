import { BottomSheetTextInput } from "@expo/ui/community/bottom-sheet";
import Add01Icon from "@hugeicons-pro/core-stroke-rounded/Add01Icon";
import Delete01Icon from "@hugeicons-pro/core-stroke-rounded/Delete01Icon";
import Link01Icon from "@hugeicons-pro/core-stroke-rounded/Link01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Button } from "panelui-native/components/button";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Text, ROUNDED } from "@/components/text";
import type { CalculatorProfile } from "@/data/calculator-profiles";
import { PAGO_MOVIL } from "@/domain/calculator-share";
import { newId } from "@/domain/ids";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

const DOCUMENT_TYPES = ["V", "E", "J", "G", "P"] as const;

const BANKS = [
    ["0102", "Banco de Venezuela", "BDV"],
    ["0104", "Banco Venezolano de Crédito", "BVC"],
    ["0105", "Banco Mercantil"],
    ["0108", "BBVA Provincial"],
    ["0114", "Bancaribe"],
    ["0115", "Banco Exterior"],
    ["0128", "Banco Caroní"],
    ["0134", "Banesco"],
    ["0137", "Sofitasa"],
    ["0138", "Banco Plaza"],
    ["0146", "Bangente"],
    ["0151", "Banco Fondo Común", "BFC"],
    ["0156", "100% Banco"],
    ["0157", "DelSur"],
    ["0163", "Banco del Tesoro"],
    ["0168", "Bancrecer"],
    ["0169", "R4", "Mi Banco"],
    ["0171", "Banco Activo"],
    ["0172", "Bancamiga"],
    ["0173", "Banco Internacional de Desarrollo"],
    ["0174", "Banplus"],
    ["0175", "Banco Digital de los Trabajadores", "BDT Bicentenario"],
    ["0177", "Banfanb"],
    ["0178", "N58"],
    ["0191", "Banco Nacional de Crédito", "BNC"],
] as const;

function searchText(value: string) {
    return value.trim().toLowerCase().normalize("NFD").replaceAll(/\p{M}/gu, "");
}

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
    const [error, setError] = useState<string | null>(null);

    const [choosingBank, setChoosingBank] = useState(false);
    const query = searchText(bank);
    const bankMatches =
        choosingBank && query ? BANKS.filter((item) => searchText(item.join(" ")).includes(query)).slice(0, 4) : [];

    const cleanExtras = extras
        .map((field) => ({ label: field.label.trim(), value: field.value.trim() }))
        .filter((field) => field.label !== "" && field.value !== "");

    const save = () => {
        const trimmedName = name.trim();
        if (trimmedName === "") {
            setError(t("calculator.profile.requiredName"));
            return;
        }
        const missingMobile = !bank.trim() || !documentNumber.trim() || !phone.trim();
        const missingOther =
            otherMethod.trim() === PAGO_MOVIL || !fields.some((field) => field.label.trim() && field.value.trim());
        const incomplete = (method === "pagoMovil" ? extras : fields).some(
            (field) => field.value.trim() && !field.label.trim()
        );
        if (incomplete || (method === "pagoMovil" ? missingMobile : missingOther)) {
            setError(t("calculator.profile.requiredDetails"));
            return;
        }
        const saved: CalculatorProfile =
            method === "pagoMovil"
                ? {
                      fields: [
                          { label: t("calculator.profile.bank"), value: bank.trim() },
                          {
                              label: t("calculator.profile.document"),
                              value: `${documentType}-${documentNumber.trim()}`,
                          },
                          { label: t("calculator.profile.phone"), value: phone.trim() },
                          ...cleanExtras,
                      ],
                      id: profile?.id ?? newId(),
                      method: PAGO_MOVIL,
                      name: trimmedName,
                  }
                : {
                      fields: fields
                          .map((field) => ({ label: field.label.trim(), value: field.value.trim() }))
                          .filter((field) => field.label !== "" && field.value !== ""),
                      id: profile?.id ?? newId(),
                      method: otherMethod.trim() === "" ? t("calculator.profile.methodOther") : otherMethod.trim(),
                      name: trimmedName,
                  };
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
                                        setBank(held);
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
        </View>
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
                <View className="flex-row items-end gap-2" key={`field-${index}`}>
                    <View className="flex-1">
                        <Field
                            label={t("calculator.profile.fieldLabel")}
                            onChange={(value) => setField(index, { label: value })}
                            value={field.label}
                        />
                    </View>
                    <View className="flex-[2]">
                        <Field
                            label={t("calculator.profile.fieldValue")}
                            onChange={(value) => setField(index, { value })}
                            value={field.value}
                        />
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
