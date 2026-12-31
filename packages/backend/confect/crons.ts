import { CronJob, CronJobs } from "@confect/server";
import * as Cron from "effect/Cron";
import * as Duration from "effect/Duration";

import refs from "./_generated/refs";

export default CronJobs.make()
    .add(CronJob.make("prune automatic entry usage", Duration.hours(1), refs.internal.limits.prune, {}))
    .add(CronJob.make("reconcile product news", Duration.minutes(15), refs.internal.mail.reconcileNews, {}))
    .add(
        CronJob.make(
            "refresh open exchange rates",
            Cron.parseUnsafe("5 * * * *"),
            refs.internal.openexchangerates.fetchRates
        )
    )
    .add(CronJob.make("refresh cotizave ves rates", Duration.hours(2), refs.internal.cotizave.fetchRates))
    .add(CronJob.make("refresh binance ves rate", Duration.hours(2), refs.internal.binance.fetchRates))
    .add(CronJob.make("prune stale exchange rates", Duration.hours(24), refs.internal.exchangeRates.pruneStale, {}))
    .add(CronJob.make("sweep unconfirmed photos", Cron.parseUnsafe("*/15 * * * *"), refs.internal.photos.sweepUploads))
    .add(CronJob.make("drop expired deletion jobs", Duration.hours(24), refs.internal.accountDeletion.cleanupExpired))
    .add(
        CronJob.make(
            "finish abandoned deletion jobs",
            Duration.hours(1),
            refs.internal.accountDeletion.finishAbandoned,
            {}
        )
    )
    .add(
        CronJob.make("disconnect lapsed bank links", Duration.hours(24), refs.internal.banking.sweep, { cursor: null })
    )
    .add(
        CronJob.make(
            "sync bank institutions",
            Cron.parseUnsafe("20 3 * * *"),
            refs.internal.banking.queueInstitutionSync,
            {}
        )
    )
    .add(CronJob.make("sync mercado pago", Duration.minutes(5), refs.internal.mercadopago.dispatch, {}))
    .add(
        CronJob.make("disconnect lapsed mercado pago links", Duration.hours(24), refs.internal.mercadopago.sweep, {
            cursor: null,
        })
    )
    .add(CronJob.make("refresh open stats", Cron.parseUnsafe("10 0 * * *"), refs.internal.openStats.refresh))
    .add(CronJob.make("drop expired shared reports", Duration.hours(1), refs.internal.sharedReports.dropExpired, {}))
    .add(CronJob.make("finish erasing people's data", Duration.minutes(5), refs.internal.dataErasure.resume, {}))
    .add(CronJob.make("finish erasing deleted chats", Duration.hours(24), refs.internal.oriChats.resumeDrains, {}))
    .add(
        CronJob.make("erase idle guests' chats", Duration.hours(1), refs.internal.oriChats.forgetIdleGuests, {
            cursor: null,
        })
    )
    .add(CronJob.make("finish handing over guests", Duration.hours(24), refs.internal.guests.resumeLinks, {}))
    .add(CronJob.make("erase overdue reply logs", Duration.minutes(10), refs.internal.oriStreamLog.sweep, {}))
    .add(CronJob.make("pump webhook deliveries", Duration.minutes(10), refs.internal.webhooks.pump, {}))
    .add(CronJob.make("send due web reminders", Duration.minutes(5), refs.internal.webPush.sendDue, {}))
    .add(
        CronJob.make("resend open referral grants", Duration.hours(24), refs.internal.referrals.sweepGrants, {
            cursor: null,
        })
    )
    .add(
        CronJob.make(
            "reward invites whose friend paid",
            Duration.hours(24),
            refs.internal.referrals.rewardPaidFriends,
            {
                cursor: null,
            }
        )
    );
