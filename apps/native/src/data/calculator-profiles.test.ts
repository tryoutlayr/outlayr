import AsyncStorage from "@react-native-async-storage/async-storage";
import { expect, test, vi } from "vite-plus/test";

import { loadCalculatorProfiles, saveCalculatorProfiles } from "./calculator-profiles";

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

test("payment details cannot be read from a backup without the device key", async () => {
    const profile = {
        fields: [{ label: "Cédula", value: "V-00000000" }],
        id: "personal",
        method: "Pago Móvil",
        name: "Personal",
    };
    await saveCalculatorProfiles([profile]);
    const backup = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
    expect(JSON.stringify(backup)).not.toContain("V-00000000");
    await expect(loadCalculatorProfiles()).resolves.toStrictEqual([profile]);

    await saveCalculatorProfiles([]);
    await expect(loadCalculatorProfiles()).resolves.toStrictEqual([]);
    for (const [key, value] of backup) {
        if (value !== null) {
            await AsyncStorage.setItem(key, value);
        }
    }
    await expect(loadCalculatorProfiles()).resolves.toStrictEqual([]);
});
