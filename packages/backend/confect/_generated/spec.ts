import { GroupSpec as GroupSpec_, Spec } from "@confect/core";
import accountBrandSpec from "../accountBrand.spec";
import accountDeletionSpec from "../accountDeletion.spec";
import accountStatusSpec from "../accountStatus.spec";
import analyticsChoicesSpec from "../analyticsChoices.spec";
import appVersionSpec from "../appVersion.spec";
import bankEmailSpec from "../bankEmail.spec";
import bankGrantsSpec from "../bankGrants.spec";
import bankingSpec from "../banking.spec";
import billingSpec from "../billing.spec";
import binanceSpec from "../binance.spec";
import budgetAlertsSpec from "../budgetAlerts.spec";
import captureLookupSpec from "../captureLookup.spec";
import cotizaveSpec from "../cotizave.spec";
import csvImportSpec from "../csvImport.spec";
import dataErasureSpec from "../dataErasure.spec";
import emailFilingSpec from "../emailFiling.spec";
import emailOutboxSpec from "../emailOutbox.spec";
import enrichmentQueueSpec from "../enrichmentQueue.spec";
import enrichmentSpec from "../enrichment.spec";
import exchangeRatesSpec from "../exchangeRates.spec";
import featureRequestsSpec from "../featureRequests.spec";
import groundedLookupSpec from "../groundedLookup.spec";
import groundedSpendSpec from "../groundedSpend.spec";
import guestsSpec from "../guests.spec";
import installmentScanSpec from "../installmentScan.spec";
import ledgerCellsSpec from "../ledgerCells.spec";
import ledgerSpec from "../ledger.spec";
import legalSpec from "../legal.spec";
import limitsSpec from "../limits.spec";
import mailDeliverySpec from "../mailDelivery.spec";
import mailSpec from "../mail.spec";
import mcpEntriesSpec from "../mcpEntries.spec";
import mcpLedgerSpec from "../mcpLedger.spec";
import mcpManagementSpec from "../mcpManagement.spec";
import mcpPhotosSpec from "../mcpPhotos.spec";
import mcpSchedulesSpec from "../mcpSchedules.spec";
import mcpSpec from "../mcp.spec";
import mercadopagoSpec from "../mercadopago.spec";
import merchantKnowledgeSpec from "../merchantKnowledge.spec";
import notificationReadSpec from "../notificationRead.spec";
import notionSpec from "../notion.spec";
import occurrenceDuplicatesSpec from "../occurrenceDuplicates.spec";
import openStatsSpec from "../openStats.spec";
import openexchangeratesSpec from "../openexchangerates.spec";
import oriChatsSpec from "../oriChats.spec";
import oriStreamLogSpec from "../oriStreamLog.spec";
import pdfImportSpec from "../pdfImport.spec";
import photosSpec from "../photos.spec";
import profileSharingSpec from "../profileSharing.spec";
import receiptScanSpec from "../receiptScan.spec";
import referralsSpec from "../referrals.spec";
import revenuecatSpec from "../revenuecat.spec";
import reviewPushSpec from "../reviewPush.spec";
import sharedReportsSpec from "../sharedReports.spec";
import syncSpec from "../sync.spec";
import voiceEntrySpec from "../voiceEntry.spec";
import webPushSpec from "../webPush.spec";
import webhooksSpec from "../webhooks.spec";

/**
 * Function contract for the application, assembled from its group specs. Use it
 * to inspect the complete function tree without loading handler implementations
 * or evaluating the functions' schema factories.
 *
 * @category models
 */
