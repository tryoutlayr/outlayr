import { ConsentBanner } from "@outlayr/shared/consent-banner";
import { useIntlayer } from "react-intlayer";

import { SiteLink } from "./site-link";

export function AppConsentBanner() {
    const labels = useIntlayer("consent");
    return (
        <ConsentBanner
            className="app-glass text-app-ink"
            labels={labels}
            privacyLink={
                <SiteLink
                    className="text-app-muted hover:text-app-ink text-app-caption underline underline-offset-4"
                    hash={labels.anchor.value}
                    target="_blank"
                    to="/privacy"
                >
                    {labels.privacy}
                </SiteLink>
            }
        />
    );
}
