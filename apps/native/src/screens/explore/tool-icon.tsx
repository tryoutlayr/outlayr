import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";

import accountsArt from "@/assets/images/explore/ios/accounts.png";
import banksArt from "@/assets/images/explore/ios/banks.png";
import budgetsArt from "@/assets/images/explore/ios/budgets.png";
import calculatorArt from "@/assets/images/explore/ios/calculator.png";
import categoriesArt from "@/assets/images/explore/ios/categories.png";
import debtsArt from "@/assets/images/explore/ios/debts.png";
import deletedArt from "@/assets/images/explore/ios/deleted.png";
import exportArt from "@/assets/images/explore/ios/export.png";
import goalsArt from "@/assets/images/explore/ios/goals.png";
import helpArt from "@/assets/images/explore/ios/help.png";
import importArt from "@/assets/images/explore/ios/import.png";
import installmentsArt from "@/assets/images/explore/ios/installments.png";
import labArt from "@/assets/images/explore/ios/lab.png";
import messagesArt from "@/assets/images/explore/ios/messages.png";
import settingsArt from "@/assets/images/explore/ios/settings.png";
import subscriptionsArt from "@/assets/images/explore/ios/subscriptions.png";
import suggestArt from "@/assets/images/explore/ios/suggest.png";
import upcomingArt from "@/assets/images/explore/ios/upcoming.png";
import walletArt from "@/assets/images/explore/ios/wallet.png";
import webhooksArt from "@/assets/images/explore/ios/webhooks.png";
import yearArt from "@/assets/images/explore/ios/year.png";
import type { ToolId } from "@/domain/explore";

import type { Tool } from "./tools";

const ART: Record<ToolId, number> = {
    accounts: accountsArt,
    banks: banksArt,
    budgets: budgetsArt,
    calculator: calculatorArt,
    categories: categoriesArt,
    debts: debtsArt,
    deleted: deletedArt,
    export: exportArt,
    goals: goalsArt,
    help: helpArt,
    import: importArt,
    installments: installmentsArt,
    lab: labArt,
    messages: messagesArt,
    settings: settingsArt,
    subscriptions: subscriptionsArt,
    suggest: suggestArt,
    upcoming: upcomingArt,
    wallet: walletArt,
    webhooks: webhooksArt,
    year: yearArt,
};

export function ToolIcon({ tool }: { tool: Tool; compact?: boolean }) {
    return (
        <View style={styles.tile}>
            <Image accessible={false} contentFit="contain" source={ART[tool.id]} style={styles.art} transition={0} />
        </View>
    );
}

const styles = StyleSheet.create({
    art: { height: 28, width: 28 },
    tile: {
        alignItems: "center",
        borderCurve: "continuous",
        borderRadius: 7,
        boxShadow: "0 0.73px 1.26px -0.31px #2816002e, 0 0.34px 0.45px -0.22px #1c0f001c",
        height: 28,
        justifyContent: "center",
        width: 28,
    },
});
