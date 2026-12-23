import type { CSSProperties, ReactNode } from "react";

import type { Language } from "./language";

const GROUND = "#fffefb";
export const INK = "#17150f";
const MUTED = "#6b6557";
const RULE = "#dcd8cc";
const ACCENT = "#c2371b";
const SANS_FONT = "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO_FONT = "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const LOGO_LIGHT = "https://tryoutlayr.com/email/logo-light.png";
const LOGO_DARK = "https://tryoutlayr.com/email/logo-dark.png";
const PREVIEW_LENGTH = 200;
const PREVIEW_FILL = " ‌​‍﻿";

const GREETING = { en: "Hi,", de: "Hallo,", es: "Hola,", fr: "Bonjour,", pt: "Olá," } satisfies Record<
    Language,
    string
>;

// Gmail's apps drop this block for non-Google accounts, so the inline styles are the phone layout.
const CSS = `
@media (prefers-color-scheme: dark) {
  .email-body, .email-shell { background-color: #1c1b13 !important; }
  .email-ink { color: #fafaf9 !important; }
  .email-muted { color: #a8a29e !important; }
  .email-accent { color: #a8a29e !important; }
  .email-link { color: #fafaf9 !important; }
  .email-rule { border-color: #2e2d24 !important; }
  .email-button-cell { background-color: #fafaf9 !important; }
  .email-button { color: #17150f !important; }
  .email-logo-light { display: none !important; }
  .email-logo-dark { display: block !important; mso-hide: none !important; }
}
@media (min-width: 601px) {
  .email-cell { padding: 32px 40px !important; }
  .email-header { margin-bottom: 40px !important; }
  .email-headline-product { font-size: 68px !important; line-height: 68px !important; }
  .email-button-table { width: auto !important; }
  .email-button { display: inline-block !important; }
  .email-product-desktop { display: table !important; }
  .email-product-mobile { display: none !important; }
  .email-product-items { margin-top: 16px !important; }
}
`;

export const presentation = {
    border: 0,
    cellPadding: 0,
    cellSpacing: 0,
    role: "presentation",
    width: "100%",
} as const;
const bodyStyle: CSSProperties = { backgroundColor: GROUND, margin: 0 };
const shellStyle: CSSProperties = { backgroundColor: GROUND, fontFamily: SANS_FONT, maxWidth: 600, width: "100%" };
const contentCellStyle: CSSProperties = { padding: "32px 24px" };
const buttonCellStyle: CSSProperties & { msoPaddingAlt: string } = {
    backgroundColor: ACCENT,
    borderRadius: 8,
    msoPaddingAlt: "12px 24px",
    textAlign: "center",
};
const darkLogoStyle = {
    border: "none",
    display: "none",
    height: 32,
    msoHide: "all",
    width: 120,
};
const buttonStyle: CSSProperties = {
    color: "#ffffff",
    display: "block",
    fontSize: 15,
    fontWeight: 600,
    lineHeight: "20px",
    padding: "12px 24px",
    textDecoration: "none",
};

export function InlineLink({ children, href }: { children: ReactNode; href: string }) {
    return (
        <a
            className="email-link"
            data-skip-href-in-text
            href={href}
            style={{ color: ACCENT, textDecoration: "underline" }}
        >
            {children}
        </a>
    );
}

export function FooterLink({ children, href }: { children: ReactNode; href: string }) {
    return (
        <a className="email-link" href={href} style={{ color: INK, textDecoration: "underline" }}>
            {children}
        </a>
    );
}

export function Paragraph({ children, style }: { children: ReactNode; style?: CSSProperties }) {
    return (
        <p className="email-ink" style={{ color: INK, fontSize: 15, lineHeight: "23px", margin: "0 0 12px", ...style }}>
            {children}
        </p>
    );
}

export function Greeting({ language }: { language: Language }) {
    return (
        <p className="email-ink" style={{ color: INK, fontSize: 15, lineHeight: "23px", margin: "0 0 8px" }}>
            {GREETING[language]}
        </p>
    );
}

