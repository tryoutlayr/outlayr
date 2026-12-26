import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { Button } from "panelui-native/components/button";
import { useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AccountPickerSheet } from "@/components/account-picker-sheet";
import { AmountEntrySheet } from "@/components/amount-entry-sheet";
import { CategoryPickerSheet } from "@/components/category-picker-sheet";
import type { CategoryPickerSheetRef } from "@/components/category-picker-sheet";
import { OriEntryCard } from "@/components/ori/ori-card";
import { OriDateSheet } from "@/components/ori/ori-date-sheet";
import { dockInset } from "@/components/ori/ori-dock";
import { OriTextSheet } from "@/components/ori/ori-text-sheet";
import type { OriTextTarget } from "@/components/ori/ori-text-sheet";
import { useDatabase } from "@/contexts/local-data-context";
import { pendingCategoryFor } from "@/domain/category-presets";
import { minorUnitsFor } from "@/domain/money";
import { numberToNumpad, numpadToNumber } from "@/domain/numpad";
import type { ResolvedVoiceEntry } from "@/domain/voice-entry";
import { useCreateAccount } from "@/hooks/use-pro-gate";
import { useTranslation } from "@/i18n/context";
import { useMirror } from "@/lib/lifecycle";

interface EditorProps {
    draft: ResolvedVoiceEntry;
    accountName: (id: string) => string | null;
    categoryName: (id: string) => string | null;
    zone: LedgerZone;
    onDone: () => void;
    onEdit: (draft: ResolvedVoiceEntry) => void;
    onRemove: () => void;
}

export function DictateEditor({ draft, accountName, categoryName, zone, onDone, onEdit, onRemove }: EditorProps) {
    const t = useTranslation();
    const db = useDatabase();
    const createAccount = useCreateAccount();
    const { bottom } = useSafeAreaInsets();
    const account = useRef<BottomSheetModal>(null);
    const category = useRef<CategoryPickerSheetRef>(null);
    const amount = useRef<BottomSheetModal>(null);
    const text = useRef<BottomSheetModal>(null);
    const [target, setTarget] = useState<OriTextTarget | null>(null);
    const [dateOpen, setDateOpen] = useState(false);
    const units = minorUnitsFor(draft.currency);
    const [value, setValue] = useState(() => numberToNumpad(draft.amount, units));
    useMirror([target], () => {
        if (target) {
            text.current?.present();
        }
    });
    return (
        <View className="flex-1 px-6" style={{ paddingBottom: dockInset(bottom) }}>
            <ScrollView className="flex-1" keyboardShouldPersistTaps="handled">
                <OriEntryCard
                    draft={draft}
                    mark={null}
                    zone={zone}
                    accountName={accountName}
                    asksAccount={draft.accountUnresolved}
                    categoryName={categoryName}
                    onAccount={() => account.current?.present()}
                    onAmount={() => amount.current?.present()}
                    onCategory={() => category.current?.present()}
                    onDate={() => setDateOpen(true)}
                    onDetails={() =>
                        setTarget({
                            value: draft.details ?? "",
                            maxLength: 200,
                            multiline: true,
                            title: t("transaction.field.notes"),
                            placeholder: t("transaction.field.notesPlaceholder"),
                        })
                    }
                    onMerchant={() =>
                        setTarget({
                            value: draft.merchant,
                            maxLength: 80,
                            title: t("transaction.field.merchant"),
                            placeholder: t("transaction.sentence.blank.merchant"),
                        })
                    }
                    onSchedule={() => undefined}
                    showCategorySuggested={false}
                    showDateSuggested={false}
                />
                <Button variant="ghost" onPress={onRemove}>
                    {t("common.delete")}
                </Button>
            </ScrollView>
            <Button className="rounded-full" size="lg" fullWidth onPress={onDone}>
                {t("common.done")}
            </Button>
            <AccountPickerSheet
                db={db}
                ref={account}
                selectedId={draft.accountId}
                onCreate={() => {
                    account.current?.dismiss();
                    createAccount();
                }}
                onSelect={(selected) => {
                    onEdit({
                        ...draft,
                        accountId: selected?.id ?? null,
                        accountUnresolved: false,
                        spokenAccount: null,
                    });
                }}
            />
            <CategoryPickerSheet
                db={db}
                ref={category}
                selectedId={draft.categoryId}
                income={draft.income}
                onSelect={(selected) => {
                    category.current?.dismiss();
                    onEdit({ ...draft, categoryId: selected.id, categoryUnresolved: false, pendingCategory: null });
                }}
                onCreate={(name) => {
                    category.current?.dismiss();
                    onEdit({
                        ...draft,
                        categoryId: null,
                        categoryUnresolved: false,
                        pendingCategory: pendingCategoryFor(name, null),
                    });
                }}
            />
            <AmountEntrySheet
                ref={amount}
                code={draft.currency}
                minorUnits={units}
                value={value}
                onChange={(next) => {
                    setValue(next);
                    onEdit({ ...draft, amount: numpadToNumber(next) });
                }}
                onDone={() => amount.current?.dismiss()}
            />
            <OriDateSheet
                open={dateOpen}
                onClose={() => setDateOpen(false)}
                onChange={(date) => onEdit({ ...draft, date })}
                value={draft.date}
                zone={zone}
            />
            <OriTextSheet
                ref={text}
                target={target}
                onDismiss={() => setTarget(null)}
                onDone={(next) =>
                    onEdit(
                        target?.multiline
                            ? { ...draft, details: next.trim() || null }
                            : { ...draft, merchant: next.trim(), domain: null }
                    )
                }
            />
        </View>
    );
}
