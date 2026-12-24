import { useRouter } from "expo-router";
import type { Href } from "expo-router";

import { useDatabase } from "@/contexts/local-data-context";
import { useAiConsent } from "@/data/settings";
import { newId } from "@/domain/ids";
import { PLAN_SCREENSHOT_LIMIT } from "@/domain/installment-scan";
import { useAiGate } from "@/hooks/use-ai-gate";
import { photosFrom } from "@/hooks/use-receipt-scan";
import type { ScanPhoto } from "@/hooks/use-receipt-scan";
import { SILENT } from "@/state/atom-command";
import { pickInstallmentPhotoCommand } from "@/state/installment-flow-commands";
import { useAtomAction } from "@/state/use-atom-action";

interface HandedOff {
    /** Set when Ori already counted these photos. */
    captureId: string | null;
    photos: readonly ScanPhoto[];
}

let handedOff: (HandedOff & { token: string }) | null = null;

const NOTHING: HandedOff = { captureId: null, photos: [] };

export function handOff(photos: readonly ScanPhoto[], captureId: string | null = null): string {
    handedOff = { captureId, photos, token: newId() };
    return handedOff.token;
}

export function takeHandedOff(token: string | undefined): HandedOff {
    return handedOff !== null && handedOff.token === token ? handedOff : NOTHING;
}

// Without an account the scan asks which liability owns the plan. `open` lets a sheet hand itself off to the scan.
export function useScreenshotImport(accountId?: string, open?: (href: Href) => void): () => void {
    const router = useRouter();
    const gate = useAiGate();
    const consent = useAiConsent(useDatabase(), "aiConsentPlanScan");
    const openScan = (photo?: string) => {
        const href: Href = { params: { accountId, photo }, pathname: "/installments/scan" };
        if (open) {
            open(href);
        } else {
            router.push(href);
        }
    };
    const pick = useAtomAction(
        pickInstallmentPhotoCommand,
        {
            onFailure: () => openScan(),
            onSuccess: (result) => {
                const photos = photosFrom(result).slice(0, PLAN_SCREENSHOT_LIMIT);
                if (photos.length > 0) {
                    openScan(handOff(photos));
                }
            },
        },
        SILENT
    );
    return () => {
        if (gate !== "signed-in" || consent !== "allowed") {
            openScan();
            return;
        }
        pick(undefined);
    };
}
