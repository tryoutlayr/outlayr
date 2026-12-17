import { createContext, useContext } from "react";

export interface SettingsSearchControl {
    open: () => void;
    openState: boolean;
    setOpen: (open: boolean) => void;
}

export const SettingsSearchContext = createContext<SettingsSearchControl>({
    open: () => undefined,
    openState: false,
    setOpen: () => undefined,
});

export const useSettingsSearch = () => useContext(SettingsSearchContext);
