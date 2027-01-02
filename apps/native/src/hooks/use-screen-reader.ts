import { useState } from "react";
import { AccessibilityInfo } from "react-native";

import { useOnMount } from "@/lib/lifecycle";

export function useScreenReader(): boolean {
    const [on, setOn] = useState(false);
    useOnMount(() => {
        void AccessibilityInfo.isScreenReaderEnabled().then(setOn);
        const subscription = AccessibilityInfo.addEventListener("screenReaderChanged", setOn);
        return () => subscription.remove();
    });
    return on;
}
