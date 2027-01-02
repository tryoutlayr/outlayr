import { useRef, useState } from "react";

import { useOnMount } from "@/lib/lifecycle";
import { notifyFailure } from "@/lib/notify";

export interface PageFailure {
    body: string;
    title: string;
}

/** Work that failed, for the page that started it to show. Once the person has left that page it goes to a notice. */
export function usePageFailure() {
    const [failure, setFailure] = useState<PageFailure | null>(null);
    const onPage = useRef(false);
    useOnMount(() => {
        onPage.current = true;
        return () => {
            onPage.current = false;
        };
    });
    return {
        clear: () => setFailure(null),
        fail: (next: PageFailure) => (onPage.current ? setFailure(next) : notifyFailure(next)),
        failure,
    };
}
