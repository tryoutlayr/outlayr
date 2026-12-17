import { createContext, useContext } from "react";

export interface SettingsFrameValue {
    actionSlot: HTMLElement | null;
}

export const SettingsFrameContext = createContext<SettingsFrameValue>({ actionSlot: null });

export const useSettingsFrame = () => useContext(SettingsFrameContext);
