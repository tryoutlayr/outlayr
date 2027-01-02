import { RegistryContext } from "@effect/atom-react/RegistryContext";
import { firstAvailableColor } from "@outlayr/money/category-rules";
import { useForm, useSelector } from "@tanstack/react-form";
import { useIsFocused, useRouter } from "expo-router";
import { use, useState } from "react";
import type { RefObject } from "react";
import { Keyboard } from "react-native";
import type { TextInputInstance } from "react-native";

import { holdAfterSuccess, pressSubmit } from "@/components/form/submit-guard";
import type { IdentitySelection } from "@/components/identity-picker-shared";
import {
    EMPTY_DRAFT,
    useIdentityDraft,
    useIdentityDraftScope,
    useIdentitySeed,
} from "@/contexts/identity-draft-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useCategoriesByNamespace } from "@/data/categories";
import { CATEGORY_PALETTE, getCategoryById, isCategoryValidationError } from "@/data/categories-core";
import type { Category } from "@/data/categories-core";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import { CATEGORY_ERROR_KEYS } from "@/domain/category-error";
import { useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useOnChange } from "@/lib/lifecycle";
import { posthog } from "@/lib/posthog";
import { useHaptics } from "@/lib/use-haptics";
import { runAtomCommand, SILENT } from "@/state/atom-command";
import { saveCategoryCommand } from "@/state/categories-commands";
import { pointAtAddedCategory } from "@/state/category-added";
import { useColors } from "@/theme/use-colors";

import {
    categoryColorFollowsSiblings,
    categoryCreatesIncome,
    categoryIdentitySeed,
    categoryIsSaveable,
} from "./identity-seed";

const MAX_EXPENSE_CATEGORIES = 24;

export type CategoryEditorProps =
    | { mode: "create"; income?: boolean; parentId?: string | null }
    | { mode: "edit"; id: string };

export interface CategoryEditorFields {
    caption: string | null;
    expenseLabel: string;
    failure: string | null;
    income: boolean;
    incomeLabel: string;
    namePlaceholder: string;
    onIncomeChange: (income: boolean) => void;
    onNameChange: (name: string) => void;
    onSubmitName: () => void;
    typePickerVisible: boolean;
}

export interface CategoryEditorSubcategories {
    add: () => void;
    children: readonly Category[];
    open: (id: string) => void;
}

interface NameField {
    ref: RefObject<TextInputInstance | null>;
}

interface CategoryEditorSubject {
    create: boolean;
    income: boolean;
    isSubcategory: boolean;
    parent: Category | null;
}

function categoryEditorCopy(t: TranslateFn, { create, income, isSubcategory, parent }: CategoryEditorSubject) {
    const namespacePlaceholderKey = income ? "categories.namePlaceholder.income" : "categories.namePlaceholder.expense";
    const inheritsCaption = parent ? t("categories.inherits", { parent: parent.name }) : null;
    const incomeCaption = income ? t("categories.incomeColorNote") : null;
    const createCaption = isSubcategory ? inheritsCaption : incomeCaption;
    const addLabelKey = isSubcategory ? "categories.addSubcategory" : "categories.addCategory";
    const saveLabelKey = isSubcategory ? "categories.saveSubcategory" : "categories.saveCategory";
    return {
        caption: create ? createCaption : null,
        ctaLabel: t(create ? addLabelKey : saveLabelKey),
        namePlaceholder: t(isSubcategory ? "categories.namePlaceholder.subcategory" : namespacePlaceholderKey),
    };
}

