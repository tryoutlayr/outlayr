import type { CSSProperties } from "react";

import type { Language } from "../language";
import { Button, FooterLink, Headline, INK, Layout, presentation, RuledItems } from "../layout";
import { renderEmail } from "../note";
import type { Email } from "../note";

export interface ProductNewsItem {
    detail: string;
    title: string;
}

export interface ProductNewsImage {
    alt: string;
    height: number;
    src: string;
    width: number;
}

export interface ProductNewsAction {
    href: string;
    label: string;
}

export interface ProductNewsContent {
    action: ProductNewsAction;
    headline: readonly [string, string];
    image?: ProductNewsImage;
    items?: readonly ProductNewsItem[];
    kind: "news" | "tip";
    lead: readonly string[];
    preview: string;
    subject: string;
}

export interface ProductNewsEmailProps extends ProductNewsContent {
    language: Language;
}

const EYEBROW = {
    news: {
        en: "What's new",
        de: "Neu",
        es: "Novedades",
        fr: "Nouveautés",
        pt: "Novidades",
    },
    tip: {
        en: "Quick tip",
        de: "Kurzer Tipp",
        es: "Consejo",
        fr: "Astuce",
        pt: "Dica",
    },
} satisfies Record<"news" | "tip", Record<Language, string>>;

const FOOTER = {
    en: {
        reason: "You get this because product news and tips are on in Outlayr.",
        unsubscribe: "Unsubscribe",
    },
    de: {
        reason: "Du bekommst diese E-Mail, weil Neuigkeiten und Tipps in Outlayr eingeschaltet sind.",
        unsubscribe: "Abmelden",
    },
    es: {
        reason: "Recibes este correo porque tienes activadas las novedades y los consejos en Outlayr.",
        unsubscribe: "Cancelar suscripción",
    },
    fr: {
        reason: "Vous recevez cet e-mail parce que les nouveautés et conseils sont activés dans Outlayr.",
        unsubscribe: "Se désabonner",
    },
    pt: {
        reason: "Você recebe este e-mail porque as novidades e dicas estão ativadas no Outlayr.",
        unsubscribe: "Cancelar inscrição",
    },
} satisfies Record<Language, { reason: string; unsubscribe: string }>;

const POSTAL_ADDRESS = "danestves LLC, 651 N Broad St, Suite 201, Middletown, DE 19709, USA";
const NO_ITEMS: readonly ProductNewsItem[] = [];
const PHONE_IMAGE_WIDTH = 176;
// Outlook shows a table nested in a hidden block unless the table hides itself too.
const hiddenInOutlook = { msoHide: "all" };
const desktopBlockStyle = { display: "none", ...hiddenInOutlook };

const leadStyle: CSSProperties = { color: INK, fontSize: 18, lineHeight: "28px", margin: 0 };
const mobileLeadStyle: CSSProperties = { color: INK, fontSize: 15, lineHeight: "23px", margin: 0 };

function ProductFooter({ language }: { language: Language }) {
    const copy = FOOTER[language];
    return (
        <>
            {copy.reason}
            <br />
            <FooterLink href="{{ unsubscribe_url }}">{copy.unsubscribe}</FooterLink>
            {" · "}
            <FooterLink href="mailto:support@tryoutlayr.com">support@tryoutlayr.com</FooterLink>
            <br />
            {POSTAL_ADDRESS}
        </>
    );
}

function Lead({ lines, mobile = false }: { lines: readonly string[]; mobile?: boolean }) {
    const style = mobile ? mobileLeadStyle : leadStyle;
    return (
        <>
            {lines.map((line, index) => (
                <p
                    className="email-ink"
                    key={index}
                    style={{ ...style, margin: index === lines.length - 1 ? 0 : "0 0 12px" }}
                >
                    {line}
                </p>
            ))}
        </>
    );
}

function HeroImage({ image }: { image: ProductNewsImage }) {
    return (
        <img
            alt={image.alt}
            height={image.height}
            src={image.src}
            style={{
                border: "none",
                display: "block",
                height: image.height,
                margin: "0 auto",
                width: image.width,
            }}
            width={image.width}
        />
    );
}

export default function ProductNewsEmail({
    action,
    headline,
    image,
    items = NO_ITEMS,
    kind,
    language,
    lead,
    preview,
}: ProductNewsEmailProps) {
    return (
        <Layout
            eyebrow={EYEBROW[kind][language]}
            footer={<ProductFooter language={language} />}
            language={language}
            preview={preview}
        >
            <Headline parts={headline} product />
            <table {...presentation} className="email-product-desktop" data-skip-in-text style={desktopBlockStyle}>
                <tbody>
                    <tr>
                        <td style={{ padding: image ? "0 72px 0 0" : 0, verticalAlign: "middle" }}>
                            <div style={{ margin: "0 0 24px" }}>
                                <Lead lines={lead} />
                            </div>
                            <Button href={action.href} label={action.label} style={hiddenInOutlook} />
                        </td>
                        {image ? (
                            <td style={{ verticalAlign: "middle", width: image.width }}>
                                <HeroImage image={image} />
                            </td>
                        ) : null}
                    </tr>
                </tbody>
            </table>
            <div className="email-product-mobile">
                <Lead lines={lead} mobile />
                {image ? (
                    <table {...presentation} style={{ margin: "16px 0 0" }}>
                        <tbody>
                            <tr>
                                <td align="center" style={{ padding: 0 }}>
                                    <HeroImage
                                        image={{
                                            ...image,
                                            height: Math.round((image.height * PHONE_IMAGE_WIDTH) / image.width),
                                            width: PHONE_IMAGE_WIDTH,
                                        }}
                                    />
                                </td>
                            </tr>
                        </tbody>
                    </table>
                ) : null}
                <Button href={action.href} label={action.label} style={{ margin: "16px 0 0" }} />
            </div>
            <RuledItems items={items} />
        </Layout>
    );
}

ProductNewsEmail.PreviewProps = {
    action: { href: "https://tryoutlayr.com/open", label: "Open Outlayr" },
    headline: ["Your spending,", "at a glance"],
    image: {
        alt: "Apple Watch showing today’s spending and what’s left of the budget",
        height: 255,
        src: "https://tryoutlayr.com/email/watch-today.png",
        width: 168,
    },
    items: [
        {
            detail: "Outlayr is now on Wear OS too. Log an expense on your watch, even when you’re offline.",
            title: "Wear OS",
        },
        {
            detail: "Add a loan to see its next payment, the full payment schedule and what you still owe.",
            title: "Loans",
        },
    ],
    kind: "news",
    language: "en",
    lead: [
        "Hi, I redesigned Outlayr for Apple Watch. See what you spent today and what’s left of your budget, and log an expense without taking out your phone.",
    ],
    preview: "Plus an app for Wear OS, and loans.",
    subject: "Outlayr on Apple Watch, redesigned",
} satisfies ProductNewsEmailProps;

export const productNewsEmail = (props: ProductNewsEmailProps): Promise<Email> =>
    renderEmail(props.subject, <ProductNewsEmail {...props} />);
