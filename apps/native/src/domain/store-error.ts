import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const DETAIL = {
    readableErrorCode: Schema.optional(Schema.String),
    underlyingErrorMessage: Schema.optional(Schema.String),
};

/** One error in a cause chain, as far as an analytics property needs it. */
export interface ErrorLink {
    readonly _tag?: string;
    readonly cause?: ErrorLink;
    readonly code?: string | number;
    readonly readableErrorCode?: string;
    readonly underlyingErrorMessage?: string;
    readonly userInfo?: { readonly readableErrorCode?: string; readonly underlyingErrorMessage?: string };
}

export const ErrorLink: Schema.Codec<ErrorLink> = Schema.Struct({
    _tag: Schema.optional(Schema.String),
    cause: Schema.optional(Schema.suspend((): Schema.Codec<ErrorLink> => ErrorLink)),
    code: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
    ...DETAIL,
    // React Native's rejected promises keep the native error's details here.
    userInfo: Schema.optional(Schema.Struct(DETAIL)),
});

export const readErrorLink = Schema.decodeUnknownOption(ErrorLink);

// RevenueCat on Android puts Play's billing result in its underlying message as "ErrorCode: BILLING_UNAVAILABLE".
const PLAY_CODE = /\bErrorCode: ([A-Z_]+)/;

/** Codes only, never message text: what failed, for an analytics property. */
export interface StoreErrorCodes {
    plans_error_code: string | null;
    plans_error_name: string | null;
    plans_error_tag: string | null;
    plans_store_code: string | null;
}

const sdkLinkOf = (link: ErrorLink, depth = 0): ErrorLink | null => {
    if (link.code !== undefined) {
        return link;
    }
    return link.cause !== undefined && depth < 4 ? sdkLinkOf(link.cause, depth + 1) : null;
};

export function storeErrorCodesOf(link: ErrorLink): StoreErrorCodes {
    const sdk = sdkLinkOf(link);
    const underlying = sdk?.underlyingErrorMessage ?? sdk?.userInfo?.underlyingErrorMessage;
    return {
        plans_error_code: sdk?.code === undefined ? null : String(sdk.code),
        plans_error_name: sdk?.readableErrorCode ?? sdk?.userInfo?.readableErrorCode ?? null,
        plans_error_tag: link._tag ?? null,
        plans_store_code: Option.getOrNull(Option.fromNullishOr(underlying?.match(PLAY_CODE)?.[1])),
    };
}
