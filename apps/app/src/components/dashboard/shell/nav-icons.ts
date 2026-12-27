// The hosted build swaps this module for packages/web-icons-pro, which draws the active row solid
// (see apps/app/vite.config.ts). Token-less source builds keep these free glyphs.
export {
    default as DashboardIcon,
    default as DashboardActiveIcon,
} from "@hugeicons/core-free-icons/DashboardSquare01Icon";
export {
    default as TransactionsIcon,
    default as TransactionsActiveIcon,
} from "@hugeicons/core-free-icons/TransactionHistoryIcon";
export { default as AccountsIcon, default as AccountsActiveIcon } from "@hugeicons/core-free-icons/BankIcon";
export { default as InsightsIcon, default as InsightsActiveIcon } from "@hugeicons/core-free-icons/Analytics01Icon";
export { default as BudgetsIcon, default as BudgetsActiveIcon } from "@hugeicons/core-free-icons/PieChartIcon";
export { default as GoalsIcon, default as GoalsActiveIcon } from "@hugeicons/core-free-icons/Flag02Icon";
export { default as RecurringIcon, default as RecurringActiveIcon } from "@hugeicons/core-free-icons/RepeatIcon";
export { default as DebtsIcon, default as DebtsActiveIcon } from "@hugeicons/core-free-icons/HandCoinsIcon";
export {
    default as InstallmentsIcon,
    default as InstallmentsActiveIcon,
} from "@hugeicons/core-free-icons/CalendarCheckIn01Icon";
export { default as ImportIcon, default as ImportActiveIcon } from "@hugeicons/core-free-icons/Upload04Icon";
export { default as RulesIcon, default as RulesActiveIcon } from "@hugeicons/core-free-icons/MagicWand01Icon";
export { default as MoreIcon, default as MoreActiveIcon } from "@hugeicons/core-free-icons/MoreHorizontalIcon";
export { default as SettingsIcon, default as SettingsActiveIcon } from "@hugeicons/core-free-icons/Settings02Icon";

export const ACTIVE_ICON_STROKE: number | undefined = 1.6;
