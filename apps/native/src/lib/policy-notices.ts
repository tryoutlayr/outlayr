import { PolicyNotice } from "@outlayr/backend/confect/legal";
import { api } from "@outlayr/backend/convex/_generated/api";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";

import { settingsAtom } from "@/contexts/display-settings-context";
import { localDataAtom, localDataState } from "@/contexts/local-data-context";
import { noticeQuerySeen } from "@/domain/policy-notice";

import { cloudRuntime } from "./cloud-runtime";

const decodeNotices = Schema.decodeUnknownOption(Schema.Array(PolicyNotice));

const NO_NOTICES: readonly PolicyNotice[] = [];

const seenAtom = Atom.make((get) => {
    if (localDataState(get(localDataAtom)).db === null) {
        return null;
    }
    // Read once: "Got it" must not swap the subscription, which would empty the list while the new one loads.
    const settings = get.once(settingsAtom);
    return noticeQuerySeen({ privacy: settings.get("privacyNoticeSeen"), terms: settings.get("termsNoticeSeen") });
}).pipe(Atom.withEquality(Equal.equals));

function noticeQuery(legacy: boolean) {
    return Atom.make((get): readonly PolicyNotice[] | null => {
        const seen = get(seenAtom);
        if (cloudRuntime === null || seen === null) {
            return NO_NOTICES;
        }
        const watch = cloudRuntime.convex.watchQuery(api.legal.notices, legacy ? {} : { seen });
        const read = () => {
            try {
                return Option.getOrElse(decodeNotices(watch.localQueryResult()), () => NO_NOTICES);
            } catch {
                return null;
            }
        };
        get.addFinalizer(watch.onUpdate(() => get.setSelf(read())));
        return read();
    });
}

const filtered = noticeQuery(false);
const legacy = noticeQuery(true);

// Older deployments reject the new argument. Only subscribe to the full catalog after a query error.
export const policyNoticesAtom = Atom.make((get) => get(filtered) ?? get(legacy) ?? NO_NOTICES).pipe(
    Atom.withLabel("legal:notices")
);
