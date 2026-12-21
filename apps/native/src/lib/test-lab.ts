import { requireOptionalNativeModule } from "expo";

// Missing on iOS and on Android binaries built before the module, where it reads as a real device.
export const isTestLab = requireOptionalNativeModule<{ isTestLab: boolean }>("TestLab")?.isTestLab === true;