export function Headline({ parts, product = false }: { parts: readonly [string, string]; product?: boolean }) {
    if (product) {
        return (
            <h1
                className="email-headline-product"
                style={{
                    color: INK,
                    fontSize: 38,
                    fontWeight: 600,
                    letterSpacing: "-0.045em",
                    lineHeight: "40px",
                    margin: "0 0 16px",
                }}
            >
                <span className="email-ink" style={{ color: INK, display: "block" }}>
                    {parts[0]}
                </span>{" "}
                <span className="email-accent" style={{ color: ACCENT, display: "block" }}>
                    {parts[1]}
                </span>
            </h1>
        );
    }
    return (
        <h1
            className="email-ink"
            style={{
                color: INK,
                fontSize: 38,
                fontWeight: 600,
                letterSpacing: "-0.045em",
                lineHeight: "42px",
                margin: "0 0 20px",
            }}
        >
            {parts[0]}{" "}
            <span className="email-accent" style={{ color: ACCENT }}>
                {parts[1]}
            </span>
        </h1>
    );
}

export function Button({
    href,
    label,
    style,
}: {
    href: string;
    label: string;
    style?: CSSProperties & { msoHide?: string };
}) {
    return (
        <table
            cellPadding={0}
            cellSpacing={0}
            className="email-button-table"
            role="presentation"
            style={{ borderCollapse: "separate", width: "100%", ...style }}
        >
            <tbody>
                <tr>
                    <td className="email-button-cell" style={buttonCellStyle}>
                        <a className="email-button" href={href} rel="noreferrer" style={buttonStyle} target="_blank">
                            {label}
                        </a>
                    </td>
                </tr>
            </tbody>
        </table>
    );
}