export function useCategoryForm(props: CategoryEditorProps, nameField: NameField) {
    // The parent spreads a fresh `props` every render, so effects key off these primitives, never `props`.
    const { mode } = props;
    const parentId = props.mode === "create" ? (props.parentId ?? null) : null;
    const editId = props.mode === "edit" ? props.id : null;
    const initialIncome = props.mode === "create" ? !!props.income : false;
    const db = useDatabase();
    const router = useRouter();
    const focused = useIsFocused();
    const t = useTranslation();
    const colors = useColors();
    const haptics = useHaptics();
    const registry = use(RegistryContext);
    const { pendingId } = useDeferredDelete("category");

    useIdentityDraftScope();
    const { draft, setDraft } = useIdentityDraft();
    // A subcategory sheet seeds the shared draft with its own symbol; hold the parent's while it is on top.
    const [heldDraft, setHeldDraft] = useState<IdentitySelection | null>(null);
    const shownDraft = heldDraft ?? draft;

    useOnChange([focused], ([isFocused]) => {
        if (!isFocused || heldDraft === null) {
            return;
        }
        setDraft(heldDraft);
        setHeldDraft(null);
    });

    // Lazy `useState`, not `useMemo`: a re-read would re-fire the draft seed below and clobber the user's picks.
    const [loaded] = useState<Category | null>(() =>
        mode === "edit" && editId != null ? getCategoryById(db, editId) : null
    );
    const [parent] = useState<Category | null>(() =>
        mode === "create" && parentId != null ? getCategoryById(db, parentId) : null
    );

    const [failure, setFailure] = useState<string | null>(null);

    const [initialValues] = useState(() => ({
        income: parent?.income ?? initialIncome,
        name: loaded?.name ?? "",
    }));
    const form = useForm({
        defaultValues: initialValues,
        onSubmit: ({ value }) => {
            setFailure(null);
            if (mode === "create") {
                return addCategory(value);
            }
            if (loaded == null) {
                return;
            }
            return holdAfterSuccess(
                runAtomCommand(
                    registry,
                    saveCategoryCommand,
                    {
                        db,
                        onFailure: reportSaveFailure,
                        onSaved: () => {
                            posthog?.capture("category_saved", {
                                category_type: loaded.income ? "income" : "expense",
                                is_subcategory: isSubcategory,
                                mode: "edit",
                            });
                            haptics("success");
                            router.back();
                        },
                        write: {
                            id: loaded.id,
                            mode: "edit",
                            patch: {
                                color: loaded.income ? undefined : (draft.color ?? CATEGORY_PALETTE[0]),
                                emoji: draft.emoji ?? null,
                                icon: draft.icon ?? null,
                                name: value.name,
                            },
                        },
                    },
                    SILENT
                )
            );
        },
    });
    const { name, income: formIncome } = useSelector(form.store, (s) => s.values);
    const isSubmitting = useSelector(form.store, (s) => s.isSubmitting);

    const [colorTouched, setColorTouched] = useState(false);

    const expenseTree = useCategoriesByNamespace(db, false);
    const incomeTree = useCategoriesByNamespace(db, true);

    const allExpense = expenseTree.flatMap((node) => [node, ...node.children]);
    const expenseCount = allExpense.length;
    const usedColors = new Set<string>();
    for (const category of allExpense) {
        if (category.id === editId) {
            continue;
        }
        if (category.color) {
            usedColors.add(category.color);
        }
    }

    const [seed] = useState(() => categoryIdentitySeed(mode, loaded, parent));
    useIdentitySeed(seed);

    const isSubcategory = mode === "create" ? parentId != null : (loaded?.parentId ?? null) != null;
    const atExpenseLimit = expenseCount >= MAX_EXPENSE_CATEGORIES;
    const [openedAtLimit] = useState(atExpenseLimit);
    const forcedIncome = categoryCreatesIncome(mode, parentId, openedAtLimit);
    const income = mode === "create" ? formIncome || forcedIncome : (loaded?.income ?? false);
    const namespace = income ? incomeTree : expenseTree;

    // A sync can move the live count across the cap under an open create sheet.
    useOnChange([expenseCount], () => {
        if (mode === "create" && parentId === null && !income && expenseCount >= MAX_EXPENSE_CATEGORIES) {
            router.back();
        }
    });

    const nextColor = firstAvailableColor(usedColors);
    const autoColor = categoryColorFollowsSiblings(mode, parentId, colorTouched);
    const color = autoColor ? nextColor : shownDraft.color;

    const symbolEmpty = !(shownDraft.icon || shownDraft.emoji);

    const { caption, ctaLabel, namePlaceholder } = categoryEditorCopy(t, {
        create: mode === "create",
        income,
        isSubcategory,
        parent,
    });

    const openPicker = () => {
        if (!focused || isSubmitting) {
            return;
        }
        Keyboard.dismiss();
        // Freezes the auto-color so a color picked in the picker survives.
        setColorTouched(true);
        if (autoColor) {
            setDraft({ ...EMPTY_DRAFT, color: nextColor });
        }
        router.push({
            params: {
                editId: editId ?? "",
                income: income ? "1" : "0",
                subcategory: isSubcategory ? "1" : "0",
            },
            pathname: "/settings/category-symbol",
        });
    };

    const addCategory = (value: { name: string }) => {
        const pickedColor = color ?? CATEGORY_PALETTE[0];
        const expenseColor = isSubcategory ? (parent?.color ?? pickedColor) : pickedColor;
        return holdAfterSuccess(
            runAtomCommand(
                registry,
                saveCategoryCommand,
                {
                    db,
                    onFailure: reportSaveFailure,
                    onSaved: (id) => {
                        posthog?.capture("category_saved", {
                            category_type: income ? "income" : "expense",
                            is_subcategory: isSubcategory,
                            mode: "create",
                        });
                        haptics("success");
                        pointAtAddedCategory(
                            registry,
                            { id, income, parentId, scroll: true },
                            t("categories.a11y.added", { name: value.name.trim() })
                        );
                        router.back();
                    },
                    write: {
                        category: {
                            color: income ? colors.income : expenseColor,
                            emoji: draft.emoji ?? null,
                            icon: draft.icon ?? undefined,
                            income,
                            name: value.name,
                            parentId,
                        },
                        mode: "create",
                    },
                },
                SILENT
            )
        );
    };

    const reportSaveFailure = (cause: unknown) => {
        haptics("error");
        const code = isCategoryValidationError(cause) ? cause.code : null;
        setFailure(code ? t(CATEGORY_ERROR_KEYS[code]) : t("categories.error.generic"));
        if (code === "missingName" || code === "duplicateName") {
            nameField.ref.current?.focus();
        }
    };

    const submit = () => {
        if (!focused) {
            return;
        }
        pressSubmit(form);
    };

    const openSubcategory = (subcategoryId: string) => {
        if (!focused || isSubmitting || loaded === null) {
            return;
        }
        setHeldDraft(draft);
        router.push({
            params: { categoryId: loaded.id, subcategoryId },
            pathname: "/settings/categories/[categoryId]/subcategories/[subcategoryId]",
        });
    };

    const addSubcategory = () => {
        if (!focused || isSubmitting || loaded === null) {
            return;
        }
        setHeldDraft(draft);
        router.push({
            params: { categoryId: loaded.id },
            pathname: "/settings/categories/[categoryId]/subcategories/create",
        });
    };

    const childCategories =
        loaded !== null && loaded.parentId === null
            ? (namespace.find((node) => node.id === loaded.id)?.children ?? []).filter(
                  (child) => child.id !== pendingId
              )
            : null;
    const subcategories: CategoryEditorSubcategories | null =
        childCategories === null
            ? null
            : {
                  add: addSubcategory,
                  children: childCategories,
                  open: openSubcategory,
              };

    const fields: CategoryEditorFields = {
        caption,
        expenseLabel: t("categories.kinds.expense"),
        failure,
        income,
        incomeLabel: t("categories.kinds.income"),
        namePlaceholder,
        onIncomeChange: (next) => form.setFieldValue("income", next),
        onNameChange: (next) => {
            setFailure(null);
            form.setFieldValue("name", next);
        },
        onSubmitName: submit,
        typePickerVisible: mode === "create" && !isSubcategory && !atExpenseLimit,
    };

    return {
        canSave: categoryIsSaveable(mode, name, symbolEmpty, loaded) && !isSubmitting,
        hasColor: !(income || isSubcategory),
        ctaLabel,
        draft: shownDraft,
        fields,
        isSubcategory,
        isSubmitting,
        loaded,
        name,
        openPicker,
        submit,
        subcategories,
        tint: income ? colors.income : (color ?? CATEGORY_PALETTE[0]),
    };
}
