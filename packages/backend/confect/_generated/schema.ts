import { DatabaseSchema as DatabaseSchema_ } from "@confect/server";

import accountDeletionJobsTable from "./tables/accountDeletionJobs";
import accountsTable from "./tables/accounts";
import analyticsChoicesTable from "./tables/analyticsChoices";
import appMetaTable from "./tables/appMeta";
import bankAccountsTable from "./tables/bankAccounts";
import bankEmailAddressesTable from "./tables/bankEmailAddresses";
import bankEmailMessagesTable from "./tables/bankEmailMessages";
import bankEmailRawTable from "./tables/bankEmailRaw";
import bankEmailRemovalsTable from "./tables/bankEmailRemovals";
import bankEmailSendersTable from "./tables/bankEmailSenders";
import bankEntriesTable from "./tables/bankEntries";
import bankHoldersTable from "./tables/bankHolders";
import bankInstitutionLogosTable from "./tables/bankInstitutionLogos";
import bankInstitutionSyncsTable from "./tables/bankInstitutionSyncs";
import bankInstitutionsTable from "./tables/bankInstitutions";
import budgetAlertChecksTable from "./tables/budgetAlertChecks";
import budgetAlertMarksTable from "./tables/budgetAlertMarks";
import budgetAlertTargetsTable from "./tables/budgetAlertTargets";
import budgetPlansTable from "./tables/budgetPlans";
import budgetsTable from "./tables/budgets";
import captureKeysTable from "./tables/captureKeys";
import captureMonthsTable from "./tables/captureMonths";
import captureOperationsTable from "./tables/captureOperations";
import captureReservationsTable from "./tables/captureReservations";
import categoriesTable from "./tables/categories";
import convertedPaymentsTable from "./tables/convertedPayments";
import dataErasuresTable from "./tables/dataErasures";
import emailEntriesTable from "./tables/emailEntries";
import enrichmentJobsTable from "./tables/enrichmentJobs";
import exchangeRatesTable from "./tables/exchangeRates";
import featureRequestsTable from "./tables/featureRequests";
import groundedSpendTable from "./tables/groundedSpend";
import guestLinksTable from "./tables/guestLinks";
import inboundWritesTable from "./tables/inboundWrites";
import installmentAllocationsTable from "./tables/installmentAllocations";
import installmentPlansTable from "./tables/installmentPlans";
import installmentsTable from "./tables/installments";
import ledgerCellsTable from "./tables/ledgerCells";
import ledgerWindowsTable from "./tables/ledgerWindows";
import mailStateTable from "./tables/mailState";
import mainBudgetTable from "./tables/mainBudget";
import mcpCreateRequestsTable from "./tables/mcpCreateRequests";
import mcpPhotoLinksTable from "./tables/mcpPhotoLinks";
import mercadopagoLinksTable from "./tables/mercadopagoLinks";
import mercadopagoSignInsTable from "./tables/mercadopagoSignIns";
import merchantKnowledgeTable from "./tables/merchantKnowledge";
import merchantRulesTable from "./tables/merchantRules";
import openStatsTable from "./tables/openStats";
import oriChatChangesTable from "./tables/oriChatChanges";
import oriChatDrainsTable from "./tables/oriChatDrains";
import oriChatRowsTable from "./tables/oriChatRows";
import oriChatRunsTable from "./tables/oriChatRuns";
import oriChatsTable from "./tables/oriChats";
import oriStreamChunksTable from "./tables/oriStreamChunks";
import oriStreamErasuresTable from "./tables/oriStreamErasures";
import oriStreamRunsTable from "./tables/oriStreamRuns";
import outboundEmailsTable from "./tables/outboundEmails";
import outsideMovesTable from "./tables/outsideMoves";
import outsidePaymentsTable from "./tables/outsidePayments";
import photoObjectsTable from "./tables/photoObjects";
import photoSizesTable from "./tables/photoSizes";
import planChecksTable from "./tables/planChecks";
import profileInvitesTable from "./tables/profileInvites";
import profileMembersTable from "./tables/profileMembers";
import profilesTable from "./tables/profiles";
import referralCodesTable from "./tables/referralCodes";
import referralRewardsTable from "./tables/referralRewards";
import referralsTable from "./tables/referrals";
import reviewPushTargetsTable from "./tables/reviewPushTargets";
import savingsGoalsTable from "./tables/savingsGoals";
import sharedReportsTable from "./tables/sharedReports";
import syncStateTable from "./tables/syncState";
import tagsTable from "./tables/tags";
import transactionAttachmentsTable from "./tables/transactionAttachments";
import transactionPhotosTable from "./tables/transactionPhotos";
import transactionSplitsTable from "./tables/transactionSplits";
import transactionTagsTable from "./tables/transactionTags";
import transactionsTable from "./tables/transactions";
import transfersTable from "./tables/transfers";
import voiceCapturesTable from "./tables/voiceCaptures";
import voiceStreamCreditsTable from "./tables/voiceStreamCredits";
import voiceThreadsTable from "./tables/voiceThreads";
import voiceTurnsTable from "./tables/voiceTurns";
import webPushSubscriptionsTable from "./tables/webPushSubscriptions";
import webhookDeliveriesTable from "./tables/webhookDeliveries";
import webhookEndpointsTable from "./tables/webhookEndpoints";
import webhookEventsTable from "./tables/webhookEvents";
import webhookTokensTable from "./tables/webhookTokens";

