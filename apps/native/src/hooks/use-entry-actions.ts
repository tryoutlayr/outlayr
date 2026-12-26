import Download01Icon from "@hugeicons-pro/core-stroke-rounded/Download01Icon";
import Mic01Icon from "@hugeicons-pro/core-stroke-rounded/Mic01Icon";
import PencilEdit01Icon from "@hugeicons-pro/core-stroke-rounded/PencilEdit01Icon";
import ScanIcon from "@hugeicons-pro/core-stroke-rounded/ScanIcon";
import { useRouter } from "expo-router";

import { useLastImport } from "@/data/last-import";
import { useTranslation } from "@/i18n/context";

import { useAiGate } from "./use-ai-gate";
import { useCapturePool } from "./use-capture-pool";

const TYPE_ROUTE = "/transactions/create";
const DICTATE_ROUTE = "/transactions/voice";

export function useEntryActions() {
    const router = useRouter();
    const t = useTranslation();
    const { db, full } = useCapturePool();
    const canCapture = useAiGate() === "signed-in" && !full;
    const imported = useLastImport(db);
    return {
        full,
        type: {
            icon: PencilEdit01Icon,
            label: t("log.start.type"),
            onPress: () => router.push(TYPE_ROUTE),
            testID: "entry-type",
        },
        dictate: canCapture
            ? {
                  icon: Mic01Icon,
                  label: t("log.tip.voice.action"),
                  onPress: () => router.push(DICTATE_ROUTE),
                  testID: "entry-dictate",
              }
            : null,
        scan: canCapture
            ? {
                  icon: ScanIcon,
                  label: t("log.add.scan"),
                  onPress: () => router.push("/transactions/scan"),
                  testID: "entry-scan",
              }
            : null,
        importData: imported
            ? null
            : {
                  icon: Download01Icon,
                  label: t("log.empty.import"),
                  onPress: () => router.push("/import"),
                  testID: "entry-import",
              },
    };
}
