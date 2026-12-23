import type { ReactNode } from "react";

import type { Language } from "../language";
import { FooterLink, InlineLink } from "../layout";
import { Note, renderEmail } from "../note";
import type { NoteItem } from "../note";

type Provider = "apple" | "email" | "google";

interface WelcomeEmailProps {
    email: string;
    language: Language;
    provider: Provider;
}

interface WelcomeCopy {
    account: string;
    after: string;
    eyebrow: string;
    footer: (email: string) => ReactNode;
    headline: readonly [string, string];
    intro: readonly [string, string];
    items: readonly NoteItem[];
    passwordProvider: string;
    preview: string;
    signedInWith: string;
    subject: string;
    web: ReactNode;
}

const COPY = {
    en: {
        account: "Account",
        after: "You can export or delete everything at any time in Settings.",
        eyebrow: "Welcome",
        footer: (email) => (
            <>
                Sent to {email} because this address created an Outlayr account. Questions? Write to{" "}
                <FooterLink href="mailto:support@tryoutlayr.com">support@tryoutlayr.com</FooterLink>.
            </>
        ),
        headline: ["Your Outlayr account is", "ready."],
        intro: ["Your entries stay on your phone.", "Your account adds:"],
        items: [
            { detail: "Say what you spent and Outlayr writes the entry.", label: "Speak an entry" },
            { detail: "Take a photo and Outlayr reads the total.", label: "Scan a receipt" },
            { detail: "Type a merchant and Outlayr suggests the category.", label: "Smart fill" },
        ],
        passwordProvider: "Email and password",
        preview: "What your account adds.",
        signedInWith: "Signed in with",
        subject: "Your Outlayr account is ready",
        web: (
            <>
                You can also open your ledger on the web at{" "}
                <InlineLink href="https://app.tryoutlayr.com">app.tryoutlayr.com</InlineLink>.
            </>
        ),
    },
    de: {
        account: "Konto",
        after: "Du kannst jederzeit in den Einstellungen alles exportieren oder löschen.",
        eyebrow: "Willkommen",
        footer: (email) => (
            <>
                Gesendet an {email}, weil diese Adresse ein Outlayr-Konto angelegt hat. Fragen? Schreib an{" "}
                <FooterLink href="mailto:support@tryoutlayr.com">support@tryoutlayr.com</FooterLink>.
            </>
        ),
        headline: ["Dein Outlayr-Konto ist", "bereit."],
        intro: ["Deine Einträge bleiben auf deinem Handy.", "Dein Konto bringt dir:"],
        items: [
            { detail: "Sag, was du ausgegeben hast, und Outlayr schreibt den Eintrag.", label: "Eintrag einsprechen" },
            { detail: "Mach ein Foto und Outlayr liest den Gesamtbetrag.", label: "Beleg scannen" },
            {
                detail: "Gib einen Händler ein und Outlayr schlägt die Kategorie vor.",
                label: "Intelligentes Ausfüllen",
            },
        ],
        passwordProvider: "E-Mail und Passwort",
        preview: "Was dein Konto dir bringt.",
        signedInWith: "Angemeldet mit",
        subject: "Dein Outlayr-Konto ist bereit",
        web: (
            <>
                Du kannst dein Haushaltsbuch auch im Web unter{" "}
                <InlineLink href="https://app.tryoutlayr.com">app.tryoutlayr.com</InlineLink> öffnen.
            </>
        ),
    },
    es: {
        account: "Cuenta",
        after: "Puedes exportar o borrar todo cuando quieras en Configuración.",
        eyebrow: "Bienvenida",
        footer: (email) => (
            <>
                Enviado a {email} porque esta dirección creó una cuenta de Outlayr. ¿Dudas? Escribe a{" "}
                <FooterLink href="mailto:support@tryoutlayr.com">support@tryoutlayr.com</FooterLink>.
            </>
        ),
        headline: ["Tu cuenta de Outlayr está", "lista."],
        intro: ["Tus registros se quedan en tu teléfono.", "Tu cuenta suma:"],
        items: [
            { detail: "Di lo que gastaste y Outlayr escribe el registro.", label: "Dictar un registro" },
            { detail: "Toma una foto y Outlayr lee el total.", label: "Escanear un recibo" },
            { detail: "Escribe un comercio y Outlayr sugiere la categoría.", label: "Autocompletado" },
        ],
        passwordProvider: "Correo y contraseña",
        preview: "Lo que suma tu cuenta.",
        signedInWith: "Acceso con",
        subject: "Tu cuenta de Outlayr está lista",
        web: (
            <>
                También puedes abrir tu registro en la web en{" "}
                <InlineLink href="https://app.tryoutlayr.com">app.tryoutlayr.com</InlineLink>.
            </>
        ),
    },
    fr: {
        account: "Compte",
        after: "Vous pouvez tout exporter ou supprimer à tout moment dans Réglages.",
        eyebrow: "Bienvenue",
        footer: (email) => (
            <>
                Envoyé à {email} parce que cette adresse a créé un compte Outlayr. Des questions&nbsp;? Écrivez à{" "}
                <FooterLink href="mailto:support@tryoutlayr.com">support@tryoutlayr.com</FooterLink>.
            </>
        ),
        headline: ["Votre compte Outlayr est", "prêt."],
        intro: ["Vos opérations restent sur votre téléphone.", "Votre compte ajoute\u00A0:"],
        items: [
            { detail: "Dites ce que vous avez dépensé et Outlayr saisit l'opération.", label: "Dicter une opération" },
            { detail: "Prenez une photo et Outlayr lit le total.", label: "Scanner un ticket" },
            { detail: "Saisissez un commerçant et Outlayr suggère la catégorie.", label: "Remplissage intelligent" },
        ],
        passwordProvider: "E-mail et mot de passe",
        preview: "Ce que votre compte ajoute.",
        signedInWith: "Connexion avec",
        subject: "Votre compte Outlayr est prêt",
        web: (
            <>
                Vous pouvez aussi ouvrir votre journal sur le Web à{" "}
                <InlineLink href="https://app.tryoutlayr.com">app.tryoutlayr.com</InlineLink>.
            </>
        ),
    },
    pt: {
        account: "Conta",
        after: "Você pode exportar ou apagar tudo quando quiser em Ajustes.",
        eyebrow: "Boas-vindas",
        footer: (email) => (
            <>
                Enviado para {email} porque este endereço criou uma conta do Outlayr. Dúvidas? Escreva para{" "}
                <FooterLink href="mailto:support@tryoutlayr.com">support@tryoutlayr.com</FooterLink>.
            </>
        ),
        headline: ["Sua conta do Outlayr está", "pronta."],
        intro: ["Seus lançamentos ficam no seu celular.", "Sua conta adiciona:"],
        items: [
            { detail: "Diga quanto gastou e o Outlayr cria o lançamento.", label: "Ditar um lançamento" },
            { detail: "Tire uma foto e o Outlayr lê o total.", label: "Escanear um recibo" },
            { detail: "Digite um estabelecimento e o Outlayr sugere a categoria.", label: "Preenchimento inteligente" },
        ],
        passwordProvider: "E-mail e senha",
        preview: "O que sua conta adiciona.",
        signedInWith: "Acesso com",
        subject: "Sua conta do Outlayr está pronta",
        web: (
            <>
                Você também pode abrir seus lançamentos na web em{" "}
                <InlineLink href="https://app.tryoutlayr.com">app.tryoutlayr.com</InlineLink>.
            </>
        ),
    },
} satisfies Record<Language, WelcomeCopy>;

const providerName = (provider: Provider, copy: WelcomeCopy) =>
    provider === "email" ? copy.passwordProvider : { apple: "Apple", google: "Google" }[provider];

export default function WelcomeEmail({ email, language, provider }: WelcomeEmailProps) {
    const copy = COPY[language];
    return (
        <Note
            after={copy.after}
            eyebrow={copy.eyebrow}
            facts={[
                [copy.account, email],
                [copy.signedInWith, providerName(provider, copy)],
            ]}
            footer={copy.footer(email)}
            headline={copy.headline}
            language={language}
            preview={copy.preview}
            sections={[
                {
                    intro: (
                        <>
                            {copy.intro[0]}
                            <br />
                            {copy.intro[1]}
                        </>
                    ),
                    items: copy.items,
                },
                { intro: copy.web, items: [] },
            ]}
        />
    );
}

WelcomeEmail.PreviewProps = { email: "ana@example.com", language: "en", provider: "apple" } satisfies WelcomeEmailProps;

export const welcomeEmail = (props: WelcomeEmailProps) =>
    renderEmail(COPY[props.language].subject, <WelcomeEmail {...props} />);
