import { useIntlayer } from "react-intlayer";

import type { Section } from "./section";

export function useSectionTitle(section: Section | null) {
    const { account, nav } = useIntlayer("dashboard");
    if (section === "settings") {
        return account.settings;
    }
    return section === null ? nav.dashboard : nav[section];
}
