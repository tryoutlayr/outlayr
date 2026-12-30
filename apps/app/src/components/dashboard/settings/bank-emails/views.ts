import * as Schema from "effect/Schema";

const BankEmailView = Schema.Literals([
    "address",
    "confirmation",
    "email",
    "forwarding",
    "guide",
    "help",
    "manage",
    "sender",
]);
export type BankEmailView = typeof BankEmailView.Type;

/** No view opens on whatever the setup is waiting for. */
export const bankEmailSearch = Schema.toStandardSchemaV1(
    Schema.Struct({ id: Schema.optional(Schema.String), view: Schema.optional(BankEmailView) })
);
