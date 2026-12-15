import Purchases, { PACKAGE_TYPE, PERIOD_UNIT, PRODUCT_TYPE } from "react-native-purchases";
import type {
    CustomerInfo,
    Period,
    PresentedOfferingContext,
    Price,
    PricingPhase,
    PurchasesEntitlementInfo,
    PurchasesIntroPrice,
    PurchasesPackage,
    PurchasesStoreProduct,
    PurchasesStoreTransaction,
    PurchasesSubscriptionInfo,
    SubscriptionOption,
} from "react-native-purchases";

const contextOf = (fields: Partial<PresentedOfferingContext>): PresentedOfferingContext => ({
    offeringIdentifier: fields.offeringIdentifier ?? "",
    placementIdentifier: fields.placementIdentifier ?? null,
    targetingContext: fields.targetingContext ?? null,
});

const periodOf = (fields: Partial<Period>): Period => ({
    iso8601: fields.iso8601 ?? "P1M",
    unit: fields.unit ?? PERIOD_UNIT.MONTH,
    value: fields.value ?? 1,
});

const priceOf = (fields: Partial<Price>): Price => ({
    amountMicros: fields.amountMicros ?? 0,
    currencyCode: fields.currencyCode ?? "USD",
    formatted: fields.formatted ?? "$0.00",
});

type PhaseFields = Omit<Partial<PricingPhase>, "billingPeriod" | "price"> & {
    readonly billingPeriod?: Partial<Period>;
    readonly price?: Partial<Price>;
};

const phaseOf = (fields: PhaseFields): PricingPhase => ({
    billingCycleCount: fields.billingCycleCount ?? null,
    billingPeriod: periodOf(fields.billingPeriod ?? {}),
    offerPaymentMode: fields.offerPaymentMode ?? null,
    price: priceOf(fields.price ?? {}),
    recurrenceMode: fields.recurrenceMode ?? null,
});

export type SubscriptionOptionFields = Omit<
    Partial<SubscriptionOption>,
    "billingPeriod" | "freePhase" | "fullPricePhase" | "introPhase" | "presentedOfferingContext" | "pricingPhases"
> & {
    readonly billingPeriod?: Partial<Period> | null;
    readonly freePhase?: PhaseFields | null;
    readonly fullPricePhase?: PhaseFields | null;
    readonly introPhase?: PhaseFields | null;
    readonly presentedOfferingContext?: Partial<PresentedOfferingContext> | null;
    readonly pricingPhases?: readonly PhaseFields[];
};

export const subscriptionOption = (fields: SubscriptionOptionFields = {}): SubscriptionOption => ({
    billingPeriod: fields.billingPeriod == null ? null : periodOf(fields.billingPeriod),
    freePhase: fields.freePhase == null ? null : phaseOf(fields.freePhase),
    fullPricePhase: fields.fullPricePhase == null ? null : phaseOf(fields.fullPricePhase),
    id: fields.id ?? "",
    installmentsInfo: fields.installmentsInfo ?? null,
    introPhase: fields.introPhase == null ? null : phaseOf(fields.introPhase),
    isBasePlan: fields.isBasePlan ?? false,
    isPrepaid: fields.isPrepaid ?? false,
    presentedOfferingContext:
        fields.presentedOfferingContext == null ? null : contextOf(fields.presentedOfferingContext),
    presentedOfferingIdentifier: fields.presentedOfferingIdentifier ?? null,
    pricingPhases: (fields.pricingPhases ?? []).map(phaseOf),
    productId: fields.productId ?? "",
    storeProductId: fields.storeProductId ?? "",
    tags: fields.tags ?? [],
});

const introPriceOf = (fields: Partial<PurchasesIntroPrice>): PurchasesIntroPrice => ({
    cycles: fields.cycles ?? 0,
    period: fields.period ?? "P1M",
    periodNumberOfUnits: fields.periodNumberOfUnits ?? 1,
    periodUnit: fields.periodUnit ?? "MONTH",
    price: fields.price ?? 0,
    priceString: fields.priceString ?? "",
});

export type StoreProductFields = Omit<Partial<PurchasesStoreProduct>, "introPrice" | "subscriptionOptions"> & {
    readonly introPrice?: Partial<PurchasesIntroPrice> | null;
    readonly subscriptionOptions?: readonly SubscriptionOption[] | null;
};

const storeProduct = (fields: StoreProductFields = {}): PurchasesStoreProduct => ({
    currencyCode: fields.currencyCode ?? "USD",
    defaultOption: fields.defaultOption ?? null,
    description: fields.description ?? "",
    discounts: fields.discounts ?? null,
    identifier: fields.identifier ?? "",
    installmentsInfo: fields.installmentsInfo ?? null,
    introPrice: fields.introPrice == null ? null : introPriceOf(fields.introPrice),
    presentedOfferingContext: fields.presentedOfferingContext ?? null,
    presentedOfferingIdentifier: fields.presentedOfferingIdentifier ?? null,
    price: fields.price ?? 0,
    pricePerMonth: fields.pricePerMonth ?? null,
    pricePerMonthString: fields.pricePerMonthString ?? null,
    pricePerWeek: fields.pricePerWeek ?? null,
    pricePerWeekString: fields.pricePerWeekString ?? null,
    pricePerYear: fields.pricePerYear ?? null,
    pricePerYearString: fields.pricePerYearString ?? null,
    priceString: fields.priceString ?? "",
    productCategory: fields.productCategory ?? null,
    productType: fields.productType ?? PRODUCT_TYPE.UNKNOWN,
    subscriptionOptions: fields.subscriptionOptions == null ? null : [...fields.subscriptionOptions],
    subscriptionPeriod: fields.subscriptionPeriod ?? null,
    title: fields.title ?? "",
});

