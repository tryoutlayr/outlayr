import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { zoneCity } from "@outlayr/money/zone-choices";
import { useIsFocused } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Text } from "@/components/text";
import { useLedgerZone } from "@/data/ledger-zone";
import { useTravelZone } from "@/data/travel-zone";
import type { Database } from "@/db/client";
import { useTranslation } from "@/i18n/context";
import { dismissTravelZoneCommand, setHomeTimeZoneCommand } from "@/state/time-zone-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

interface TravelZoneLineProps {
    actionLabel: string;
    city: string;
    onAction: () => void;
    onDismiss?: () => void;
}

function TravelZoneLine({ actionLabel, city, onAction, onDismiss }: TravelZoneLineProps) {
    const t = useTranslation();
    const colors = useColors();
    return (
        <View className="border-border flex-row items-center justify-between gap-3 border-b py-2.5">
            <Text className="text-body text-foreground flex-1" numberOfLines={1}>
                {t("log.travel.days", { city })}
            </Text>
            <View className="flex-row items-center gap-2">
                <Pressable accessibilityRole="button" className="active:opacity-60" hitSlop={8} onPress={onAction}>
                    <Text className="text-body text-danger font-sans-semibold">{actionLabel}</Text>
                </Pressable>
                {onDismiss ? (
                    <Pressable
                        accessibilityLabel={t("log.travel.dismiss")}
                        accessibilityRole="button"
                        className="active:opacity-60"
                        hitSlop={12}
                        onPress={onDismiss}
                    >
                        <HugeiconsIcon color={colors.muted} icon={Cancel01Icon} size={16} strokeWidth={2.2} />
                    </Pressable>
                ) : null}
            </View>
        </View>
    );
}

export function LogTravelZone({ db }: { db: Database }) {
    const focused = useIsFocused();
    return focused ? <TravelZoneSuggestion db={db} /> : null;
}

function TravelZoneSuggestion({ db }: { db: Database }) {
    const t = useTranslation();
    const suggestion = useTravelZone(db);
    const [undo, setUndo] = useState<{ device: string; previous: string } | null>(null);
    const chooseDevice = useAtomAction(setHomeTimeZoneCommand, {
        onFailure: () => setUndo(null),
    });
    const undoChoice = useAtomAction(setHomeTimeZoneCommand, {
        onSuccess: () => setUndo(null),
    });
    const dismiss = useAtomAction(dismissTravelZoneCommand);
    const home = useLedgerZone(db).timeZone;

    // Another device can move the home while Undo shows; undoing then would bring back a stale zone.
    if (undo !== null && (home === undo.device || home === undo.previous)) {
        return (
            <TravelZoneLine
                actionLabel={t("log.travel.undo")}
                city={zoneCity(undo.device)}
                onAction={() => {
                    if (home === undo.device) {
                        undoChoice({ db, zone: undo.previous });
                    }
                }}
            />
        );
    }
    if (suggestion === null) {
        return null;
    }
    const deviceCity = zoneCity(suggestion.device);
    return (
        <TravelZoneLine
            actionLabel={t("log.travel.use", { city: deviceCity })}
            city={zoneCity(suggestion.home)}
            onAction={() => {
                setUndo({ device: suggestion.device, previous: suggestion.home });
                chooseDevice({ db, zone: suggestion.device });
            }}
            onDismiss={() => {
                dismiss({ db, device: suggestion.device });
            }}
        />
    );
}
