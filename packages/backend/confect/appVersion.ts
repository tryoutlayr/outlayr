import * as Schema from "effect/Schema";

export const MinimumAppVersion = Schema.Struct({
    ios: Schema.NullOr(Schema.String),
    android: Schema.NullOr(Schema.String),
});

// null means no floor; raise a platform's value to make older store builds show the update-required screen.
export const MINIMUM_APP_VERSION: typeof MinimumAppVersion.Type = { ios: null, android: null };