const spec: Spec.Spec<{
  readonly accountBrand: GroupSpec_.NamedAt<typeof accountBrandSpec, "accountBrand">;
  readonly accountDeletion: GroupSpec_.NamedAt<typeof accountDeletionSpec, "accountDeletion">;
  readonly accountStatus: GroupSpec_.NamedAt<typeof accountStatusSpec, "accountStatus">;
  readonly analyticsChoices: GroupSpec_.NamedAt<typeof analyticsChoicesSpec, "analyticsChoices">;
  readonly appVersion: GroupSpec_.NamedAt<typeof appVersionSpec, "appVersion">;
  readonly bankEmail: GroupSpec_.NamedAt<typeof bankEmailSpec, "bankEmail">;
  readonly bankGrants: GroupSpec_.NamedAt<typeof bankGrantsSpec, "bankGrants">;
  readonly banking: GroupSpec_.NamedAt<typeof bankingSpec, "banking">;
  readonly billing: GroupSpec_.NamedAt<typeof billingSpec, "billing">;
  readonly binance: GroupSpec_.NamedAt<typeof binanceSpec, "binance">;
  readonly budgetAlerts: GroupSpec_.NamedAt<typeof budgetAlertsSpec, "budgetAlerts">;
  readonly captureLookup: GroupSpec_.NamedAt<typeof captureLookupSpec, "captureLookup">;
  readonly cotizave: GroupSpec_.NamedAt<typeof cotizaveSpec, "cotizave">;
  readonly csvImport: GroupSpec_.NamedAt<typeof csvImportSpec, "csvImport">;
  readonly dataErasure: GroupSpec_.NamedAt<typeof dataErasureSpec, "dataErasure">;
  readonly emailFiling: GroupSpec_.NamedAt<typeof emailFilingSpec, "emailFiling">;
  readonly emailOutbox: GroupSpec_.NamedAt<typeof emailOutboxSpec, "emailOutbox">;
  readonly enrichment: GroupSpec_.NamedAt<typeof enrichmentSpec, "enrichment">;
  readonly enrichmentQueue: GroupSpec_.NamedAt<typeof enrichmentQueueSpec, "enrichmentQueue">;
  readonly exchangeRates: GroupSpec_.NamedAt<typeof exchangeRatesSpec, "exchangeRates">;
  readonly featureRequests: GroupSpec_.NamedAt<typeof featureRequestsSpec, "featureRequests">;
  readonly groundedLookup: GroupSpec_.NamedAt<typeof groundedLookupSpec, "groundedLookup">;
  readonly groundedSpend: GroupSpec_.NamedAt<typeof groundedSpendSpec, "groundedSpend">;
  readonly guests: GroupSpec_.NamedAt<typeof guestsSpec, "guests">;
  readonly installmentScan: GroupSpec_.NamedAt<typeof installmentScanSpec, "installmentScan">;
  readonly ledger: GroupSpec_.NamedAt<typeof ledgerSpec, "ledger">;
  readonly ledgerCells: GroupSpec_.NamedAt<typeof ledgerCellsSpec, "ledgerCells">;
  readonly legal: GroupSpec_.NamedAt<typeof legalSpec, "legal">;
  readonly limits: GroupSpec_.NamedAt<typeof limitsSpec, "limits">;
  readonly mail: GroupSpec_.NamedAt<typeof mailSpec, "mail">;
  readonly mailDelivery: GroupSpec_.NamedAt<typeof mailDeliverySpec, "mailDelivery">;
  readonly mcp: GroupSpec_.NamedAt<typeof mcpSpec, "mcp">;
  readonly mcpEntries: GroupSpec_.NamedAt<typeof mcpEntriesSpec, "mcpEntries">;
  readonly mcpLedger: GroupSpec_.NamedAt<typeof mcpLedgerSpec, "mcpLedger">;
  readonly mcpManagement: GroupSpec_.NamedAt<typeof mcpManagementSpec, "mcpManagement">;
  readonly mcpPhotos: GroupSpec_.NamedAt<typeof mcpPhotosSpec, "mcpPhotos">;
  readonly mcpSchedules: GroupSpec_.NamedAt<typeof mcpSchedulesSpec, "mcpSchedules">;
  readonly mercadopago: GroupSpec_.NamedAt<typeof mercadopagoSpec, "mercadopago">;
  readonly merchantKnowledge: GroupSpec_.NamedAt<typeof merchantKnowledgeSpec, "merchantKnowledge">;
  readonly notificationRead: GroupSpec_.NamedAt<typeof notificationReadSpec, "notificationRead">;
  readonly notion: GroupSpec_.NamedAt<typeof notionSpec, "notion">;
  readonly occurrenceDuplicates: GroupSpec_.NamedAt<typeof occurrenceDuplicatesSpec, "occurrenceDuplicates">;
  readonly openStats: GroupSpec_.NamedAt<typeof openStatsSpec, "openStats">;
  readonly openexchangerates: GroupSpec_.NamedAt<typeof openexchangeratesSpec, "openexchangerates">;
  readonly oriChats: GroupSpec_.NamedAt<typeof oriChatsSpec, "oriChats">;
  readonly oriStreamLog: GroupSpec_.NamedAt<typeof oriStreamLogSpec, "oriStreamLog">;
  readonly pdfImport: GroupSpec_.NamedAt<typeof pdfImportSpec, "pdfImport">;
  readonly photos: GroupSpec_.NamedAt<typeof photosSpec, "photos">;
  readonly profileSharing: GroupSpec_.NamedAt<typeof profileSharingSpec, "profileSharing">;
  readonly receiptScan: GroupSpec_.NamedAt<typeof receiptScanSpec, "receiptScan">;
  readonly referrals: GroupSpec_.NamedAt<typeof referralsSpec, "referrals">;
  readonly revenuecat: GroupSpec_.NamedAt<typeof revenuecatSpec, "revenuecat">;
  readonly reviewPush: GroupSpec_.NamedAt<typeof reviewPushSpec, "reviewPush">;
  readonly sharedReports: GroupSpec_.NamedAt<typeof sharedReportsSpec, "sharedReports">;
  readonly sync: GroupSpec_.NamedAt<typeof syncSpec, "sync">;
  readonly voiceEntry: GroupSpec_.NamedAt<typeof voiceEntrySpec, "voiceEntry">;
  readonly webPush: GroupSpec_.NamedAt<typeof webPushSpec, "webPush">;
  readonly webhooks: GroupSpec_.NamedAt<typeof webhooksSpec, "webhooks">;
}> = Spec.fromGroups({
  ["accountBrand"]: accountBrandSpec,
  ["accountDeletion"]: accountDeletionSpec,
  ["accountStatus"]: accountStatusSpec,
  ["analyticsChoices"]: analyticsChoicesSpec,
  ["appVersion"]: appVersionSpec,
  ["bankEmail"]: bankEmailSpec,
  ["bankGrants"]: bankGrantsSpec,
  ["banking"]: bankingSpec,
  ["billing"]: billingSpec,
  ["binance"]: binanceSpec,
  ["budgetAlerts"]: budgetAlertsSpec,
  ["captureLookup"]: captureLookupSpec,
  ["cotizave"]: cotizaveSpec,
  ["csvImport"]: csvImportSpec,
  ["dataErasure"]: dataErasureSpec,
  ["emailFiling"]: emailFilingSpec,
  ["emailOutbox"]: emailOutboxSpec,
  ["enrichment"]: enrichmentSpec,
  ["enrichmentQueue"]: enrichmentQueueSpec,
  ["exchangeRates"]: exchangeRatesSpec,
  ["featureRequests"]: featureRequestsSpec,
  ["groundedLookup"]: groundedLookupSpec,
  ["groundedSpend"]: groundedSpendSpec,
  ["guests"]: guestsSpec,
  ["installmentScan"]: installmentScanSpec,
  ["ledger"]: ledgerSpec,
  ["ledgerCells"]: ledgerCellsSpec,
  ["legal"]: legalSpec,
  ["limits"]: limitsSpec,
  ["mail"]: mailSpec,
  ["mailDelivery"]: mailDeliverySpec,
  ["mcp"]: mcpSpec,
  ["mcpEntries"]: mcpEntriesSpec,
  ["mcpLedger"]: mcpLedgerSpec,
  ["mcpManagement"]: mcpManagementSpec,
  ["mcpPhotos"]: mcpPhotosSpec,
  ["mcpSchedules"]: mcpSchedulesSpec,
  ["mercadopago"]: mercadopagoSpec,
  ["merchantKnowledge"]: merchantKnowledgeSpec,
  ["notificationRead"]: notificationReadSpec,
  ["notion"]: notionSpec,
  ["occurrenceDuplicates"]: occurrenceDuplicatesSpec,
  ["openStats"]: openStatsSpec,
  ["openexchangerates"]: openexchangeratesSpec,
  ["oriChats"]: oriChatsSpec,
  ["oriStreamLog"]: oriStreamLogSpec,
  ["pdfImport"]: pdfImportSpec,
  ["photos"]: photosSpec,
  ["profileSharing"]: profileSharingSpec,
  ["receiptScan"]: receiptScanSpec,
  ["referrals"]: referralsSpec,
  ["revenuecat"]: revenuecatSpec,
  ["reviewPush"]: reviewPushSpec,
  ["sharedReports"]: sharedReportsSpec,
  ["sync"]: syncSpec,
  ["voiceEntry"]: voiceEntrySpec,
  ["webPush"]: webPushSpec,
  ["webhooks"]: webhooksSpec,
}) as typeof spec;

export default spec;
