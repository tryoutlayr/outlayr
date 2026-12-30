import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { aesDecryptAsync, AESEncryptionKey, aesEncryptAsync, AESSealedData } from "expo-crypto";

import { CalculatorShareFormat } from "@/domain/calculator-share";
import { layer, PAYMENT_PROFILES_KEY, SecureStorage } from "@/lib/secure-storage";

const PROFILES = "outlayr.payment-profiles";

const CalculatorProfile = Schema.Struct({
    fields: Schema.mutable(Schema.Array(Schema.Struct({ label: Schema.NonEmptyString, value: Schema.NonEmptyString }))),
    id: Schema.NonEmptyString,
    method: Schema.NonEmptyString,
    name: Schema.NonEmptyString,
    preferredCurrency: Schema.optionalKey(Schema.NullOr(Schema.NonEmptyString)),
    shareFormat: Schema.optionalKey(CalculatorShareFormat),
});
export type CalculatorProfile = typeof CalculatorProfile.Type;

const Profiles = Schema.fromJsonString(Schema.mutable(Schema.Array(CalculatorProfile)));
const decode = Schema.decodeUnknownOption(Profiles);
const encode = Schema.encodeOption(Profiles);

class PaymentProfileError extends Schema.TaggedError<PaymentProfileError>()("PaymentProfileError", {}) {}

// Keep only the key in SecureStore. The list can outgrow it, and the Keychain can survive a reinstall.
const readProfiles = Effect.gen(function* readProfiles() {
    const storage = yield* SecureStorage;
    const sealed = yield* Effect.tryPromise(() => AsyncStorage.getItem(PROFILES));
    if (!sealed) {
        return [];
    }
    const encoded = yield* storage.get(PAYMENT_PROFILES_KEY);
    if (!encoded) {
        return [];
    }
    const profiles = yield* Effect.tryPromise({
        catch: () => new PaymentProfileError(),
        try: async () => {
            const key = await AESEncryptionKey.import(encoded, "base64");
            const bytes = await aesDecryptAsync(AESSealedData.fromCombined(sealed), key);
            return decode(new TextDecoder().decode(bytes));
        },
    });
    if (Option.isNone(profiles)) {
        return yield* new PaymentProfileError();
    }
    return profiles.value;
});

const writeProfiles = Effect.fn("CalculatorProfiles.write")(function* writeProfiles(profiles: CalculatorProfile[]) {
    const storage = yield* SecureStorage;
    if (profiles.length === 0) {
        yield* Effect.tryPromise(() => AsyncStorage.removeItem(PROFILES));
        yield* storage.remove(PAYMENT_PROFILES_KEY);
        return;
    }
    const raw = encode(profiles);
    if (Option.isNone(raw)) {
        return yield* new PaymentProfileError();
    }
    const existing = yield* storage.get(PAYMENT_PROFILES_KEY);
    const key = yield* Effect.tryPromise(() =>
        existing ? AESEncryptionKey.import(existing, "base64") : AESEncryptionKey.generate()
    );
    if (!existing) {
        yield* storage.set(PAYMENT_PROFILES_KEY, yield* Effect.tryPromise(() => key.encoded("base64")));
    }
    yield* Effect.tryPromise({
        catch: () => new PaymentProfileError(),
        try: async () => {
            const sealed = await aesEncryptAsync(new TextEncoder().encode(raw.value), key);
            await AsyncStorage.setItem(PROFILES, await sealed.combined("base64"));
        },
    });
});

// A sheet may reopen during a save. Lock the read as well as the write so a stale list cannot undo a deletion.
const serial = Semaphore.makeUnsafe(1).withPermits(1);

export function loadCalculatorProfiles() {
    return Effect.runPromise(readProfiles.pipe(serial, Effect.provide(layer)));
}

export function updateCalculatorProfiles(change: (profiles: CalculatorProfile[]) => CalculatorProfile[]) {
    return Effect.runPromise(
        readProfiles.pipe(Effect.map(change), Effect.tap(writeProfiles), serial, Effect.provide(layer))
    );
}

/** Without reading them first, so a list that can't be opened goes too. */
export const clearCalculatorProfiles = writeProfiles([]).pipe(serial, Effect.provide(layer));
