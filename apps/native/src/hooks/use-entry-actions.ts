import Download01Icon from "@hugeicons-pro/core-stroke-rounded/Download01Icon";
import Mic01Icon from "@hugeicons-pro/core-stroke-rounded/Mic01Icon";
import PencilEdit01Icon from "@hugeicons-pro/core-stroke-rounded/PencilEdit01Icon";
import ScanIcon from "@hugeicons-pro/core-stroke-rounded/ScanIcon";
import { useRouter } from "expo-router";
import type { Href } from "expo-router";

import { DICTATE } from "@/components/use-log-add-button";
import { useLastImport } from "@/data/last-import";
import { useTranslation } from "@/i18n/context";
import { posthog } from "@/lib/posthog";

import { useCapturePool } from "./use-capture-pool";
import { useVoiceAvailability } from "./use-ori-availability";

const KEYPAD = "/transactions/keypad";

type StartRow = "type" | "dictate" | "scan" | "auto_log" | "import";

export function useEntryActions(place: "log" | "insights") {
    const router = useRouter();
    const t = useTranslation();
    const { db, full } = useCapturePool();
    const canCapture = useVoiceAvailability() === true;
    const imported = useLastImport(db);
    const open = (row: StartRow, href: Href) => () => {
        posthog?.capture("start_row_tapped", { row, place });
        router.push(href);
    };
    return {
        full,
        setUpAutoLog: open("auto_log", "/settings/integrations"),
        type: {
            icon: PencilEdit01Icon,
            label: t("log.start.type"),
            onPress: open("type", place === "log" ? { pathname: KEYPAD, params: { startRow: "log" } } : KEYPAD),
            testID: "entry-type",
        },
        dictate: canCapture
            ? {
                  icon: Mic01Icon,
                  label: t("log.tip.voice.action"),
                  onPress: open("dictate", DICTATE),
                  testID: "entry-dictate",
              }
            : null,
        scan: canCapture
            ? {
                  icon: ScanIcon,
                  label: t("log.add.scan"),
                  onPress: open("scan", "/transactions/scan"),
                  testID: "entry-scan",
              }
            : null,
        importData: imported
            ? null
            : {
                  icon: Download01Icon,
                  label: t("log.empty.import"),
                  onPress: open("import", "/import"),
                  testID: "entry-import",
              },
    };
}
