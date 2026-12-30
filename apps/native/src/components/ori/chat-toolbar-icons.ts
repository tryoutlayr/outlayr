import type { Stack } from "expo-router";
import type { ComponentProps } from "react";

type Icon = ComponentProps<typeof Stack.Toolbar.Icon>;

export const HISTORY_ICON: Icon = { sf: "clock.arrow.circlepath" };
export const NEW_CHAT_ICON: Icon = { sf: "square.and.pencil" };
