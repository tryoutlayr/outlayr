import { SchemaToValidator } from "@confect/core";
import { McpServer, tool } from "@convex-dev/mcp";
import type { ToolCtx } from "@convex-dev/mcp";
import type { Auth } from "convex/server";
import { ConvexError, v } from "convex/values";
import * as Schema from "effect/Schema";

import { components, internal } from "../convex/_generated/api";
import { action, internalAction } from "../convex/_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "../convex/_generated/server";
import { randomSecret } from "./accountDeletion";
import { optionalUserId } from "./lib/auth";
import { mcpConsentUrl } from "./lib/config";
import { normalizeDomain } from "./lib/ledgerPrompt";
import { withAnalytics } from "./lib/mcpAnalytics";
import { statesLedgerDay } from "./lib/mcpLedgerDay";
import { writesNeedPro } from "./lib/mcpProGate";
import { logoExists } from "./lib/merchantLogo";
import { runEdge, runEdgeSync } from "./lib/runEdge";
import { sha256Hex } from "./lib/sha256Hex";
import { DeleteEntryInput, DeletedEntry, LogEntryInput, LoggedEntry, Tags, UpdateEntryInput } from "./mcpEntries";
import {
    ImportTransactionsInput,
    ImportTransactionsResult,
    PreviewImportInput,
    PreviewImportResult,
} from "./mcpImport";
import {
    AccountBalances,
    BudgetStatus,
    CardStatement,
    CardStatementInput,
    ExportCsv,
    ExportCsvInput,
    NetWorthHistory,
    NetWorthHistoryInput,
    RecentTransactions,
    RecentTransactionsInput,
    SearchTransactions,
    SearchTransactionsInput,
    SpendingSummary,
    SpendingSummaryInput,
    SpendingTrend,
    SpendingTrendInput,
    UpcomingCharges,
} from "./mcpLedger";
import type { MerchantArtworkPage } from "./mcpManagement";
import {
    Account,
    AccountCheck,
    Categories,
    Category,
    CreateAccountInput,
    CreateBudgetInput,
    CreateCategoryInput,
    CreateGoalInput,
    CreateInstallmentPurchaseInput,
    CreatedAccount,
    CreatedInstallmentPurchase,
    Goals,
    Goal,
    Installments,
    LinkedInstallmentPayment,
    LinkInstallmentPaymentInput,
    ListInstallmentsInput,
    UpdatedInstallmentPlan,
    UpdateInstallmentPlanInput,
    ListCategoriesInput,
    ListGoalsInput,
    LoggedTransfer,
    LogTransferInput,
    MarkAccountCheckedInput,
    MerchantRule,
    MerchantRules,
    RemovedMerchantRule,
    RemoveMerchantRuleInput,
    Merchants,
    SavedBudget,
    SearchMerchantsInput,
    SearchTransfersInput,
    Transfer,
    Transfers,
    UpdateTransferInput,
    SetMerchantRuleInput,
    UpdateAccountInput,
    UpdateBudgetInput,
    UpdateCategoryInput,
    UpdateGoalInput,
    UpdateMerchantArtworkInput,
    UpdatedMerchantArtwork,
} from "./mcpManagement";
import { photoTools } from "./mcpPhotos";
import { scheduleTools } from "./mcpScheduleTools";

const TIMESTAMP_HELP =
    "For an exact time, pass `timestamp` in ISO 8601 with Z or an offset, for example 2026-10-08T12:35:00-04:00 (up to milliseconds). Results use UTC. If supplied, `date` must match the timestamp's ledger day.";
const READ = "ledger:read";
const WRITE = "ledger:write";
const MANAGE = "ledger:manage";
const EDIT = "ledger:edit";
const GOALS = "ledger:goals:read";
const SERVER = { name: "com.tryoutlayr/ledger", version: "0.1.0" };
const Whoami = Schema.Struct({ email: Schema.String });

const ACCOUNT_OPTIONS =
    "Set artwork with an optional color (#RRGGBB) and at most one icon, emoji, website domain for a logo, or imageKey from upload_photo, create_photo_upload_link or a logo already in the ledger. Only cards (liabilities other than loans) take a positive creditLimit in the account currency and a billing cycle of statementDay and paymentDay (1–31).";

async function checkLogo(website: string | undefined) {
    const domain = website === undefined ? null : normalizeDomain(website);
    if (domain !== null && !(await runEdge(logoExists(domain)))) {
        throw new ConvexError(`Outlayr could not find a logo for ${domain}.`);
    }
}

function requireScopes(user: { scopes: string[] }, ...scopes: string[]) {
    if (!scopes.every((scope) => user.scopes.includes(scope))) {
        throw new ConvexError(`This tool also requires ${scopes.join(" and ")}.`);
    }
}

function hasRunQuery(ctx: { auth: Auth }): ctx is ActionCtx | MutationCtx | QueryCtx {
    return "runQuery" in ctx;
}

class AccountMcpServer extends McpServer {
    override async authenticate(ctx: ToolCtx, request: Request) {
        const user = await super.authenticate(ctx, request);
        return user && (await ctx.runQuery(internal.accountStatus.isLive, { userId: user.userId })) ? user : null;
    }
}

