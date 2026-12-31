import { Platform, View } from "react-native";

import { CategoryTile } from "@/components/category-tile";
import { ReorderList } from "@/components/reorder-list";
import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useCategoriesByNamespace } from "@/data/categories";
import type { Category, CategoryWithChildren } from "@/data/categories-core";
import { useTranslation } from "@/i18n/context";
import { reorderCategoriesCommand } from "@/state/categories-commands";
import { useColors } from "@/theme/use-colors";

const NAME_CLASS =
    Platform.OS === "android"
        ? "font-sans-semibold text-subtitle text-m3-on-surface flex-1"
        : "font-sans-semibold text-subtitle text-foreground flex-1";

/** Within its own list only: the write cannot re-parent. */
export function CategoryReorder({ income }: { income: boolean }) {
    const db = useDatabase();
    const t = useTranslation();
    const colors = useColors();
    const parents = useCategoriesByNamespace(db, income);
    const accent = (parent: CategoryWithChildren) => (income ? colors.income : (parent.color ?? colors.foreground));

    return (
        <AreaPage
            area="ledger"
            header={<AreaPicture title={t(income ? "categories.kinds.income" : "categories.kinds.expense")} />}
            title={t("categories.reorderTitle")}
        >
            <SettingsCard title={t("categories.title")}>
                <ReorderList
                    db={db}
                    items={parents}
                    keyOf={(parent) => parent.id}
                    labelOf={(parent) => parent.name ?? ""}
                    renderItem={(parent) => <CategoryName category={parent} />}
                    renderLeading={(parent) => (
                        <CategoryTile color={accent(parent)} emoji={parent.emoji} icon={parent.icon} />
                    )}
                    reorder={reorderCategoriesCommand}
                />
            </SettingsCard>
            {parents
                .filter((parent) => parent.children.length > 0)
                .map((parent) => (
                    <SettingsCard key={parent.id} title={parent.name ?? ""}>
                        <ReorderList
                            db={db}
                            items={parent.children}
                            keyOf={(child) => child.id}
                            labelOf={(child) => child.name ?? ""}
                            renderItem={(child) => <CategoryName category={child} />}
                            renderLeading={(child) => (
                                <CategoryTile color={accent(parent)} emoji={child.emoji} icon={child.icon} />
                            )}
                            reorder={reorderCategoriesCommand}
                        />
                    </SettingsCard>
                ))}
        </AreaPage>
    );
}

function CategoryName({ category }: { category: Category }) {
    return (
        <View className="flex-1">
            <Text className={NAME_CLASS} numberOfLines={1}>
                {category.name}
            </Text>
        </View>
    );
}
