import { useRef, useState } from "react";
import { View } from "react-native";
import type { SearchBarCommands } from "react-native-screens";

import { CurrencyPickerList } from "@/components/currency-picker-list";
import { SettingsSearchBar } from "@/components/settings/settings-search-bar";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { useFavouriteCurrencies } from "@/data/favourite-currencies";
import { useToggleFavouriteCurrency } from "@/hooks/use-toggle-favourite-currency";
import { useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";
import { CARDS_WIDTH, useReadableGutter } from "@/navigation/screen-frame";
import { setCurrencyCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

export function Currency() {
    const db = useDatabase();
    const router = usePageRouter();
    const t = useTranslation();
    const setCurrency = useAtomAction(setCurrencyCommand, {
        onSuccess: () => router.back(),
    });
    const selected = useGlobalCurrency(db);
    const favourites = useFavouriteCurrencies(db);
    const paddingHorizontal = useReadableGutter(20, CARDS_WIDTH);
    const [query, setQuery] = useState("");
    const searchRef = useRef<SearchBarCommands>(null);

    const onSelect = (code: string) => setCurrency({ code, db });

    const onToggleFavourite = useToggleFavouriteCurrency(db);

    const list = (
        <CurrencyPickerList
            contentContainerStyle={{ paddingBottom: 40, paddingHorizontal }}
            favourites={favourites}
            onSelect={onSelect}
            onToggleFavourite={onToggleFavourite}
            query={query}
            selected={selected}
        />
    );

    return (
        <View className="bg-background flex-1">
            <SettingsSearchBar
                autoCapitalize="characters"
                onChangeText={setQuery}
                onClear={() => setQuery("")}
                placeholder={t("settings.currency.search")}
                ref={searchRef}
            />
            {list}
        </View>
    );
}
