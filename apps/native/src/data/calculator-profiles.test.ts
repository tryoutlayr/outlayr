import AsyncStorage from "@react-native-async-storage/async-storage";
import { beforeEach, expect, test, vi } from "vite-plus/test";

import { loadCalculatorProfiles, updateCalculatorProfiles } from "./calculator-profiles";

const keychain = vi.hoisted(() => new Map<string, string>());

// Exercise Expo's Web Crypto implementation in place of the native JSI module.
vi.mock("expo", async (original) => ({
    ...(await original<typeof import("expo")>()),
    registerWebModule: (Module: new () => object) => new Module(),
}));
vi.mock(
    "../../node_modules/expo-crypto/build/aes/ExpoCryptoAES.js",
    () => import("../../node_modules/expo-crypto/build/aes/ExpoCryptoAES.web.js")
);

vi.mock("expo-secure-store", () => ({
    deleteItemAsync: async (key: string) => keychain.delete(key),
    getItemAsync: async (key: string) => keychain.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => keychain.set(key, value),
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
}));

beforeEach(async () => {
    await AsyncStorage.clear();
    keychain.clear();
});

test("payment details cannot be read from a backup without the device key", async () => {
    const profile = {
        fields: [{ label: "Cédula", value: "V-00000000" }],
        id: "personal",
        method: "Pago Móvil",
        name: "Personal",
    };
    await updateCalculatorProfiles(() => [profile]);
    const backup = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
    expect(JSON.stringify(backup)).not.toContain("V-00000000");
    await expect(loadCalculatorProfiles()).resolves.toStrictEqual([profile]);

    await updateCalculatorProfiles(() => []);
    await expect(loadCalculatorProfiles()).resolves.toStrictEqual([]);
    for (const [key, value] of backup) {
        if (value !== null) {
            await AsyncStorage.setItem(key, value);
        }
    }
    await expect(loadCalculatorProfiles()).resolves.toStrictEqual([]);
});

test("two sheets saving together keep both payment profiles", async () => {
    const profile = {
        id: "first",
        name: "Personal",
        method: "Transfer",
        fields: [{ label: "Alias", value: "example" }],
    };
    await Promise.all([
        updateCalculatorProfiles((all) => [...all, profile]),
        updateCalculatorProfiles((all) => [...all, { ...profile, id: "second" }]),
    ]);
    expect((await loadCalculatorProfiles()).map(({ id }) => id).sort()).toStrictEqual(["first", "second"]);
});

test("adding encrypted preferences keeps legacy profiles readable and remembers an explicit currency reset", async () => {
    const legacy = {
        id: "old",
        name: "Personal",
        method: "Zelle",
        fields: [{ label: "Email", value: "example@example.com" }],
    };
    await updateCalculatorProfiles(() => [legacy]);
    const preferred = { ...legacy, id: "new", preferredCurrency: "EUR", shareFormat: "image" as const };
    const reset = { ...legacy, id: "reset", preferredCurrency: null, shareFormat: "details" as const };
    await updateCalculatorProfiles((all) => [...all, preferred, reset]);
    await expect(loadCalculatorProfiles()).resolves.toStrictEqual([legacy, preferred, reset]);
});
