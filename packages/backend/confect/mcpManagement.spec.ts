import { Cursor, FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { McpUser } from "./mcpLedger";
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
    ListCategoriesInput,
    ListGoalsInput,
    ListInstallmentsInput,
    LoggedTransfer,
    LogTransferInput,
    MarkAccountCheckedInput,
    MerchantArtworkPage,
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
    UpdatedInstallmentPlan,
    UpdateGoalInput,
    UpdateInstallmentPlanInput,
    UpdateMerchantArtworkInput,
} from "./mcpManagement";

export default GroupSpec.make()
    .addFunction(
        FunctionSpec.internalQuery({
            name: "listCategories",
            args: () => ({ ...ListCategoriesInput, user: McpUser }),
            returns: () => Categories,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "createCategory",
            args: () => ({ ...CreateCategoryInput, user: McpUser }),
            returns: () => Category,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "updateCategory",
            args: () => ({ ...UpdateCategoryInput, user: McpUser }),
            returns: () => Category,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "createAccount",
            args: () => ({ ...CreateAccountInput, logoVerified: Schema.optional(Schema.Boolean), user: McpUser }),
            returns: () => CreatedAccount,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "updateAccount",
            args: () => ({ ...UpdateAccountInput, user: McpUser }),
            returns: () => Account,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "markAccountChecked",
            args: () => ({ ...MarkAccountCheckedInput, user: McpUser }),
            returns: () => AccountCheck,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "logTransfer",
            args: () => ({ ...LogTransferInput, user: McpUser }),
            returns: () => LoggedTransfer,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "searchTransfers",
            args: () => ({ ...SearchTransfersInput, user: McpUser }),
            returns: () => Transfers,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "updateTransfer",
            args: () => ({ ...UpdateTransferInput, user: McpUser }),
            returns: () => Transfer,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "createBudget",
            args: () => ({ ...CreateBudgetInput, user: McpUser }),
            returns: () => SavedBudget,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "updateBudget",
            args: () => ({ ...UpdateBudgetInput, user: McpUser }),
            returns: () => SavedBudget,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "listInstallments",
            args: () => ({ ...ListInstallmentsInput, user: McpUser }),
            returns: () => Installments,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "createInstallmentPurchase",
            args: () => ({ ...CreateInstallmentPurchaseInput, user: McpUser }),
            returns: () => CreatedInstallmentPurchase,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "linkInstallmentPayment",
            args: () => ({ ...LinkInstallmentPaymentInput, user: McpUser }),
            returns: () => LinkedInstallmentPayment,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "updateInstallmentPlan",
            args: () => ({ ...UpdateInstallmentPlanInput, user: McpUser }),
            returns: () => UpdatedInstallmentPlan,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "listGoals",
            args: () => ({ ...ListGoalsInput, user: McpUser }),
            returns: () => Goals,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "createGoal",
            args: () => ({ ...CreateGoalInput, user: McpUser }),
            returns: () => Goal,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "updateGoal",
            args: () => ({ ...UpdateGoalInput, user: McpUser }),
            returns: () => Goal,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "setMerchantRule",
            args: () => ({ ...SetMerchantRuleInput, user: McpUser }),
            returns: () => MerchantRule,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "searchMerchants",
            args: () => ({ ...SearchMerchantsInput, user: McpUser }),
            returns: () => Merchants,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "listMerchantRules",
            args: () => ({ user: McpUser }),
            returns: () => MerchantRules,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "removeMerchantRule",
            args: () => ({ ...RemoveMerchantRuleInput, user: McpUser }),
            returns: () => RemovedMerchantRule,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "updateMerchantArtwork",
            args: () => ({
                ...UpdateMerchantArtworkInput,
                cursor: Schema.NullOr(Cursor.Cursor),
                user: McpUser,
            }),
            returns: () => MerchantArtworkPage,
        })
    );