/**
 * Registry of all application table handles. Import its type when a service or
 * helper needs the full database model.
 *
 * **Gotchas**
 *
 * A value import loads every table module. In handlers, import individual handles
 * from `_generated/tables` instead.
 *
 * @category schemas
 */
const databaseSchema: DatabaseSchema_.DatabaseSchema<{
  readonly accountDeletionJobs: typeof accountDeletionJobsTable;
  readonly accounts: typeof accountsTable;
  readonly analyticsChoices: typeof analyticsChoicesTable;
  readonly appMeta: typeof appMetaTable;
  readonly bankAccounts: typeof bankAccountsTable;
  readonly bankEmailAddresses: typeof bankEmailAddressesTable;
  readonly bankEmailMessages: typeof bankEmailMessagesTable;
  readonly bankEmailRaw: typeof bankEmailRawTable;
  readonly bankEmailRemovals: typeof bankEmailRemovalsTable;
  readonly bankEmailSenders: typeof bankEmailSendersTable;
  readonly bankEntries: typeof bankEntriesTable;
  readonly bankHolders: typeof bankHoldersTable;
  readonly bankInstitutionLogos: typeof bankInstitutionLogosTable;
  readonly bankInstitutionSyncs: typeof bankInstitutionSyncsTable;
  readonly bankInstitutions: typeof bankInstitutionsTable;
  readonly budgetAlertChecks: typeof budgetAlertChecksTable;
  readonly budgetAlertMarks: typeof budgetAlertMarksTable;
  readonly budgetAlertTargets: typeof budgetAlertTargetsTable;
  readonly budgetPlans: typeof budgetPlansTable;
  readonly budgets: typeof budgetsTable;
  readonly captureKeys: typeof captureKeysTable;
  readonly captureMonths: typeof captureMonthsTable;
  readonly captureOperations: typeof captureOperationsTable;
  readonly captureReservations: typeof captureReservationsTable;
  readonly categories: typeof categoriesTable;
  readonly convertedPayments: typeof convertedPaymentsTable;
  readonly dataErasures: typeof dataErasuresTable;
  readonly emailEntries: typeof emailEntriesTable;
  readonly enrichmentJobs: typeof enrichmentJobsTable;
  readonly exchangeRates: typeof exchangeRatesTable;
  readonly featureRequests: typeof featureRequestsTable;
  readonly groundedSpend: typeof groundedSpendTable;
  readonly guestLinks: typeof guestLinksTable;
  readonly inboundWrites: typeof inboundWritesTable;
  readonly installmentAllocations: typeof installmentAllocationsTable;
  readonly installmentPlans: typeof installmentPlansTable;
  readonly installments: typeof installmentsTable;
  readonly ledgerCells: typeof ledgerCellsTable;
  readonly ledgerWindows: typeof ledgerWindowsTable;
  readonly mailState: typeof mailStateTable;
  readonly mainBudget: typeof mainBudgetTable;
  readonly mcpCreateRequests: typeof mcpCreateRequestsTable;
  readonly mcpPhotoLinks: typeof mcpPhotoLinksTable;
  readonly mercadopagoLinks: typeof mercadopagoLinksTable;
  readonly mercadopagoSignIns: typeof mercadopagoSignInsTable;
  readonly merchantKnowledge: typeof merchantKnowledgeTable;
  readonly merchantRules: typeof merchantRulesTable;
  readonly openStats: typeof openStatsTable;
  readonly oriChatChanges: typeof oriChatChangesTable;
  readonly oriChatDrains: typeof oriChatDrainsTable;
  readonly oriChatRows: typeof oriChatRowsTable;
  readonly oriChatRuns: typeof oriChatRunsTable;
  readonly oriChats: typeof oriChatsTable;
  readonly oriStreamChunks: typeof oriStreamChunksTable;
  readonly oriStreamErasures: typeof oriStreamErasuresTable;
  readonly oriStreamRuns: typeof oriStreamRunsTable;
  readonly outboundEmails: typeof outboundEmailsTable;
  readonly outsideMoves: typeof outsideMovesTable;
  readonly outsidePayments: typeof outsidePaymentsTable;
  readonly photoObjects: typeof photoObjectsTable;
  readonly photoSizes: typeof photoSizesTable;
  readonly planChecks: typeof planChecksTable;
  readonly profileInvites: typeof profileInvitesTable;
  readonly profileMembers: typeof profileMembersTable;
  readonly profiles: typeof profilesTable;
  readonly referralCodes: typeof referralCodesTable;
  readonly referralRewards: typeof referralRewardsTable;
  readonly referrals: typeof referralsTable;
  readonly reviewPushTargets: typeof reviewPushTargetsTable;
  readonly savingsGoals: typeof savingsGoalsTable;
  readonly sharedReports: typeof sharedReportsTable;
  readonly syncState: typeof syncStateTable;
  readonly tags: typeof tagsTable;
  readonly transactionAttachments: typeof transactionAttachmentsTable;
  readonly transactionPhotos: typeof transactionPhotosTable;
  readonly transactionSplits: typeof transactionSplitsTable;
  readonly transactionTags: typeof transactionTagsTable;
  readonly transactions: typeof transactionsTable;
  readonly transfers: typeof transfersTable;
  readonly voiceCaptures: typeof voiceCapturesTable;
  readonly voiceStreamCredits: typeof voiceStreamCreditsTable;
  readonly voiceThreads: typeof voiceThreadsTable;
  readonly voiceTurns: typeof voiceTurnsTable;
  readonly webPushSubscriptions: typeof webPushSubscriptionsTable;
  readonly webhookDeliveries: typeof webhookDeliveriesTable;
  readonly webhookEndpoints: typeof webhookEndpointsTable;
  readonly webhookEvents: typeof webhookEventsTable;
  readonly webhookTokens: typeof webhookTokensTable;
}> = DatabaseSchema_.make({
  accountDeletionJobs: accountDeletionJobsTable,
  accounts: accountsTable,
  analyticsChoices: analyticsChoicesTable,
  appMeta: appMetaTable,
  bankAccounts: bankAccountsTable,
  bankEmailAddresses: bankEmailAddressesTable,
  bankEmailMessages: bankEmailMessagesTable,
  bankEmailRaw: bankEmailRawTable,
  bankEmailRemovals: bankEmailRemovalsTable,
  bankEmailSenders: bankEmailSendersTable,
  bankEntries: bankEntriesTable,
  bankHolders: bankHoldersTable,
  bankInstitutionLogos: bankInstitutionLogosTable,
  bankInstitutionSyncs: bankInstitutionSyncsTable,
  bankInstitutions: bankInstitutionsTable,
  budgetAlertChecks: budgetAlertChecksTable,
  budgetAlertMarks: budgetAlertMarksTable,
  budgetAlertTargets: budgetAlertTargetsTable,
  budgetPlans: budgetPlansTable,
  budgets: budgetsTable,
  captureKeys: captureKeysTable,
  captureMonths: captureMonthsTable,
  captureOperations: captureOperationsTable,
  captureReservations: captureReservationsTable,
  categories: categoriesTable,
  convertedPayments: convertedPaymentsTable,
  dataErasures: dataErasuresTable,
  emailEntries: emailEntriesTable,
  enrichmentJobs: enrichmentJobsTable,
  exchangeRates: exchangeRatesTable,
  featureRequests: featureRequestsTable,
  groundedSpend: groundedSpendTable,
  guestLinks: guestLinksTable,
  inboundWrites: inboundWritesTable,
  installmentAllocations: installmentAllocationsTable,
  installmentPlans: installmentPlansTable,
  installments: installmentsTable,
  ledgerCells: ledgerCellsTable,
  ledgerWindows: ledgerWindowsTable,
  mailState: mailStateTable,
  mainBudget: mainBudgetTable,
  mcpCreateRequests: mcpCreateRequestsTable,
  mcpPhotoLinks: mcpPhotoLinksTable,
  mercadopagoLinks: mercadopagoLinksTable,
  mercadopagoSignIns: mercadopagoSignInsTable,
  merchantKnowledge: merchantKnowledgeTable,
  merchantRules: merchantRulesTable,
  openStats: openStatsTable,
  oriChatChanges: oriChatChangesTable,
  oriChatDrains: oriChatDrainsTable,
  oriChatRows: oriChatRowsTable,
  oriChatRuns: oriChatRunsTable,
  oriChats: oriChatsTable,
  oriStreamChunks: oriStreamChunksTable,
  oriStreamErasures: oriStreamErasuresTable,
  oriStreamRuns: oriStreamRunsTable,
  outboundEmails: outboundEmailsTable,
  outsideMoves: outsideMovesTable,
  outsidePayments: outsidePaymentsTable,
  photoObjects: photoObjectsTable,
  photoSizes: photoSizesTable,
  planChecks: planChecksTable,
  profileInvites: profileInvitesTable,
  profileMembers: profileMembersTable,
  profiles: profilesTable,
  referralCodes: referralCodesTable,
  referralRewards: referralRewardsTable,
  referrals: referralsTable,
  reviewPushTargets: reviewPushTargetsTable,
  savingsGoals: savingsGoalsTable,
  sharedReports: sharedReportsTable,
  syncState: syncStateTable,
  tags: tagsTable,
  transactionAttachments: transactionAttachmentsTable,
  transactionPhotos: transactionPhotosTable,
  transactionSplits: transactionSplitsTable,
  transactionTags: transactionTagsTable,
  transactions: transactionsTable,
  transfers: transfersTable,
  voiceCaptures: voiceCapturesTable,
  voiceStreamCredits: voiceStreamCreditsTable,
  voiceThreads: voiceThreadsTable,
  voiceTurns: voiceTurnsTable,
  webPushSubscriptions: webPushSubscriptionsTable,
  webhookDeliveries: webhookDeliveriesTable,
  webhookEndpoints: webhookEndpointsTable,
  webhookEvents: webhookEventsTable,
  webhookTokens: webhookTokensTable,
});

export default databaseSchema;
