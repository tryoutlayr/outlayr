// Explicit exports win over the star export, so only the active glyphs change.
export * from "../../../apps/app/src/components/dashboard/shell/nav-icons.ts";
export { default as DashboardActiveIcon } from "@hugeicons-pro/core-solid-rounded/DashboardSquare01Icon";
export { default as TransactionsActiveIcon } from "@hugeicons-pro/core-solid-rounded/TransactionHistoryIcon";
export { default as AccountsActiveIcon } from "@hugeicons-pro/core-solid-rounded/BankIcon";
export { default as InsightsActiveIcon } from "@hugeicons-pro/core-solid-rounded/Analytics01Icon";
export { default as BudgetsActiveIcon } from "@hugeicons-pro/core-solid-rounded/PieChartIcon";
export { default as GoalsActiveIcon } from "@hugeicons-pro/core-solid-rounded/Flag02Icon";
export { default as RecurringActiveIcon } from "@hugeicons-pro/core-solid-rounded/RepeatIcon";
export { default as DebtsActiveIcon } from "@hugeicons-pro/core-solid-rounded/HandCoinsIcon";
export { default as InstallmentsActiveIcon } from "@hugeicons-pro/core-solid-rounded/CalendarCheckIn01Icon";
export { default as ImportActiveIcon } from "@hugeicons-pro/core-solid-rounded/Upload04Icon";
export { default as RulesActiveIcon } from "@hugeicons-pro/core-solid-rounded/MagicWand01Icon";
export { default as MoreActiveIcon } from "@hugeicons-pro/core-solid-rounded/MoreHorizontalIcon";
export { default as SettingsActiveIcon } from "@hugeicons-pro/core-solid-rounded/Settings02Icon";

// Solid glyphs are fill-only, and HugeiconsIcon strokes every path once strokeWidth is set.
export const ACTIVE_ICON_STROKE: number | undefined = undefined;
