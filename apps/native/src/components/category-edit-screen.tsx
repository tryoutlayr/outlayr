import { Stack, useIsFocused, useRouter } from "expo-router";

import CategoryEditor from "@/components/category-editor";
import { CloseToolbar } from "@/components/close-toolbar";
import { toolbarIcon } from "@/components/toolbar-icons";
import { useDatabase } from "@/contexts/local-data-context";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import { useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { countCategoryChildrenCommand } from "@/state/categories-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

export function CategoryEditScreen({ id }: { id: string }) {
    const router = useRouter();
    const focused = useIsFocused();
    const db = useDatabase();
    const t = useTranslation();
    const colors = useColors();
    const haptics = useHaptics();
    const { requestDelete } = useDeferredDelete("category");

    // No confirmation: the write is held for the undo window by a toast mounted at the app root, which outlives this
    // screen. The toast spells out the cascade, so the children are counted first.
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
        if (!focused || !id) {
            return;
        }
        countChildren({ db, id });
    };

    return (
        <>
            <CloseToolbar placement="left" />
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button
                    accessibilityLabel={t("common.delete")}
                    disabled={!focused}
                    onPress={deleteCategory}
                    tintColor={colors.danger}
                >
                    <Stack.Toolbar.Icon {...toolbarIcon("delete")} />
                </Stack.Toolbar.Button>
            </Stack.Toolbar>

            <CategoryEditor id={id} mode="edit" />
        </>
    );
}
