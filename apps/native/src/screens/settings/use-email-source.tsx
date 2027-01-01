import { ConnectionLogo } from "@/components/settings/connection-logo";
import { useBankEmailSetup } from "@/hooks/use-bank-emails";
import { useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";

import { NO_SOURCE } from "./connections";
import type { ConnectionSource } from "./connections";

/** The bank's emails, forwarded to the user's own address. */
export function useEmailSource(): ConnectionSource {
    const router = usePageRouter();
    const t = useTranslation();
    const setup = useBankEmailSetup();
    // Only an account the server opened the feature to may see it, so nothing shows until the server has said so.
    if (["error", "loading", "signedOut", "unavailable"].includes(setup.kind)) {
        return NO_SOURCE;
    }
    const title = t("nav.settings.bankEmails");
    const onPress = () => router.push("/settings/integrations/emails");
    return setup.kind === "on"
        ? {
              connections: [
                  {
                      id: "emails",
                      logo: (size) => <ConnectionLogo id="gmail" size={size} />,
                      onPress,
                      state: setup.paused === null ? "active" : "paused",
                      title,
                  },
              ],
              offers: [],
          }
        : {
              connections: [],
              offers: [
                  {
                      id: "emails",
                      label: setup.kind === "notPro" ? `${title} · Pro` : title,
                      logo: <ConnectionLogo id="gmail" />,
                      onPress,
                  },
              ],
          };
}
