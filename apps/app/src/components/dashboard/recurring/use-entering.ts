import { useOnChange } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";

/** Rows already on the first paint stay still; rows that arrive later rise once. */
export function useEntering(keys: readonly string[]) {
    const [entering, setEntering] = useState<ReadonlySet<string>>(() => new Set());
    const seen = useRef<ReadonlySet<string>>(new Set(keys));
    useOnChange([keys.join("\u0000")], ([joined]) => {
        const next = joined === "" ? [] : joined.split("\u0000");
        const added = next.filter((key) => !seen.current.has(key));
        seen.current = new Set(next);
        if (added.length > 0) {
            setEntering(new Set(added));
        }
    });
    return new Map([...entering].map((key, index) => [key, index]));
}
