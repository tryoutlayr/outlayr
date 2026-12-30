import { KNOWN_DOMAINS } from "@outlayr/backend/confect/lib/bankEmailSender";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

export const MailService = Schema.Literals(["gmail", "outlook"]);

export type MailService = typeof MailService.Type;

const GuidePlace = Schema.Struct({
    /** Epoch ms when `step` was reached. */
    at: Schema.Finite,
    senders: Schema.Array(Schema.String),
    service: MailService,
    /** 0 is choosing senders; one past the last step is a finished rule waiting for its first email. */
    step: Schema.Int,
});

export type BankEmailGuide = typeof GuidePlace.Type;

const PlaceText = Schema.fromJsonString(GuidePlace);
const readPlace = Schema.decodeOption(PlaceText);
const writePlace = Schema.encodeSync(PlaceText);

/** Shared with the web app. Anything unreadable is no guide in progress, never a corrupt value to heal. */
export const BankEmailGuideText = Schema.String.pipe(
    Schema.decodeTo(
        Schema.NullOr(GuidePlace),
        SchemaTransformation.transform({
            decode: (text) => Option.getOrNull(readPlace(text)),
            encode: (place) => (place === null ? "" : writePlace(place)),
        })
    )
);

export const GUIDE_STEPS = { gmail: 5, outlook: 3 } as const satisfies Record<MailService, number>;

/** Gmail's confirmation step, the only one that waits on something outside the phone. */
export const GMAIL_ADD_ADDRESS = 2;

export const isWatching = (guide: BankEmailGuide) => guide.step > GUIDE_STEPS[guide.service];

export interface RecognizedBank {
    readonly domains: readonly string[];
    readonly name: string;
}

export const RECOGNIZED_BANKS: readonly RecognizedBank[] = [...new Set(Object.values(KNOWN_DOMAINS))]
    .map((name) => ({
        domains: Object.entries(KNOWN_DOMAINS).flatMap(([domain, bank]) => (bank === name ? [domain] : [])),
        name,
    }))
    .sort((left, right) => left.name.localeCompare(right.name));

/** What Gmail's From field takes: braces mean any of these. */
export const gmailSenders = (senders: readonly string[]) =>
    senders.length === 1 ? senders.join("") : `{${senders.join(" ")}}`;
