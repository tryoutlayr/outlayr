import Delete02Icon from "@hugeicons-pro/core-stroke-rounded/Delete02Icon";
import { useIsFocused, useRouter } from "expo-router";
import { useRef } from "react";
import { ScrollView, View } from "react-native";
import type { TextInputInstance } from "react-native";

import { SaveBar } from "@/components/save-bar";
import { SheetHeader, SheetHeaderIconButton } from "@/components/sheet-header";
import { useDatabase } from "@/contexts/local-data-context";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { countCategoryChildrenCommand } from "@/state/categories-commands";
import { useAtomAction } from "@/state/use-atom-action";

import { CategoryFormBody } from "./form-body";
import { useCategoryForm } from "./use-category-form";
import type { CategoryEditorProps } from "./use-category-form";

function categoryTitleKey(mode: CategoryEditorProps["mode"], isSubcategory: boolean): TranslationKey {
    if (mode === "create") {
        return isSubcategory ? "nav.newSubcategory" : "nav.newCategory";
    }
    return isSubcategory ? "nav.editSubcategory" : "nav.editCategory";
}

export default function CategoryEditor(props: CategoryEditorProps) {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const focused = useIsFocused();
    const haptics = useHaptics();
    const { requestDelete } = useDeferredDelete("category");
    const nameRef = useRef<TextInputInstance>(null);
    const {
        canSave,
        hasColor,
        ctaLabel,
        draft,
        fields,
        isSubcategory,
        isSubmitting,
        loaded,
        name,
        openPicker,
        submit,
        subcategories,
        tint,
    } = useCategoryForm(props, { ref: nameRef });

    // No confirmation: the write is held for the undo window by a toast mounted at the app root, which outlives this
    // sheet. The toast spells out the cascade, so the children are counted first.
    const countChildren = useAtomAction(countCategoryChildrenCommand, {
        onSuccess: ({ children, id: deleted }) => {
            const held = requestDelete(deleted, {
                body: t(children > 0 ? "categories.undo.bodyWithChildren" : "categories.undo.body"),
            });
            if (held) {
                haptics("warning");
                router.back();
            }
        },
    });
    const deleteCategory = () => {
        if (!focused || loaded == null) {
            return;
        }
        countChildren({ db, id: loaded.id });
    };

    return (
        <View className="bg-m3-surface-container-low flex-1">
            <SheetHeader title={t(categoryTitleKey(props.mode, isSubcategory))}>
                {loaded == null ? null : (
                    <SheetHeaderIconButton
                        accessibilityLabel={t("common.delete")}
                        destructive
                        disabled={!focused}
                        icon={Delete02Icon}
                        onPress={deleteCategory}
                    />
                )}
            </SheetHeader>

            <View className="flex-1">
                <ScrollView
                    contentContainerClassName="px-4 pt-2 pb-6"
                    keyboardDismissMode="on-drag"
                    keyboardShouldPersistTaps="handled"
                >
                    <CategoryFormBody
                        hasColor={hasColor}
                        draft={draft}
                        fields={fields}
                        name={name}
                        nameFieldRef={nameRef}
                        onOpenPicker={openPicker}
                        subcategories={subcategories}
                        tint={tint}
                    />
                </ScrollView>
            </View>
            <SaveBar busy={isSubmitting} disabled={!canSave || !focused} label={ctaLabel} onPress={submit} />
        </View>
    );
}
