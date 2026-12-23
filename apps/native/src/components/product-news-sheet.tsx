import { useAtomValue } from "@effect/atom-react/Hooks";
import { useRouter, useSegments } from "expo-router";
import { BottomSheet } from "panelui-native/components/bottom-sheet";
import { Button } from "panelui-native/components/button";
import { View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import { useAppLockOpen } from "@/components/app-lock-gate";
import { useAuthCovered } from "@/components/auth-cover";
import { Text } from "@/components/text";
import { useUpdateWaiting } from "@/components/update-sheet";
import { useSheetInsets } from "@/components/use-sheet-insets";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { pendingNotices, policyNoticeDue } from "@/domain/policy-notice";
import {
    productNewsAskDue,
    productNewsCountryCode,
    productNewsSheetChoice,
    productNewsSignupDue,
} from "@/domain/product-news";
import type { ProductNewsSheetPress } from "@/domain/product-news";
import { useFreeSyncSheetDue } from "@/hooks/use-free-sync-sheet-due";
import { useRegionCode } from "@/hooks/use-region-code";
import { useTranslation } from "@/i18n/context";
import { useWhen } from "@/lib/lifecycle";
import { policyNoticesAtom } from "@/lib/policy-notices";
import { useProductNews } from "@/lib/product-news";
import { SILENT } from "@/state/atom-command";
import { appAtomRegistry } from "@/state/atom-registry";
import { paymentAlertsOpenAtom } from "@/state/payment-alerts";
import { productNewsShownForAtom } from "@/state/product-news";
import { setProductNewsCommand } from "@/state/product-news-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

/** Opens the account-ready step for a new account, and asks an existing one once. */
export function ProductNewsSheet() {
    const db = useDatabase();
    const router = useRouter();
    const onTabs = useSegments()[0] === "(tabs)";
    const lockOpen = useAppLockOpen();
    const covered = useAuthCovered();
    const updateDue = useUpdateWaiting();
    const notices = useAtomValue(policyNoticesAtom);
    const privacySeen = useMeta(db, "privacyNoticeSeen");
    const termsSeen = useMeta(db, "termsNoticeSeen");
    const pending = pendingNotices(notices, { privacy: privacySeen, terms: termsSeen });
    const noticeDue = policyNoticeDue({ covered, hasPending: pending.length > 0, lockOpen, onTabs, updateDue });
    const freeSyncDue = useFreeSyncSheetDue();
    const paymentAlertsOpen = useAtomValue(paymentAlertsOpenAtom);
    const regionCode = useRegionCode();
    const productNews = useProductNews();
    const shownFor = useAtomValue(productNewsShownForAtom);
    const save = useAtomAction(setProductNewsCommand, {}, SILENT);

    const view = productNews.kind === "ready" ? productNews.view : null;
    const email = view?.email ?? null;
    const guards = { covered, freeSyncDue, lockOpen, noticeDue, onTabs, paymentAlertsOpen, updateDue };
    const signupDue = productNewsSignupDue(view, guards);
    const askOpen = productNewsAskDue(view, guards, shownFor === email);

    useWhen(signupDue, () => {
        if (appAtomRegistry.get(productNewsShownForAtom) === email) {
            return;
        }
        appAtomRegistry.set(productNewsShownForAtom, email);
        router.push("/product-news");
    });

    const answer = (press: ProductNewsSheetPress) => {
        // The native sheet can report its own close after a button press, which would turn a yes into a no.
        if (appAtomRegistry.get(productNewsShownForAtom) === email) {
            return;
        }
        appAtomRegistry.set(productNewsShownForAtom, email);
        save({
            choice: productNewsSheetChoice(press),
            countryCode: productNewsCountryCode(regionCode),
            source: "ask",
        });
    };

    return <ProductNewsSheetView onAnswer={answer} open={askOpen} />;
}

export function ProductNewsSheetView({
    open,
    onAnswer,
}: {
    readonly onAnswer: (press: ProductNewsSheetPress) => void;
    readonly open: boolean;
}) {
    const t = useTranslation();
    const colors = useColors();
    const sheetInsets = useSheetInsets();

    return (
        <BottomSheet
            native
            nativeBackground={colors.background}
            onOpenChange={(next) => {
                if (!next && open) {
                    onAnswer("dismiss");
                }
            }}
            open={open}
        >
            <SafeAreaInsetsContext.Provider value={sheetInsets}>
                <BottomSheet.Content size="auto">
                    <View className="pb-4">
                        <Text accessibilityRole="header" className="text-foreground font-sans-semibold text-title">
                            {t("productNews.sheet.title")}
                        </Text>
                    </View>
                    <Text className="text-muted text-subtitle pb-5 leading-snug">{t("productNews.hint")}</Text>
                    <Button
                        className="rounded-full"
                        fullWidth
                        onPress={() => onAnswer("yes")}
                        size="md"
                        variant="primary"
                    >
                        {t("productNews.sheet.yes")}
                    </Button>
                    <Button
                        className="mt-2.5 rounded-full"
                        fullWidth
                        onPress={() => onAnswer("no")}
                        size="md"
                        variant="ghost"
                    >
                        {t("productNews.sheet.no")}
                    </Button>
                </BottomSheet.Content>
            </SafeAreaInsetsContext.Provider>
        </BottomSheet>
    );
}
