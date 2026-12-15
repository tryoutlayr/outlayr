import { useViewport } from "@/lib/viewport";

export function useIsMobile() {
    return useViewport({ below: 64 });
}
