import { BottomSheetModal, BottomSheetScrollView } from "@expo/ui/community/bottom-sheet";
import { useRef, useState } from "react";
import type { Ref } from "react";
import { Platform, View } from "react-native";

import { SheetGestureRoot } from "@/components/sheet-gesture-root";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useCategoriesByNamespace } from "@/data/categories";
import type { Category } from "@/data/categories-core";
import { useRecentCategoryIds } from "@/data/category-recents";
import type { Database } from "@/db/client";
import { useSheetSurface } from "@/hooks/use-sheet-surface";
import { useTranslation } from "@/i18n/context";
import { mergeRefs } from "@/lib/merge-refs";

import { CATEGORY_PICKER_HANDLE, CategoryPickerHeader, RecentChip } from "./category-picker-chrome";
import { CategorySearchField, CategoryTree } from "./category-tree";
import { Text } from "./text";

// Android lays the list out at the tallest detent, so a lower one leaves its last rows off screen.
const SNAP_POINTS = Platform.OS === "android" ? ["92%"] : ["65%", "92%"];

interface CategoryPickerSheetProps {
    db: Database;
    /** E.g. budgeted ones: `budgets.categoryId` is unique, so picking one would fail at save, unexplained. */
    excludeIds?: readonly string[];
    income: boolean;
    /** Omitted by hosts that cannot mint a category, which also hides the create action. */
    onCreate?: (name: string) => void;
    /** Fires on a swipe-dismiss too, so a presenter can undo whatever it did to open this. */
    onDismiss?: () => void;
    onSelect: (category: Category) => void;
    ref?: Ref<BottomSheetModal>;
    selectedId: string | null;
}

export type CategoryPickerSheetRef = BottomSheetModal;

export function CategoryPickerSheet({
    onDismiss,
    db,
    excludeIds,
    income,
    selectedId,
    onSelect,
    onCreate,
    ref,
}: CategoryPickerSheetProps) {
    const t = useTranslation();
    const sheetSurface = useSheetSurface();
    const offered = useCategoriesByNamespace(db, income);
    const recentIds = useRecentCategoryIds(db, income);
    const sheetRef = useRef<BottomSheetModal>(null);
    const [query, setQuery] = useState("");
    const [turn, setTurn] = useState(0);
    const sheetBottom = useSheetBottomPadding(0);

    const setRefs = mergeRefs(sheetRef, ref);

    const blocked = new Set(excludeIds);
    // A blocked parent stays as a container while it holds pickable children: budgets are unique per exact id.
    const categories =
        blocked.size === 0
            ? offered
            : offered
                  .map((parent) =>
                      parent.children.some((child) => blocked.has(child.id))
                          ? { ...parent, children: parent.children.filter((child) => !blocked.has(child.id)) }
                          : parent
                  )
                  .filter((parent) => !blocked.has(parent.id) || parent.children.length > 0);

    const dismiss = () => sheetRef.current?.dismiss();

    const byId = new Map<string, Category>();
    for (const parent of categories) {
        byId.set(parent.id, parent);
        for (const child of parent.children) {
            byId.set(child.id, child);
        }
    }
    const recents = recentIds
        .map((id) => byId.get(id))
        .filter((category): category is Category => category != null && !blocked.has(category.id));

    // The sheet outlives a dismiss, so a fresh tree is what shows the selected child again on the next present.
    const handleDismiss = () => {
        setQuery("");
        setTurn((current) => current + 1);
        onDismiss?.();
    };

    return (
        <BottomSheetModal
            backgroundStyle={{ backgroundColor: sheetSurface }}
            enableDynamicSizing={false}
            enablePanDownToClose
            handleComponent={CATEGORY_PICKER_HANDLE}
            onDismiss={handleDismiss}
            ref={setRefs}
            snapPoints={SNAP_POINTS}
        >
            <SheetGestureRoot fill>
                <CategoryPickerHeader onClose={dismiss} title={t("categories.kind.category")} />

                <View className="px-5 pt-3 pb-3">
                    <CategorySearchField onChange={setQuery} query={query} />
                </View>

                <BottomSheetScrollView
                    contentContainerClassName="px-5"
                    contentContainerStyle={{ paddingBottom: sheetBottom }}
                    keyboardDismissMode="on-drag"
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                    style={{ flex: 1 }}
                >
                    {query.trim().length === 0 ? (
                        <>
                            {recents.length > 0 ? (
                                <>
                                    <GroupCaption text={t("transaction.category.recent")} />
                                    <View className="mb-4 flex-row flex-wrap gap-2" testID="category-recents">
                                        {recents.map((category) => (
                                            <RecentChip category={category} key={category.id} onSelect={onSelect} />
                                        ))}
                                    </View>
                                </>
                            ) : null}
                            <GroupCaption text={t("transaction.category.all")} />
                        </>
                    ) : null}
                    <CategoryTree
                        blocked={blocked}
                        categories={categories}
                        key={turn}
                        onCreate={onCreate}
                        onSelect={onSelect}
                        query={query}
                        selectedId={selectedId}
                    />
                </BottomSheetScrollView>
            </SheetGestureRoot>
        </BottomSheetModal>
    );
}

function GroupCaption({ text }: { text: string }) {
    return <Text className="font-sans-medium text-footnote text-muted mb-2 ml-0.5 uppercase">{text}</Text>;
}
