import type * as Schema from "effect/Schema";
import { requireOptionalNativeModule } from "expo";

// Play's pre-launch reports run on Firebase Test Lab devices, which can't buy; iOS has no such module.
const isTestLab = requireOptionalNativeModule<{ isTestLab: boolean }>("TestLab")?.isTestLab === true;

export function tagTestLab<Event extends { properties?: Record<string, Schema.MutableJson> }>(
    event: Event | null
): Event | null {
    if (isTestLab && event !== null) {
        event.properties = { ...event.properties, test_lab: true };
    }
    return event;
}