export type PackageFields = Omit<Partial<PurchasesPackage>, "presentedOfferingContext" | "product"> & {
    readonly presentedOfferingContext?: Partial<PresentedOfferingContext>;
    readonly product?: StoreProductFields;
};

export const purchasesPackage = (fields: PackageFields = {}): PurchasesPackage => ({
    identifier: fields.identifier ?? "",
    offeringIdentifier: fields.offeringIdentifier ?? "",
    packageType: fields.packageType ?? PACKAGE_TYPE.CUSTOM,
    presentedOfferingContext: contextOf(fields.presentedOfferingContext ?? {}),
    product: storeProduct(fields.product),
    webCheckoutUrl: fields.webCheckoutUrl ?? null,
});

const entitlementInfo = (fields: Partial<PurchasesEntitlementInfo> = {}): PurchasesEntitlementInfo => ({
    billingIssueDetectedAt: fields.billingIssueDetectedAt ?? null,
    billingIssueDetectedAtMillis: fields.billingIssueDetectedAtMillis ?? null,
    expirationDate: fields.expirationDate ?? null,
    expirationDateMillis: fields.expirationDateMillis ?? null,
    identifier: fields.identifier ?? "",
    isActive: fields.isActive ?? false,
    isSandbox: fields.isSandbox ?? false,
    latestPurchaseDate: fields.latestPurchaseDate ?? "",
    latestPurchaseDateMillis: fields.latestPurchaseDateMillis ?? 0,
    originalPurchaseDate: fields.originalPurchaseDate ?? "",
    originalPurchaseDateMillis: fields.originalPurchaseDateMillis ?? 0,
    ownershipType: fields.ownershipType ?? "UNKNOWN",
    periodType: fields.periodType ?? "NORMAL",
    productIdentifier: fields.productIdentifier ?? "",
    productPlanIdentifier: fields.productPlanIdentifier ?? null,
    store: fields.store ?? "UNKNOWN_STORE",
    unsubscribeDetectedAt: fields.unsubscribeDetectedAt ?? null,
    unsubscribeDetectedAtMillis: fields.unsubscribeDetectedAtMillis ?? null,
    verification: fields.verification ?? Purchases.VERIFICATION_RESULT.NOT_REQUESTED,
    willRenew: fields.willRenew ?? false,
});

const entitlementMap = (entries: Record<string, Partial<PurchasesEntitlementInfo>> = {}) => {
    const result: Record<string, PurchasesEntitlementInfo> = {};
    for (const [key, fields] of Object.entries(entries)) {
        result[key] = entitlementInfo(fields);
    }
    return result;
};

export interface CustomerInfoFields {
    readonly activeSubscriptions?: string[];
    readonly allExpirationDates?: Record<string, string | null>;
    readonly allPurchasedProductIdentifiers?: string[];
    readonly allPurchaseDates?: Record<string, string | null>;
    readonly entitlements?: {
        readonly active?: Record<string, Partial<PurchasesEntitlementInfo>>;
        readonly all?: Record<string, Partial<PurchasesEntitlementInfo>>;
        readonly verification?: CustomerInfo["entitlements"]["verification"];
    };
    readonly firstSeen?: string;
    readonly latestExpirationDate?: string | null;
    readonly managementURL?: string | null;
    readonly nonSubscriptionTransactions?: PurchasesStoreTransaction[];
    readonly originalApplicationVersion?: string | null;
    readonly originalAppUserId?: string;
    readonly originalPurchaseDate?: string | null;
    readonly requestDate?: string;
    readonly subscriptionsByProductIdentifier?: Record<string, PurchasesSubscriptionInfo>;
}

export const customerInfo = (fields: CustomerInfoFields = {}): CustomerInfo => {
    const entitlements = fields.entitlements ?? {};
    return {
        activeSubscriptions: fields.activeSubscriptions ?? [],
        allExpirationDates: fields.allExpirationDates ?? {},
        allPurchasedProductIdentifiers: fields.allPurchasedProductIdentifiers ?? [],
        allPurchaseDates: fields.allPurchaseDates ?? {},
        entitlements: {
            active: entitlementMap(entitlements.active),
            all: entitlementMap(entitlements.all),
            verification: entitlements.verification ?? Purchases.VERIFICATION_RESULT.NOT_REQUESTED,
        },
        firstSeen: fields.firstSeen ?? "",
        latestExpirationDate: fields.latestExpirationDate ?? null,
        managementURL: fields.managementURL ?? null,
        nonSubscriptionTransactions: fields.nonSubscriptionTransactions ?? [],
        originalApplicationVersion: fields.originalApplicationVersion ?? null,
        originalAppUserId: fields.originalAppUserId ?? "",
        originalPurchaseDate: fields.originalPurchaseDate ?? null,
        requestDate: fields.requestDate ?? "",
        subscriptionsByProductIdentifier: fields.subscriptionsByProductIdentifier ?? {},
    };
};