export function Facts({ rows }: { rows: readonly (readonly [string, string])[] }) {
    if (rows.length === 0) {
        return null;
    }
    return (
        <table
            {...presentation}
            className="email-rule"
            data-text-format="dataTable"
            style={{ borderBottom: `1px solid ${RULE}`, borderCollapse: "collapse", margin: "0 0 24px" }}
        >
            <tbody>
                {rows.map(([key, value]) => (
                    <tr key={key}>
                        <td
                            className="email-ink email-rule"
                            style={{
                                borderTop: `1px solid ${RULE}`,
                                color: INK,
                                fontSize: 15,
                                lineHeight: "23px",
                                padding: "11px 16px 11px 0",
                                verticalAlign: "top",
                                width: "45%",
                            }}
                        >
                            {key}
                        </td>
                        <td
                            className="email-ink email-rule"
                            style={{
                                borderTop: `1px solid ${RULE}`,
                                color: INK,
                                fontFamily: MONO_FONT,
                                fontSize: 15,
                                lineHeight: "23px",
                                overflowWrap: "anywhere",
                                padding: "11px 0",
                                textAlign: "right",
                                verticalAlign: "top",
                                width: "55%",
                                wordBreak: "break-word",
                            }}
                        >
                            {value}
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

const itemMargin = (index: number, length: number, detail?: string) => {
    if (index === length - 1) {
        return 0;
    }
    return detail ? "0 0 10px" : "0 0 6px";
};

export function ItemList({ items }: { items: readonly { detail?: string; label: string }[] }) {
    if (items.length === 0) {
        return null;
    }
    return (
        <div style={{ margin: "0 0 16px", paddingTop: 4 }}>
            {items.map((item, index) => (
                <div
                    key={item.label}
                    style={{
                        margin: itemMargin(index, items.length, item.detail),
                    }}
                >
                    <p
                        className="email-ink"
                        style={{
                            color: INK,
                            fontSize: 16,
                            fontWeight: 600,
                            letterSpacing: "-0.025em",
                            lineHeight: "23px",
                            margin: 0,
                        }}
                    >
                        {item.label}
                    </p>
                    {item.detail ? (
                        <p className="email-ink" style={{ color: INK, fontSize: 15, lineHeight: "23px", margin: 0 }}>
                            {item.detail}
                        </p>
                    ) : null}
                </div>
            ))}
        </div>
    );
}

export function RuledItems({ items }: { items: readonly { detail: string; title: string }[] }) {
    if (items.length === 0) {
        return null;
    }
    return (
        <table
            {...presentation}
            className="email-product-items"
            style={{ borderCollapse: "collapse", margin: "24px 0 0" }}
        >
            <tbody>
                {items.map((item) => (
                    <tr key={item.title}>
                        <td className="email-rule" style={{ borderTop: `1px solid ${RULE}`, padding: "16px 0" }}>
                            <p
                                className="email-ink"
                                style={{
                                    color: INK,
                                    fontSize: 18,
                                    fontWeight: 600,
                                    letterSpacing: "-0.025em",
                                    lineHeight: "24px",
                                    margin: 0,
                                }}
                            >
                                {item.title}
                            </p>
                            <p
                                className="email-ink"
                                style={{ color: INK, fontSize: 15, lineHeight: "23px", margin: "4px 0 0" }}
                            >
                                {item.detail}
                            </p>
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

export function Layout({
    children,
    eyebrow,
    footer,
    language,
    preview,
}: {
    children: ReactNode;
    eyebrow: string;
    footer: ReactNode;
    language: Language;
    preview: string;
}) {
    const previewText = preview.slice(0, PREVIEW_LENGTH);
    return (
        <html dir="ltr" lang={language}>
            <head>
                <meta content="text/html; charset=UTF-8" httpEquiv="Content-Type" />
                <meta content="width=device-width, initial-scale=1" name="viewport" />
                <meta name="x-apple-disable-message-reformatting" />
                <meta content="light dark" name="color-scheme" />
                <meta content="light dark" name="supported-color-schemes" />
                <title>{previewText}</title>
                <style>{CSS}</style>
            </head>
            <body className="email-body" style={bodyStyle}>
                <div
                    data-skip-in-text
                    style={{
                        display: "none",
                        lineHeight: "1px",
                        maxHeight: 0,
                        maxWidth: 0,
                        opacity: 0,
                        overflow: "hidden",
                    }}
                >
                    {previewText}
                    {PREVIEW_FILL.repeat(PREVIEW_LENGTH - previewText.length)}
                </div>
                <table {...presentation} align="center" className="email-shell" style={shellStyle}>
                    <tbody>
                        <tr>
                            <td className="email-cell" style={contentCellStyle}>
                                <table {...presentation} className="email-header" style={{ margin: "0 0 32px" }}>
                                    <tbody>
                                        <tr>
                                            <td style={{ verticalAlign: "middle" }}>
                                                <img
                                                    alt="Outlayr"
                                                    className="email-logo-light"
                                                    height={32}
                                                    src={LOGO_LIGHT}
                                                    style={{
                                                        border: "none",
                                                        display: "block",
                                                        height: 32,
                                                        width: 120,
                                                    }}
                                                    width={120}
                                                />
                                                <img
                                                    alt="Outlayr"
                                                    className="email-logo-dark"
                                                    data-skip-in-text
                                                    height={32}
                                                    src={LOGO_DARK}
                                                    style={darkLogoStyle}
                                                    width={120}
                                                />
                                            </td>
                                            <td
                                                className="email-ink"
                                                style={{
                                                    color: INK,
                                                    fontFamily: MONO_FONT,
                                                    fontSize: 12,
                                                    lineHeight: "18px",
                                                    textAlign: "right",
                                                    verticalAlign: "middle",
                                                }}
                                            >
                                                {eyebrow}
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                                {children}
                                <div style={{ margin: "24px 0 0" }}>
                                    <p
                                        className="email-ink"
                                        style={{
                                            color: INK,
                                            fontSize: 18,
                                            fontWeight: 600,
                                            lineHeight: "22px",
                                            margin: 0,
                                        }}
                                    >
                                        Daniel
                                    </p>
                                    <p
                                        className="email-muted"
                                        style={{ color: MUTED, fontSize: 14, lineHeight: "21px", margin: 0 }}
                                    >
                                        Outlayr
                                    </p>
                                </div>
                                <div
                                    className="email-rule"
                                    style={{ borderTop: `1px solid ${RULE}`, margin: "24px 0 0" }}
                                />
                                <div
                                    className="email-muted"
                                    style={{
                                        color: MUTED,
                                        fontSize: 12,
                                        lineHeight: "18px",
                                        margin: "16px 0 0",
                                    }}
                                >
                                    {footer}
                                </div>
                            </td>
                        </tr>
                    </tbody>
                </table>
            </body>
        </html>
    );
}