export const mcp: McpServer = new AccountMcpServer(components.mcp, {
    consentUrl: runEdgeSync(mcpConsentUrl),
    instructions:
        "Read the signed-in user's Outlayr ledger, and, with permission, log, change or delete entries, change repeating schedules, or manage categories, budgets, goals, and merchant rules. Amounts are in each entry's own currency unless a tool says main currency. Everything reflects what the user's devices last synced. Tools that read or take dates start their result with today's date and the ledger's time zone; every date is a day in that zone. Reading is free. Every tool that changes the ledger needs Outlayr Pro, a paid plan, except remove_merchant_rule; when a tool says the account is on the free plan, tell the user they need Pro and where to upgrade instead of retrying.",
    name: SERVER.name,
    scopes: {
        [READ]: "See your email address and read your accounts, balances, categories, budgets, installments, transfers and entries",
        [MANAGE]: "Create and change categories, budgets and goals, and manage merchant rules",
        [GOALS]: "Read your savings goals and debt payoff plans",
        [WRITE]: "Add expenses and income for you",
        [EDIT]: "Change or delete your entries, change, pause or stop repeating ones, add or edit transfers, add purchases in installments, link payments to installments, upload photos for merchants and accounts, and create, edit or archive accounts, including card settings and balance checks",
    },
    title: "Outlayr ledger",
    warnings: false,
    tools: withAnalytics(
        SERVER,
        writesNeedPro(
            {
                account_balances: statesLedgerDay(
                    tool({
                        annotations: { readOnlyHint: true },
                        description:
                            "Every account's balance today, as on Outlayr's Accounts screen: in the account's own currency and in the user's main currency, with its kind, artwork, credit limit, statement and payment days, when it was last checked, and what the user owns, owes and is worth in total. A kind is `asset`, `liability`, or `person`: someone the user lent to or borrowed from, positive when they owe the user and negative when the user owes them, so it counts as owned or owed by its sign. People are listed here though the Accounts screen leaves them out. Entries and transfers dated later than now are not counted. `exact` is false when a rate was missing and part of a figure stayed at face value. Pass an account's `version` as `expectedVersion` to update_account. `checkedAt` is when the user last confirmed the balance against the bank, in UTC, and `balanceAtCheck` is what the ledger holds today for that moment, in the account's own currency; both are null when it was never checked. An entry logged later with an earlier date moves `balanceAtCheck`, so a figure that no longer matches the bank points to one.",
                        handler: (ctx, _args, user) => ctx.runQuery(internal.mcpLedger.accountBalances, { user }),
                        returns: SchemaToValidator.compileSchema(AccountBalances),
                        scope: READ,
                    })
                ),
                card_statement: statesLedgerDay(
                    tool({
                        annotations: { readOnlyHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(CardStatementInput)).fields,
                        description:
                            "The last closed statement of one card, worked out by Outlayr from the user's ledger. It is not the bank's figure: say so when you quote it. Use the `id` of a `liability` account from account_balances. The statement covers `periodStart` to `periodEnd`, both inclusive, and is due on `dueDate`: the card's payment day, or the date the user or update_account set for this one statement. `statementAmount` is what it asked for when it closed, without installments due after the card's payment day. `remainingDue` is the figure on Outlayr's card view: that amount less payments, refunds and other money in since then, with installments as they stand today. Purchases after `periodEnd` belong to the next statement; account_balances has the current balance. Amounts are in the card's `currency`, stated positive, and null when the account was opened after `periodEnd`. `exact` is false when a rate was missing, so a figure may be off. Fails when the account is not a card, or has no statement day and payment day in Outlayr.",
                        handler: (ctx, args, user) => ctx.runQuery(internal.mcpLedger.cardStatement, { ...args, user }),
                        returns: SchemaToValidator.compileSchema(CardStatement),
                        scope: READ,
                    })
                ),
                create_account: tool({
                    annotations: { destructiveHint: false, idempotentHint: true },
                    args: SchemaToValidator.compileSchema(Schema.Struct(CreateAccountInput)).fields,
                    description: `Create an asset or liability account. \`currency\` is an ISO 4217 code, or USDT or USDC. \`initialBalance\` is the opening balance in that currency, default 0, and may be negative for an overdraft. A live account with the same name, any case, is refused. Reuse idempotencyKey on retry; a key stays matched to its request for 30 days. ${
                        ACCOUNT_OPTIONS
                    }`,
                    handler: async (ctx, args, user) => {
                        // A temporary logo failure must not reject a retry of an already saved account.
                        const domain =
                            args.artwork?.website === undefined ? null : normalizeDomain(args.artwork.website);
                        const logoVerified = domain !== null && (await runEdge(logoExists(domain)));
                        return ctx.runMutation(internal.mcpManagement.createAccount, { ...args, logoVerified, user });
                    },
                    returns: SchemaToValidator.compileSchema(CreatedAccount),
                    scope: EDIT,
                }),
                update_account: tool({
                    annotations: { openWorldHint: false },
                    args: SchemaToValidator.compileSchema(Schema.Struct(UpdateAccountInput)).fields,
                    description: `Edit an account, archive it or restore it without changing its ID. Use accountId and expectedVersion from account_balances. \`archived\` true hides it from accounts and balances; false restores it. Person accounts cannot be changed here. Omit fields to keep them. Supplying artwork replaces the whole design. Pass null to clear artwork, creditLimit or both cycle days. When the bank moves the due date of a card's last statement, set \`statementDueDate\` (YYYY-MM-DD) and leave paymentDay alone: later statements stay on paymentDay. Null goes back to it. card_statement shows the result. ${
                        ACCOUNT_OPTIONS
                    }`,
                    handler: async (ctx, args, user) => {
                        await checkLogo(args.artwork?.website);
                        return ctx.runMutation(internal.mcpManagement.updateAccount, { ...args, user });
                    },
                    returns: SchemaToValidator.compileSchema(Account),
                    scope: EDIT,
                }),
                mark_account_checked: tool({
                    annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
                    args: SchemaToValidator.compileSchema(Schema.Struct(MarkAccountCheckedInput)).fields,
                    description: [
                        "Marks an account as checked now, after the user compared its balance with the bank. It creates no entry and moves no money. Requires ledger:read.",
                        "`accountId` comes from account_balances. Person accounts and archived accounts cannot be checked.",
                        "`balance` is the balance the bank shows now, in the account's currency and signed as account_balances shows it: what a card owes is negative. Take it from the user or their statement, never from account_balances.",
                        "When it equals the ledger, `checked` is true and `checkedAt` is the time of the check.",
                        "Otherwise nothing is saved, `checked` is false, and `difference` is `balance` minus `ledgerBalance`. Tell the user and help them find the missing or wrong entry; never add an entry just to close the gap.",
                        "`exact` is false when a rate was missing, so `ledgerBalance` may be off.",
                        "Reuse idempotencyKey on retry so the time does not move, and use a new one for each new check; a key stays matched to its request for 30 days.",
                    ].join(" "),
                    handler: (ctx, args, user) => {
                        requireScopes(user, READ);
                        return ctx.runMutation(internal.mcpManagement.markAccountChecked, { ...args, user });
                    },
                    returns: SchemaToValidator.compileSchema(AccountCheck),
                    scope: EDIT,
                }),
                budget_status: statesLedgerDay(
                    tool({
                        annotations: { readOnlyHint: true },
                        description:
                            "Where the user's budgets stand in the current window, as on Outlayr's Budgets screen, in their main currency: the overall budget and each category budget with its period, window dates (`from` and `to`, inclusive), limit, carry-over from earlier windows when rollover is on, the effective limit, spent, remaining and whether it is over. A category budget counts its subcategories, which are listed. `exact` is false when an exchange rate is missing: either `spent` leaves some entries out, or `limit` reads 0 because the configured amount can't be converted.",
                        handler: (ctx, _args, user) => ctx.runQuery(internal.mcpLedger.budgetStatus, { user }),
                        returns: SchemaToValidator.compileSchema(BudgetStatus),
                        scope: READ,
                    })
                ),
                list_categories: tool({
                    annotations: { readOnlyHint: true },
                    args: SchemaToValidator.compileSchema(Schema.Struct(ListCategoriesInput)).fields,
                    description:
                        "List the user's categories with stable IDs, income or expense kind, parent IDs and versions. Omit kind to list both kinds.",
                    handler: (ctx, args, user) =>
                        ctx.runQuery(internal.mcpManagement.listCategories, { ...args, user }),
                    returns: SchemaToValidator.compileSchema(Categories),
                    scope: READ,
                }),
                list_tags: tool({
                    annotations: { readOnlyHint: true },
                    description:
                        "The signed-in user's tags, each with its stable ID and how many live entries carry it. Deleted tags, deleted links and deleted entries are not counted. Names come back sorted, ignoring case.",
                    handler: (ctx, _args, user) => ctx.runQuery(internal.mcpEntries.listTags, { user }),
                    returns: SchemaToValidator.compileSchema(Tags),
                    scope: READ,
                }),
                create_category: tool({
                    annotations: { destructiveHint: false, idempotentHint: true },
                    args: SchemaToValidator.compileSchema(Schema.Struct(CreateCategoryInput)).fields,
                    description:
                        "Create an income or expense category. Supply parentId to make it a subcategory of the same kind. Optional color is #RRGGBB. Choose an Outlayr icon name or an emoji. Reuse idempotencyKey on retry; a key stays matched to its request for 30 days.",
                    handler: (ctx, args, user) =>
                        ctx.runMutation(internal.mcpManagement.createCategory, { ...args, user }),
                    returns: SchemaToValidator.compileSchema(Category),
                    scope: MANAGE,
                }),
                update_category: tool({
                    annotations: { openWorldHint: false },
                    args: SchemaToValidator.compileSchema(Schema.Struct(UpdateCategoryInput)).fields,
                    description:
                        "Rename, move or change the artwork of a category without changing its ID. Set color, icon or emoji to null to clear it. Use categoryId and expectedVersion from list_categories. In patch, parentId null moves it to the top level.",
                    handler: (ctx, args, user) =>
                        ctx.runMutation(internal.mcpManagement.updateCategory, { ...args, user }),
                    returns: SchemaToValidator.compileSchema(Category),
                    scope: MANAGE,
                }),
                create_budget: statesLedgerDay(
                    tool({
                        annotations: { destructiveHint: false, idempotentHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(CreateBudgetInput)).fields,
                        description:
                            "Create an overall or expense category budget. Amount is in the specified currency. Period is day, week, month or year. Optional startDate is YYYY-MM-DD in the user's time zone, default the start of the current period. Reuse idempotencyKey on retry; a key stays matched to its request for 30 days. Requires ledger:read.",
                        handler: (ctx, args, user) => {
                            requireScopes(user, READ);
                            return ctx.runMutation(internal.mcpManagement.createBudget, { ...args, user });
                        },
                        returns: SchemaToValidator.compileSchema(SavedBudget),
                        scope: MANAGE,
                    })
                ),
                update_budget: statesLedgerDay(
                    tool({
                        annotations: { openWorldHint: false },
                        args: SchemaToValidator.compileSchema(Schema.Struct(UpdateBudgetInput)).fields,
                        description:
                            "Change the limit, currency, period, start date or rollover of an existing budget. Use budgetId and expectedVersion from budget_status. Requires ledger:read. An amount without a currency uses the budget's configured currency. A currency change without an amount keeps the same number in the new currency. Changing period starts a new window unless startDate is supplied.",
                        handler: (ctx, args, user) => {
                            requireScopes(user, READ);
                            return ctx.runMutation(internal.mcpManagement.updateBudget, { ...args, user });
                        },
                        returns: SchemaToValidator.compileSchema(SavedBudget),
                        scope: MANAGE,
                    })
                ),
                list_goals: statesLedgerDay(
                    tool({
                        annotations: { readOnlyHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(ListGoalsInput)).fields,
                        description:
                            "List savings goals and debt payoff plans with linked account, target, progress and monthly pace. Amounts are in each goal's currency. Use accountId from account_balances to filter. Progress can be null when rates or the linked account are unavailable.",
                        handler: (ctx, args, user) => ctx.runQuery(internal.mcpManagement.listGoals, { ...args, user }),
                        returns: SchemaToValidator.compileSchema(Goals),
                        scope: GOALS,
                    })
                ),
                create_goal: statesLedgerDay(
                    tool({
                        annotations: { destructiveHint: false, idempotentHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(CreateGoalInput)).fields,
                        description:
                            "Create a savings goal for an asset account, or a payoff plan for a liability with a debt or a person account with any balance. An account has one payoff plan; change it with update_goal. Use accountId from account_balances. The targetDate is a future YYYY-MM-DD in the user's time zone. A payoff plan needs one; omit it for a savings goal with no deadline, which the web app shows and the mobile app hides until it has a date. Savings targetAmount is in the account currency; payoff targets zero. Requires ledger:read and ledger:goals:read. Reuse idempotencyKey on retry; a key stays matched to its request for 30 days.",
                        handler: (ctx, args, user) => {
                            requireScopes(user, READ, GOALS);
                            return ctx.runMutation(internal.mcpManagement.createGoal, { ...args, user });
                        },
                        returns: SchemaToValidator.compileSchema(Goal),
                        scope: MANAGE,
                    })
                ),
                update_goal: statesLedgerDay(
                    tool({
                        annotations: { openWorldHint: false },
                        args: SchemaToValidator.compileSchema(Schema.Struct(UpdateGoalInput)).fields,
                        description:
                            "Change a goal's name, target or deadline while preserving its starting balance. Use goalId and expectedVersion from list_goals. Omit targetDate to keep the deadline, pass a future YYYY-MM-DD to change it, or pass null to clear it from a savings goal. The mobile app hides a goal with no deadline until it has a date. A payoff plan always needs a deadline. Requires ledger:read and ledger:goals:read.",
                        handler: (ctx, args, user) => {
                            requireScopes(user, READ, GOALS);
                            return ctx.runMutation(internal.mcpManagement.updateGoal, { ...args, user });
                        },
                        returns: SchemaToValidator.compileSchema(Goal),
                        scope: MANAGE,
                    })
                ),
                search_merchants: tool({
                    annotations: { readOnlyHint: true },
                    args: SchemaToValidator.compileSchema(Schema.Struct(SearchMerchantsInput)).fields,
                    description:
                        "Find merchant notes and statement descriptions in the user's synced entries, grouped by merchant within each page. Each merchant's `id` can be passed as `merchantId` when adding or changing an entry to reuse its name and its `icon`, `emoji` or `imageKey` artwork; when all three are null, a later page may hold an entry that has artwork. Returns personal rules when the connection has management access. An empty query lists all merchants in the page. Limit controls the number of entries examined per page (1 to 100, default 50). A page with no match can still have a nextCursor; pass it as cursor with the same query to continue.",
                    handler: (ctx, args, user) =>
                        ctx.runQuery(internal.mcpManagement.searchMerchants, { ...args, user }),
                    returns: SchemaToValidator.compileSchema(Merchants),
                    scope: READ,
                }),
                list_merchant_rules: tool({
                    annotations: { readOnlyHint: true },
                    description:
                        "List all personal merchant rules, including rules that have never matched an entry. Requires ledger:read and ledger:manage.",
                    handler: (ctx, _args, user) => {
                        requireScopes(user, MANAGE);
                        return ctx.runQuery(internal.mcpManagement.listMerchantRules, { user });
                    },
                    returns: SchemaToValidator.compileSchema(MerchantRules),
                    scope: READ,
                }),
                remove_merchant_rule: tool({
                    annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
                    args: SchemaToValidator.compileSchema(Schema.Struct(RemoveMerchantRuleInput)).fields,
                    description:
                        "Remove a personal merchant rule by its ID from list_merchant_rules. Existing entries keep their saved fields. Unlike other changes, this does not require Pro, so users keep control of their own rules after Pro ends.",
                    handler: (ctx, args, user) =>
                        ctx.runMutation(internal.mcpManagement.removeMerchantRule, { ...args, user }),
                    returns: SchemaToValidator.compileSchema(RemovedMerchantRule),
                    scope: MANAGE,
                }),
                set_merchant_rule: tool({
                    annotations: { idempotentHint: true, openWorldHint: false },
                    args: SchemaToValidator.compileSchema(Schema.Struct(SetMerchantRuleInput)).fields,
                    description:
                        "Set a rule that renames a matching statement description and suggests a category on future log_entry calls. Supply the categoryId from list_categories. Optional currency narrows the match. Optional icon and imageKey set artwork for future entries. imageKey comes from upload_photo or create_photo_upload_link. Omit artwork to keep it or pass null to clear it. Repeating the descriptor and currency updates that rule. Existing entries keep their saved fields; update_merchant_artwork changes their image.",
                    handler: (ctx, args, user) =>
                        ctx.runMutation(internal.mcpManagement.setMerchantRule, { ...args, user }),
                    returns: SchemaToValidator.compileSchema(MerchantRule),
                    scope: MANAGE,
                }),
                ...photoTools(EDIT, () => mcp.siteUrl),
                update_merchant_artwork: tool({
                    annotations: { idempotentHint: true, openWorldHint: false },
                    args: SchemaToValidator.compileSchema(Schema.Struct(UpdateMerchantArtworkInput)).fields,
                    description: [
                        "Changes the image on every existing entry of one merchant, past and upcoming. Notes, categories and merchant rules stay as they are. New entries do not pick the image up on their own, except the next charges of a repeating entry; use set_merchant_rule for those.",
                        "`descriptor` is the merchant as it appears on the entries; case, accents, spacing and punctuation are ignored. When search_merchants lists several `descriptors` for a merchant, call this once for each that differs beyond those.",
                        "Provide one of `website`, the merchant's domain such as starbucks.com, to use its logo, or `imageKey`, one search_merchants shows for any merchant, or one from upload_photo or create_photo_upload_link.",
                        "Optional `currency` narrows the match to entries in that currency.",
                        "Transfers and card fees are left out. Returns how many entries `changed`, and how many matching entries `kept` an icon, emoji or color someone chose.",
                    ].join(" "),
                    handler: async (ctx, args, user) => {
                        await checkLogo(args.website);
                        let changed = 0;
                        let kept = 0;
                        let cursor: string | null = null;
                        do {
                            // oxlint-disable-next-line no-await-in-loop -- each page starts at the previous page's cursor.
                            const page: typeof MerchantArtworkPage.Type = await ctx.runMutation(
                                internal.mcpManagement.updateMerchantArtwork,
                                { ...args, cursor, user }
                            );
                            changed += page.changed;
                            kept += page.kept;
                            cursor = page.nextCursor;
                        } while (cursor !== null);
                        return { changed, kept };
                    },
                    returns: SchemaToValidator.compileSchema(UpdatedMerchantArtwork),
                    scope: EDIT,
                }),
                log_entry: statesLedgerDay(
                    tool({
                        annotations: { destructiveHint: false },
                        args: SchemaToValidator.compileSchema(Schema.Struct(LogEntryInput)).fields,
                        description: [
                            "Adds one expense or income to the signed-in user's Outlayr ledger. Their devices receive it on the next sync, as if they had logged it in the app. Returns the entry as saved; check `merchant` and `details` in it.",
                            "`amount` is positive; `kind` says which way the money moved.",
                            "`currency` is an ISO 4217 code, default the user's main currency. The stablecoins Tether and USD Coin use USDT and USDC.",
                            "`categoryId` accepts a stable ID from list_categories and takes precedence over the category name.",
                            "`category` is one of the user's category names for that kind, any case. Omitted, Outlayr uses a matching merchant rule or files it where the same note went last time. A wrong or missing category fails and lists the names.",
                            "`merchantId` is an `id` from search_merchants: the entry takes that merchant's name and artwork. To file under a merchant the user already has, pass it instead of `note`; passing both is refused.",
                            "`note` is the merchant or a short description. Pass null when there is no merchant: the entry reads back with an empty `note` and a null `merchant.name`, and the app titles it with its category.",
                            "`details` is an optional separate note about this purchase, shown as Note in the app.",
                            "`date` is YYYY-MM-DD in the ledger's time zone. Today or omitted defaults to now, other days to local noon.",
                            TIMESTAMP_HELP,
                            "`account` is an account name, optional.",
                            "`repeat` makes it recurring: `every` is day, week, month or year, optional `interval` is how many of those between charges (1 to 365, default 1), and optional `until` is the last YYYY-MM-DD, which cannot be before the entry's date. It then appears in upcoming_charges.",
                            "`tags` is up to 10 tag names; a name that does not exist is created.",
                            "`idempotencyKey` is any unique string for this entry: send the same one on a retry so it is not logged twice. A retry with a different amount, currency, kind, repeat or explicit timestamp is refused.",
                            "`id` and `version` identify the saved entry for the update and delete tools.",
                        ].join(" "),
                        handler: (ctx, args, user) => ctx.runMutation(internal.mcpEntries.logEntry, { user, ...args }),
                        returns: SchemaToValidator.compileSchema(LoggedEntry),
                        scope: WRITE,
                    })
                ),
                preview_import: statesLedgerDay(
                    tool({
                        annotations: { readOnlyHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(PreviewImportInput)).fields,
                        description: [
                            "Checks a batch of up to 100 statement rows before anything is written. Preview first, show the user the ready rows, the likely duplicates with their matches, and the unresolved rows with their problems, and import only what the user approves.",
                            "`rows` is 1 to 100 rows; split a longer statement into batches and import each before previewing the next. Each row has a unique `rowId` of 1 to 200 characters, `kind`, positive `amount`, and a ledger `date` (YYYY-MM-DD) or `timestamp`; optional `currency` defaults to the user's main currency, then USD, and optional `note` is the statement description.",
                            TIMESTAMP_HELP,
                            "`account` or `accountId` as a name or stable ID; null or omitted means no account. IDs win over names.",
                            "`category` or `categoryId` as a name or stable ID; IDs win over names. Omitted, Outlayr infers from a merchant rule, then where the same note was last filed. Pass `category: null` (or `categoryId: null`) to leave a category blank and never infer one. An unresolved row with no match is listed instead of guessed.",
                            "Leave out transfers between the user's own accounts; use log_transfer for those.",
                            "Likely duplicates match the ledger by accounting day, amount, currency, kind and an equal or missing account, or within 3 days with the same merchant notes; a row matching an earlier row in the batch with the same day, amount, currency, kind, account and note is also flagged. Best matches come first, up to 5 each.",
                            "Returns `ready`, `duplicates`, and `unresolved`; each item in `ready` and `duplicates` carries a normalized `row` to pass back unchanged to import_transactions.",
                            "Previewing is free; importing needs Outlayr Pro.",
                        ].join(" "),
                        handler: (ctx, args, user) => {
                            requireScopes(user, READ, WRITE);
                            return ctx.runQuery(internal.mcpEntries.previewImport, { ...args, user });
                        },
                        returns: SchemaToValidator.compileSchema(PreviewImportResult),
                        scope: WRITE,
                    })
                ),
                import_transactions: statesLedgerDay(
                    tool({
                        annotations: { destructiveHint: false, idempotentHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(ImportTransactionsInput)).fields,
                        description: [
                            "Imports the rows the user approved after preview_import. Preview first and show the user the ready rows, duplicates and unresolved rows; import only the rows the user approved.",
                            "Pass each approved `row` from preview_import unchanged in `rows`, with `allowDuplicate: true` only on a row the user approved despite a likely duplicate; any flagged row without it refuses the whole batch.",
                            "`idempotencyKey` is 1 to 200 characters. On a retry reuse the same idempotencyKey and rows: a row already saved is not written again, and a row the user deleted since stays deleted.",
                            "Every new row is checked again against the same rules, and any problem or unapproved duplicate refuses the whole batch without writing anything. Leave out transfers between the user's own accounts; use log_transfer for those. To leave a category blank, pass `category: null` (or `categoryId: null`) when previewing; the approved row then carries `categoryId: null`.",
                            "Importing needs Outlayr Pro; previewing does not. Returns the number `imported` and each row's `id`, `version` and status: imported, alreadyImported or deletedSince.",
                        ].join(" "),
                        handler: (ctx, args, user) =>
                            ctx.runMutation(internal.mcpEntries.importEntries, { ...args, user }),
                        returns: SchemaToValidator.compileSchema(ImportTransactionsResult),
                        scope: WRITE,
                    })
                ),
                update_entry: statesLedgerDay(
                    tool({
                        annotations: { openWorldHint: false },
                        args: SchemaToValidator.compileSchema(Schema.Struct(UpdateEntryInput)).fields,
                        description: [
                            "Changes one entry in the signed-in user's Outlayr ledger, as if they had edited it in the app. Only the fields you pass change. Returns the entry as saved, with its `merchant`, `details` and new version.",
                            "`entryId` and `expectedVersion` come from recent_transactions or search_transactions. A stale version fails with a message to read the entry again.",
                            "`amount` is positive; `kind` says which way the money moved.",
                            "`currency` is an ISO 4217 code, or USDT or USDC.",
                            "`categoryId` accepts a stable ID from list_categories; null clears it, and a category of the wrong kind for the entry is refused.",
                            "`accountId` accepts a stable ID from account_balances; null clears it.",
                            "`merchantId` is an `id` from search_merchants: the entry takes that merchant's name and artwork and keeps its category unless you pass `categoryId`. Passing it with `note` is refused.",
                            "`note` renames the merchant or short description and keeps the artwork. Null or an empty note clears the merchant with its artwork, and the app titles the entry with its category. Omit it to keep the merchant.",
                            "`details` is the separate note about this purchase, shown as Note in the app; null clears it.",
                            "`date` is YYYY-MM-DD in the ledger's time zone. Repeating the same day keeps the original time.",
                            TIMESTAMP_HELP,
                            "When `amount`, `currency`, `date` or `timestamp` changes, the USD value and exchange rate are frozen again like a new entry.",
                            "Use update_transfer for transfers and their fees, and update_installment_plan for a purchase paid in installments and its fees. Card fees and purchases with a card fee must be edited in the Outlayr app. An entry that still carries a schedule is refused, so an edit here never changes one: use correct_posted_charge for that one charge or update_schedule for the ones to come.",
                        ].join(" "),
                        handler: (ctx, args, user) =>
                            ctx.runMutation(internal.mcpEntries.updateEntry, { user, ...args }),
                        returns: SchemaToValidator.compileSchema(LoggedEntry),
                        scope: EDIT,
                    })
                ),
                delete_entry: tool({
                    annotations: { destructiveHint: true, openWorldHint: false },
                    args: SchemaToValidator.compileSchema(Schema.Struct(DeleteEntryInput)).fields,
                    description: [
                        "Deletes one entry from the signed-in user's Outlayr ledger, as if they had deleted it in the app. Confirm with the user before deleting; this cannot be undone from here.",
                        "`entryId` and `expectedVersion` come from recent_transactions or search_transactions. A stale version fails with a message to read the entry again.",
                        "Deletion also removes the rows that go with the entry, as the app's delete does: a linked transfer with its entries and card fees, or an installment purchase's plan, installments, outside payments and allocations. Already-deleted rows are skipped.",
                        "An entry that still carries a repeating schedule is refused, since deleting it would end the schedule: use stop_schedule, or correct_posted_charge if only that charge is wrong.",
                        "Returns `deleted: true` and the number of rows removed in each table.",
                    ].join(" "),
                    handler: (ctx, args, user) => ctx.runMutation(internal.mcpEntries.deleteEntry, { user, ...args }),
                    returns: SchemaToValidator.compileSchema(DeletedEntry),
                    scope: EDIT,
                }),
                log_transfer: statesLedgerDay(
                    tool({
                        annotations: { destructiveHint: false },
                        args: SchemaToValidator.compileSchema(Schema.Struct(LogTransferInput)).fields,
                        description: [
                            "Moves money between two of the signed-in user's Outlayr accounts. Their devices receive it on the next sync, as if they had logged it in the app. Returns the transfer as saved.",
                            "`fromAccountId` and `toAccountId` come from account_balances; they must differ and neither may be archived or deleted.",
                            "`amount` is positive and in the from account's currency.",
                            "`toAmount` is the amount that arrives in the to account's currency, required when the currencies differ; with one currency omit it or repeat `amount`.",
                            "`date` is YYYY-MM-DD in the ledger's time zone. Today or omitted defaults to now, other days to local noon.",
                            TIMESTAMP_HELP,
                            "`note` is optional.",
                            "`idempotencyKey` is any unique string for this transfer: send the same one on a retry so it is not logged twice. A different explicit timestamp is refused.",
                        ].join(" "),
                        handler: (ctx, args, user) =>
                            ctx.runMutation(internal.mcpManagement.logTransfer, { ...args, user }),
                        returns: SchemaToValidator.compileSchema(LoggedTransfer),
                        scope: EDIT,
                    })
                ),
                search_transfers: statesLedgerDay(
                    tool({
                        annotations: { readOnlyHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(SearchTransfersInput)).fields,
                        description: [
                            "List transfers newest first, once per movement. Neither leg is income or spending. Fees are expenses already included in entries. Allocations show stored links to installment plans.",
                            "Filter by fromAccountId, toAccountId, query (case-insensitive note text), from and to (inclusive ledger days YYYY-MM-DD), or minAmount and maxAmount (sent amount). Returns the ledger date and exact UTC timestamp.",
                            "Limit counts transfers examined (1 to 100, default 50). Even an empty page can have a nextCursor. Pass it as cursor with the same filters until null.",
                        ].join(" "),
                        handler: (ctx, args, user) =>
                            ctx.runQuery(internal.mcpManagement.searchTransfers, { ...args, user }),
                        returns: SchemaToValidator.compileSchema(Transfers),
                        scope: READ,
                    })
                ),
                update_transfer: statesLedgerDay(
                    tool({
                        annotations: { openWorldHint: false },
                        args: SchemaToValidator.compileSchema(Schema.Struct(UpdateTransferInput)).fields,
                        description: [
                            "Edit one transfer in place. Use its id and version from search_transfers as transferId and expectedVersion. Requires ledger:read. On a stale version, read again.",
                            "Pass only changed fields in patch. Use null to clear note, sourceFee or destinationFee. Fees are positive amounts in the respective account currencies, separate from the two legs.",
                            "amount is sent and toAmount arrives. In one currency, a new amount also moves a toAmount that was equal to it, unless you pass toAmount too. toAmount alone changes only what arrived. Supply amounts for changed currencies. Use fromAccountId and toAccountId from account_balances.",
                            "date is YYYY-MM-DD in the ledger zone. Repeating the same day keeps the time. Set timestamp with ISO 8601 Z or an explicit offset to change the instant. If both are given their ledger days must agree. Split transfers take their time from the original expense.",
                        ].join(" "),
                        handler: (ctx, args, user) => {
                            requireScopes(user, READ);
                            return ctx.runMutation(internal.mcpManagement.updateTransfer, { ...args, user });
                        },
                        returns: SchemaToValidator.compileSchema(Transfer),
                        scope: EDIT,
                    })
                ),
                list_installments: statesLedgerDay(
                    tool({
                        annotations: { readOnlyHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(ListInstallmentsInput)).fields,
                        description:
                            "The user's purchases paid in installments that still have something left to pay, and the payments that can be linked to them. Pass `includePaid` true to also list the plans already paid in full. Each plan lists its installments in the order payments cover them, with `amount` (fees included), `fee`, `paid`, `remaining` and `status`; `upfront` marks a down payment. `purchaseId` is the plan's expense entry, and `version` is what update_installment_plan takes. `priceDifference` is what the installments add up to without fees, minus the purchase price: 0 when they match, above 0 often interest, null when the purchase is in another currency or was deleted. `payments` are transfers already made to a plan's account that no plan has fully claimed, newest first: `available` is what is left to link, and `planIds` are the plans that can take it. Amounts are in the account's own currency. Link one with link_installment_payment.",
                        handler: (ctx, args, user) =>
                            ctx.runQuery(internal.mcpManagement.listInstallments, { ...args, user }),
                        returns: SchemaToValidator.compileSchema(Installments),
                        scope: READ,
                    })
                ),
                create_installment_purchase: statesLedgerDay(
                    tool({
                        annotations: { destructiveHint: false, idempotentHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(CreateInstallmentPurchaseInput)).fields,
                        description: [
                            "Records a new purchase paid in installments: one expense for the whole price on the day it was bought, and one plan with its due dates. Never log the installments as separate expenses, and never use this for a purchase already in the ledger. Requires ledger:read.",
                            "`accountId` is the `liability` account it is owed on, from account_balances. `amount` is the full price without fees, and `currency` must be that account's. `name` is the merchant or item. `categoryId` comes from list_categories; without it the purchase has no category. `date` is the day it was bought as YYYY-MM-DD, default today; for the exact time pass `timestamp` in ISO 8601 with Z or an offset.",
                            "For equal installments pass `count` (1 to 48) and `every`: `weekly`, `days14`, `days15`, `firstAndSixteenth`, `fifteenthAndLast` or `monthly`. `firstDueDate` defaults to one interval after the purchase, and the last installment takes the rounding. When the provider's dates or amounts differ, pass `installments` instead, each with its `dueDate`, `amount` and any `fee` charged on top.",
                            "`upfront` is a down payment made with the purchase, and counts as paid. The upfront payment and the installments must add up to `amount`. Each fee is saved as its own expense, named `feeName` or else `name`.",
                            "`paidInstallments` is how many installments, from the first due, the user says are already paid: 0 when none. Never infer it from the dates; one past due stays owed.",
                            "What was paid is saved as paid outside the ledger, unless `paymentIds` names transfers to the account that are already recorded. Those are linked, not counted again. If something was paid, the account has unclaimed payments since the purchase and you leave `paymentIds` out, nothing is saved and the error lists them: ask the user, then pass the ones to link or an empty list.",
                            "Reuse idempotencyKey on retry so it is not saved twice; a key stays matched to its request for 30 days.",
                            "Returns the purchase and the plan with their IDs and versions, what was linked, and what counts as paid outside.",
                        ].join(" "),
                        handler: (ctx, args, user) => {
                            requireScopes(user, READ);
                            return ctx.runMutation(internal.mcpManagement.createInstallmentPurchase, { ...args, user });
                        },
                        returns: SchemaToValidator.compileSchema(CreatedInstallmentPurchase),
                        scope: EDIT,
                    })
                ),
                update_installment_plan: statesLedgerDay(
                    tool({
                        annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
                        args: SchemaToValidator.compileSchema(Schema.Struct(UpdateInstallmentPlanInput)).fields,
                        description: [
                            "Corrects a purchase paid in installments: the due date, amount or fee of its installments, the purchase itself, or both in one call. Confirm the change with the user first. Requires ledger:read.",
                            "`planId`, `expectedVersion` (the plan's `version`) and each `installmentId` come from list_installments; pass `includePaid` there to find a plan already paid in full. On a stale version nothing is saved: read again. Repeating a call that was already saved changes nothing.",
                            "Pass only what changes. In `installments`, `amount` is without the fee, while list_installments shows it with the fee; `fee` is the whole late fee or interest charged on top, 0 removes it, and a new one is saved as its own expense today, named `feeName` or else after the purchase. `dueDate` is YYYY-MM-DD in the ledger's time zone.",
                            "In `purchase`, `amount` is the price in the purchase's own currency, `categoryId` comes from list_categories, and `date` or `timestamp` is when it was bought. Its account and currency cannot change here.",
                            "A new price never changes the installments, and new installment amounts never change the price. `priceDifference` in the result is what the installments add up to without fees minus the price: when it is not 0, or not what it was, tell the user and ask before changing the other side. It is null when the purchase is in another currency than the account: then tell the user the two totals cannot be compared.",
                            "Payments stay as they are and cover the installment due first. An edit that would leave less paid toward an installment than it has now, a price below what was paid, or a purchase day after a linked payment is refused, and the error names the conflict. Moving a due date never records a payment.",
                            "It cannot add or remove installments; the user does that in the Outlayr app. Returns the plan and the purchase as saved, with new versions.",
                        ].join(" "),
                        handler: (ctx, args, user) => {
                            requireScopes(user, READ);
                            return ctx.runMutation(internal.mcpManagement.updateInstallmentPlan, { ...args, user });
                        },
                        returns: SchemaToValidator.compileSchema(UpdatedInstallmentPlan),
                        scope: EDIT,
                    })
                ),
                link_installment_payment: statesLedgerDay(
                    tool({
                        annotations: { destructiveHint: false, idempotentHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(LinkInstallmentPaymentInput)).fields,
                        description: [
                            "Counts a payment the user already recorded toward one or more installments, such as a card payment that covered them. It creates no payment and changes no balance. Never log a second transfer for this. Confirm with the user first; a link cannot be removed from here. Requires ledger:read.",
                            "`paymentId` and each `installmentId` come from list_installments.",
                            "`amount` is what to count toward that installment in the account's currency, default all it has remaining.",
                            "Payments cover the oldest unpaid installment of a plan first, so name them in that order without skipping one; only the last can be partly covered. One call can span plans on the same account.",
                            "Everything asked for must fit in the payment's `available` amount, or nothing is linked.",
                            "Reuse idempotencyKey on retry so it is not linked twice; a key stays matched to its request for 30 days.",
                            "Returns the amount linked per plan, what the payment has left, and those plans as they now stand.",
                        ].join(" "),
                        handler: (ctx, args, user) => {
                            requireScopes(user, READ);
                            return ctx.runMutation(internal.mcpManagement.linkInstallmentPayment, { ...args, user });
                        },
                        returns: SchemaToValidator.compileSchema(LinkedInstallmentPayment),
                        scope: EDIT,
                    })
                ),
                recent_transactions: statesLedgerDay(
                    tool({
                        annotations: { readOnlyHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(RecentTransactionsInput)).fields,
                        description:
                            "The signed-in user's most recent Outlayr entries, newest first: ledger `date`, UTC `timestamp`, amount, currency, category, note (empty when there is no merchant), and whether each is an expense or income. `id` and `version` identify the entry for the update and delete tools. Reads what the user's devices last synced; scheduled entries that have not happened yet are in upcoming_charges instead. `limit` defaults to 20, at most 50.",
                        handler: (ctx, args, user) =>
                            ctx.runQuery(internal.mcpLedger.recentTransactions, { user, ...args }),
                        returns: SchemaToValidator.compileSchema(RecentTransactions),
                        scope: READ,
                    })
                ),
                export_csv: statesLedgerDay(
                    tool({
                        annotations: { readOnlyHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(ExportCsvInput)).fields,
                        description:
                            "The signed-in user's entries between `from` and `to`, inclusive YYYY-MM-DD dates in their time zone, as the same CSV the Outlayr app exports. Newest first, with the header row. At most 2000 rows; `rows` counts what came back and `truncated` is true when more matched. Reads what the user's devices last synced.",
                        handler: (ctx, args, user) => ctx.runQuery(internal.mcpLedger.exportCsv, { user, ...args }),
                        returns: SchemaToValidator.compileSchema(ExportCsv),
                        scope: READ,
                    })
                ),
                search_transactions: statesLedgerDay(
                    tool({
                        annotations: { readOnlyHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(SearchTransactionsInput)).fields,
                        description:
                            "Search the signed-in user's entries, newest first, with their ledger `date`, UTC `timestamp`, IDs, versions and tags. `query` matches the note, ignoring case; an entry with no merchant returns an empty note and matches its category name. `categoryId` includes that category and its subcategories. `accountId` and `kind` narrow to one account or to expense or income. `tag` narrows to entries carrying that tag name, ignoring case. `from` and `to` are YYYY-MM-DD in the user's time zone and inclusive. `minAmount` and `maxAmount` compare the absolute amount in the entry's own currency. `limit` is 1 to 200, default 50, and counts the rows examined per page, so a page can return fewer entries than that or none. Pass `nextCursor` as `cursor` and follow it until it is null.",
                        handler: (ctx, args, user) =>
                            ctx.runQuery(internal.mcpLedger.searchTransactions, { user, ...args }),
                        returns: SchemaToValidator.compileSchema(SearchTransactions),
                        scope: READ,
                    })
                ),
                spending_summary: statesLedgerDay(
                    tool({
                        annotations: { readOnlyHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(SpendingSummaryInput)).fields,
                        description:
                            "What the signed-in user spent and earned in one budgeting month, in their main currency, with spending by category: the same figures as Outlayr's Insights screen. A month starts on the user's payday setting. `monthsAgo` is 0 for the current month (default), 1 for the previous one, and so on. `exact` is false when some entries have no exchange rate into the main currency: the figures leave them out, so say the total is incomplete. Reads what the user's devices last synced.",
                        handler: (ctx, args, user) =>
                            ctx.runQuery(internal.mcpLedger.spendingSummary, { user, ...args }),
                        returns: SchemaToValidator.compileSchema(SpendingSummary),
                        scope: READ,
                    })
                ),
                spending_trend: statesLedgerDay(
                    tool({
                        annotations: { readOnlyHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(SpendingTrendInput)).fields,
                        description:
                            "What the signed-in user spent and earned in each of the last `months` budgeting months, oldest first and the current month last, in their main currency. `months` is 1 to 24, default 6. A month starts on the user's payday setting. `categoryId` narrows to that category and its subcategories. Figures convert like spending_summary, with `exact` for each month. Reads what the user's devices last synced.",
                        handler: (ctx, args, user) => ctx.runQuery(internal.mcpLedger.spendingTrend, { user, ...args }),
                        returns: SchemaToValidator.compileSchema(SpendingTrend),
                        scope: READ,
                    })
                ),
                net_worth_history: statesLedgerDay(
                    tool({
                        annotations: { readOnlyHint: true },
                        args: SchemaToValidator.compileSchema(Schema.Struct(NetWorthHistoryInput)).fields,
                        description:
                            "The signed-in user's net worth at the end of each of the last `months` budgeting months, oldest first and the current month last, in their main currency: `net`, what they `owned`, what they `owed`, and whether `exact` (false when a rate was missing). `months` is 1 to 24, default 12. The current month uses now. Entries and transfers dated after each moment are not counted.",
                        handler: (ctx, args, user) =>
                            ctx.runQuery(internal.mcpLedger.netWorthHistory, { user, ...args }),
                        returns: SchemaToValidator.compileSchema(NetWorthHistory),
                        scope: READ,
                    })
                ),
                ...scheduleTools({ edit: EDIT, read: READ }, requireScopes),
                upcoming_charges: statesLedgerDay(
                    tool({
                        annotations: { readOnlyHint: true },
                        description:
                            "The user's recurring and future-dated entries, soonest first, as on Outlayr's Upcoming list: the date each next lands, its amount and currency, category, note (empty when there is no merchant), cadence, end date and, for a repeating one, the `scheduleId` that the schedule tools take. `monthlyCost` is what the recurring expenses cost per month, per currency, converted into the main currency where a rate allows.",
                        handler: (ctx, _args, user) => ctx.runQuery(internal.mcpLedger.upcomingCharges, { user }),
                        returns: SchemaToValidator.compileSchema(UpcomingCharges),
                        scope: READ,
                    })
                ),
                whoami: tool({
                    annotations: { readOnlyHint: true },
                    description:
                        "The email address of the Outlayr account this connection belongs to, so an app can show which account it is connected to.",
                    handler: async (ctx, _args, user) => {
                        const account = await ctx.runQuery(components.betterAuth.session.userById, {
                            userId: user.userId,
                        });
                        if (!account) {
                            throw new ConvexError("This Outlayr account no longer exists.");
                        }
                        return { email: account.email };
                    },
                    returns: SchemaToValidator.compileSchema(Whoami),
                    scope: READ,
                }),
            },
            "remove_merchant_rule"
        )
    ),
    version: SERVER.version,
});

