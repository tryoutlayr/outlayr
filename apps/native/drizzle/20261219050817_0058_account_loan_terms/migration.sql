ALTER TABLE `accounts` ADD `loanAutopay` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `accounts` ADD `loanFirstDue` integer;--> statement-breakpoint
ALTER TABLE `accounts` ADD `loanFromAccountId` text;--> statement-breakpoint
ALTER TABLE `accounts` ADD `loanLender` text;--> statement-breakpoint
ALTER TABLE `accounts` ADD `loanPayment` real;--> statement-breakpoint
ALTER TABLE `accounts` ADD `loanPrincipal` real;--> statement-breakpoint
ALTER TABLE `accounts` ADD `loanTermMonths` integer;--> statement-breakpoint
INSERT INTO `appMeta` (`key`, `value`)
SELECT 'syncReread', 'accounts'
WHERE EXISTS (SELECT 1 FROM `appMeta` WHERE `key` = 'syncCursor')
ON CONFLICT (`key`) DO UPDATE SET `value` = `value` || ',accounts';