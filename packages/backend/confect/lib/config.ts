import * as Config from "effect/Config";
import type * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

const text = (name: string) => Config.String(name).pipe(Config.option);

const secret = (name: string) => Config.Redacted(name).pipe(Config.option);

const MIN_WEBHOOK_AUTH_LENGTH = 32;
const DEFAULT_SITE_URL = "http://localhost:3000";
const DEFAULT_NATIVE_APP_URL = "outlayr://";
const DEFAULT_MCP_CONSENT_URL = "https://app.tryoutlayr.com/connect";

export const MERCADO_PAGO_CALLBACK_PATH = "/mercadopago/callback";

export const convexSiteUrl = text("CONVEX_SITE_URL");

export const vapidConfig = Config.all({
    privateKey: Config.Redacted("VAPID_PRIVATE_KEY"),
    publicKey: Config.String("VAPID_PUBLIC_KEY"),
    subject: Config.String("VAPID_SUBJECT"),
}).pipe(Config.option);

export const siteUrl = Config.String("SITE_URL").pipe(
    Config.orElse(() => Config.String("CONVEX_SITE_URL")),
    Config.withDefault(DEFAULT_SITE_URL)
);

// Off until Privacy and Terms describe sharing; a deploy must not open invites before the policy does.
export const profileSharingEnabled = Config.Boolean("PROFILE_SHARING").pipe(Config.withDefault(false));

export const nativeAppUrl = Config.String("NATIVE_APP_URL").pipe(Config.withDefault(DEFAULT_NATIVE_APP_URL));

export const mcpConsentUrl = Config.String("MCP_CONSENT_URL").pipe(Config.withDefault(DEFAULT_MCP_CONSENT_URL));

const appleCredentials = Config.all({
    clientId: text("APPLE_CLIENT_ID"),
    keyId: text("APPLE_KEY_ID"),
    privateKey: secret("APPLE_PRIVATE_KEY"),
    teamId: text("APPLE_TEAM_ID"),
    webClientId: text("APPLE_WEB_CLIENT_ID"),
});

export const appleConfig = appleCredentials.pipe(
    Config.map(({ webClientId, ...required }) =>
        Option.map(Option.all(required), (apple) => ({
            ...apple,
            webClientId: Option.getOrElse(webClientId, () => apple.clientId),
        }))
    )
);

export const apnsConfig = Config.all({
    keyId: text("APNS_KEY_ID"),
    privateKey: secret("APNS_PRIVATE_KEY"),
    teamId: text("APNS_TEAM_ID"),
}).pipe(Config.map(Option.all));

const googleCredentials = Config.all({
    clientIdIos: text("GOOGLE_CLIENT_ID_IOS"),
    clientIdWeb: text("GOOGLE_CLIENT_ID_WEB"),
    clientSecret: secret("GOOGLE_CLIENT_SECRET"),
});

export const googleConfig = googleCredentials.pipe(Config.map(Option.all));

export const notionConfig = Config.all({
    clientId: text("NOTION_CLIENT_ID"),
    clientSecret: secret("NOTION_CLIENT_SECRET"),
}).pipe(Config.map(Option.all));

// The address Mercado Pago sends people back to must match the one registered there, so it follows the deployment.
export const mercadoPagoConfig = Config.all({
    clientId: text("MERCADOPAGO_CLIENT_ID").pipe(Config.map(Option.filter((value) => value !== ""))),
    clientSecret: secret("MERCADOPAGO_CLIENT_SECRET").pipe(
        Config.map(Option.filter((value) => Redacted.value(value) !== ""))
    ),
    redirectUri: convexSiteUrl.pipe(
        Config.map(Option.map((url) => `${url.replace(/\/+$/, "")}${MERCADO_PAGO_CALLBACK_PATH}`))
    ),
}).pipe(Config.map(Option.all));

export const revenueCatSecretKey = secret("REVENUECAT_SECRET_KEY");

// Off until RevenueCat grants `banking` and every linked user has been re-mirrored; until then Pro includes bank sync.
export const bankingEntitlement = Config.Boolean("BANKING_ENTITLEMENT").pipe(Config.withDefault(false));