export const { authorize, findAuthRequest, getAuthRequest, listConnections, revokeConnection } = mcp.api({
    getUserId: async (ctx) => (hasRunQuery(ctx) ? await runEdge(optionalUserId(ctx)) : null),
});

// The component's actions return the secret immediately after minting, even if deletion finished in between.
async function mintApiKey(ctx: ActionCtx, userId: string, name: string, requestedScopes?: string[]) {
    const available = Object.keys(mcp.options.scopes ?? {});
    const scopes = requestedScopes ?? available;
    if (scopes.some((scope) => !available.includes(scope))) {
        throw new ConvexError("Unknown scope");
    }
    const apiKey = `mcp_sk_${randomSecret()}`;
    const url = mcp.resource;
    const id = await ctx.runMutation(components.mcp.grants.createApiKey, {
        userId,
        name: name.trim().slice(0, 100) || "API key",
        scopes,
        resource: url,
        hash: await runEdge(sha256Hex(apiKey)),
    });
    if (!(await ctx.runQuery(internal.accountStatus.isLive, { userId }))) {
        await ctx.runMutation(components.mcp.grants.revoke, { grantId: id, userId });
        throw new ConvexError("Not signed in");
    }
    return { id, apiKey, url };
}

const keyScopes = v.optional(v.array(v.string()));
const keyResult = v.object({ id: v.string(), apiKey: v.string(), url: v.string() });

export const createApiKey = action({
    args: { name: v.string(), scopes: keyScopes },
    returns: keyResult,
    handler: async (ctx, { name, scopes }) => {
        const userId = await runEdge(optionalUserId(ctx));
        if (!userId) {
            throw new ConvexError("Not signed in");
        }
        return mintApiKey(ctx, userId, name, scopes);
    },
});

export const createApiKeyForUser = internalAction({
    args: { userId: v.string(), name: v.optional(v.string()), scopes: keyScopes },
    returns: keyResult,
    handler: (ctx, { userId, name, scopes }) => mintApiKey(ctx, userId, name ?? "CLI key", scopes),
});
