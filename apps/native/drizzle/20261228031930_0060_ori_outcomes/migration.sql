CREATE TABLE `oriOutcomes` (
	`changeId` text NOT NULL,
	`outcome` text NOT NULL,
	`recordedAt` integer NOT NULL,
	`rowIds` text NOT NULL,
	`threadId` text NOT NULL,
	`userId` text NOT NULL,
	CONSTRAINT `oriOutcomes_pk` PRIMARY KEY(`userId`, `threadId`, `changeId`)
);