const accountList = (name: string) =>
    Config.String(name).pipe(
        Config.withDefault(""),
        Config.map((value) =>
            value
                .split(",")
                .map((entry) => entry.trim().toLowerCase())
                .filter((entry) => entry !== "")
        )
    );

export const proAccounts = accountList("PRO_ACCOUNTS");

// `accounts` is the beta list, in the form of PRO_ACCOUNTS: emails, or `all`. The feature needs the other three. The
// Worker's INBOX_DOMAIN must match the domain, and `workerUrl` is where the Worker answers.
export const bankEmailConfig = Config.all({
    accounts: accountList("BANK_EMAIL_ACCOUNTS"),
    domain: text("BANK_EMAIL_DOMAIN"),
    secret: Config.schema(
        Schema.Redacted(Schema.String.check(Schema.isMinLength(MIN_WEBHOOK_AUTH_LENGTH))),
        "BANK_EMAIL_SECRET"
    ).pipe(Config.option),
    workerUrl: text("BANK_EMAIL_WORKER_URL"),
});

export const revenueCatMetricsConfig = Config.all({
    projectId: text("REVENUECAT_PROJECT_ID"),
    secretKey: secret("REVENUECAT_V2_SECRET_KEY"),
}).pipe(Config.map(Option.all));

export const stripeSecretKey = secret("STRIPE_SECRET_KEY");
export const revenueCatStripePublicKey = secret("REVENUECAT_STRIPE_PUBLIC_KEY");
export const stripeUpgradePortalConfig = text("STRIPE_UPGRADE_PORTAL_CONFIG");

export const gitHubToken = secret("GITHUB_TOKEN");

export const revenueCatWebhookAuth = Config.schema(
    Schema.Redacted(Schema.String.check(Schema.isMinLength(MIN_WEBHOOK_AUTH_LENGTH))),
    "REVENUECAT_WEBHOOK_AUTH"
).pipe(Config.option);

const PostHogRegion = Schema.Literals(["us", "eu"]);
const postHogRegion = Config.schema(PostHogRegion, "POSTHOG_REGION").pipe(Config.withDefault("us"));
export const postHogMessagingKey = secret("POSTHOG_MESSAGING_KEY");
const postHogProjectToken = secret("POSTHOG_PROJECT_TOKEN");
export const postHogErrorRelayKey = secret("POSTHOG_ERROR_RELAY_KEY");

export const postHogCaptureConfig = Config.all({ region: postHogRegion, token: postHogProjectToken }).pipe(
    Config.map(({ region, token }) =>
        token.pipe(Option.map((key) => ({ host: `https://${region}.i.posthog.com`, key })))
    )
);

const postHogCredentials = Config.all({
    personalApiKey: secret("POSTHOG_PERSONAL_API_KEY"),
    projectId: text("POSTHOG_PROJECT_ID"),
    region: postHogRegion.pipe(Config.map(Option.some)),
});

export const postHogConfig = postHogCredentials.pipe(Config.map(Option.all));
export type PostHogConfig = Option.Option.Value<Effect.Success<typeof postHogConfig>>;

export const postHogProjectUrl = ({ projectId, region }: PostHogConfig) =>
    `https://${region}.posthog.com/api/projects/${encodeURIComponent(projectId)}`;

export const postHogEraseConfig = Config.all({
    current: postHogCredentials,
    legacy: Config.all({
        personalApiKey: secret("POSTHOG_LEGACY_PERSONAL_API_KEY"),
        projectId: text("POSTHOG_LEGACY_PROJECT_ID"),
        region: Config.schema(PostHogRegion, "POSTHOG_LEGACY_REGION").pipe(Config.option),
    }),
    token: postHogProjectToken,
});

export const openExchangeRatesAppId = text("OXR_APP_ID");
export const cotizaveApiKey = secret("COTIZAVE_API_KEY");

export const numberOverride = (name: string) =>
    Config.String(name).pipe(
        Config.option,
        Config.map(
            Option.flatMap((raw) => {
                const parsed = Number(raw);
                return Number.isFinite(parsed) ? Option.some(parsed) : Option.none();
            })
        )
    );

export const authSettings = Config.all({
    apple: appleConfig,
    convexSiteUrl,
    google: googleConfig,
    nativeAppUrl,
    notion: notionConfig,
    siteUrl,
});
