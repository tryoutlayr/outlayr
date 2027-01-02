import { isProIcon } from "@/domain/app-icons";
import { useOpenPaywall } from "@/hooks/use-pro-gate";
import { useProLocked } from "@/hooks/use-pro-locked";
import { useAppIcon } from "@/lib/app-icon";
import type { AppIconControl } from "@/lib/app-icon";

/** `useAppIcon` with the plans: the registry says which icons are Pro's. */
export function useAppIconChoice(): AppIconControl {
    const openPaywall = useOpenPaywall();
    const locked = useProLocked();
    const { active, choose } = useAppIcon();
    return {
        active,
        choose: (name) => (locked && isProIcon(name) ? openPaywall("app_icon") : choose(name)),
    };
}
