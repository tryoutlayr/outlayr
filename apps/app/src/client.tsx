import { StartClient } from "@tanstack/react-start/client";
import { StrictMode, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";

import { rememberViewportWidth } from "@/lib/viewport";

// Start's default client entry, plus hydration mismatches sent to console.error, which the boot check fails on.
rememberViewportWidth();
startTransition(() => {
    hydrateRoot(
        document,
        <StrictMode>
            <StartClient />
        </StrictMode>,
        {
            onRecoverableError: (error, { componentStack }) => console.error(error, componentStack ?? ""),
        }
    );
});
