import ExternalLinkIcon from "@hugeicons/core-free-icons/ExternalLinkIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { SiteLink } from "@/components/site-link";
import { Button } from "@/components/ui/button";

/** What one AI feature sends and keeps, asked before anything leaves the browser. */
export function AiConsentPrompt({
    feature,
    fine,
    sends,
    showTitle = true,
}: {
    feature: ReactNode;
    fine: ReactNode;
    sends: ReactNode;
    showTitle?: boolean;
}) {
    const { privacy, privacyHash, title } = useIntlayer("ai-consent");
    return (
        <div className="flex flex-col gap-3">
            {showTitle ? <h3 className="text-app-title font-semibold">{title}</h3> : null}
            <p className="text-app-body text-app-ink font-semibold">{feature}</p>
            <p className="text-app-body text-app-ink">{sends}</p>
            <p className="text-app-body text-muted-foreground">{fine}</p>
            <Button
                className="text-muted-foreground hover:text-app-ink gap-1.5 self-center"
                nativeButton={false}
                render={<SiteLink hash={privacyHash.value} target="_blank" to="/privacy" />}
                size="sm"
                type="button"
                variant="ghost"
            >
                <HugeiconsIcon icon={ExternalLinkIcon} size={14} />
                {privacy}
            </Button>
        </div>
    );
}

export function AiConsentActions({ onAllow, onDecline }: { onAllow: () => void; onDecline: () => void }) {
    const { allow, notNow } = useIntlayer("ai-consent");
    return (
        <>
            <Button onClick={onDecline} type="button" variant="secondary">
                {notNow}
            </Button>
            <Button onClick={onAllow} type="button" variant="default">
                {allow}
            </Button>
        </>
    );
}
