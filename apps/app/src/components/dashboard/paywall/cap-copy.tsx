import { useIntlayer } from "react-intlayer";

import { usageRowOf } from "@/components/dashboard/settings/plan-reason";
import { FREE_LIMITS } from "@/lib/free-limits";
import type { PaywallTrigger } from "@/lib/paywall-trigger";

const GET_PRO = "text-app-tint font-medium underline-offset-4 hover:underline";

/** The cap a blocked form names, in the form's own footer, with Get Pro beside the secondary ones. */
export function CapStatus({
    count,
    onGetPro,
    trigger,
}: {
    count: number;
    onGetPro?: () => void;
    trigger: PaywallTrigger;
}) {
    const { capLine, getPro } = useIntlayer("paywall");
    const row = usageRowOf(trigger);
    const line = row === null || row === "captures" ? null : capLine[row]({ cap: FREE_LIMITS[row], count });
    if (line === null) {
        return null;
    }
    return (
        <p className="text-app-muted text-app-label">
            {line}
            {onGetPro ? (
                <>
                    {" "}
                    <button className={GET_PRO} onClick={onGetPro} type="button">
                        {getPro}
                    </button>
                </>
            ) : null}
        </p>
    );
}

/** Why a refused push left nothing shown, under the cap row. */
export function RefusedStatus({ trigger }: { trigger: PaywallTrigger }) {
    const { refusedLine } = useIntlayer("paywall");
    const row = usageRowOf(trigger);
    if (row === null) {
        return trigger === "profiles" ? <p className="text-app-muted text-app-label">{refusedLine.profiles}</p> : null;
    }
    if (row === "captures" || row === "payoffPlans") {
        return null;
    }
    return <p className="text-app-muted text-app-label">{refusedLine[row]({ cap: FREE_LIMITS[row] })}</p>;
}
