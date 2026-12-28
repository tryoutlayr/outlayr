/// <reference types="vite/client" />

import { answers, fakeModel } from "@outlayr/ai/testing";
import { withTracing } from "@outlayr/ai/tracing";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { cleanEmailRead, openEmail, readEmail } from "./emailReader";
import { EMAILS, plainEmail, rawEmail } from "./emailReader.fixtures";
import type { EmailRead } from "./lib/emailRead";
import { runEdge } from "./lib/runEdge";

afterEach(() => {
    vi.restoreAllMocks();
});

async function opened(raw: Uint8Array) {
    const email = await runEdge(openEmail(raw));
    if (email === null) {
        throw new Error("the message did not parse");
    }
    return email;
}

async function readWith(raw: Uint8Array, answer: EmailRead) {
    const { model, requests } = fakeModel([answers(answer)], { feature: "email_read" });
    const result = await runEdge(readEmail(model, await opened(raw)));
    return { requests, result };
}

describe("openEmail", () => {
    it.each(Object.entries(EMAILS))("masks phones, identity numbers and hidden text in %s", async (_name, fixture) => {
        const { subject, text } = await opened(fixture.raw);

        for (const secret of fixture.absent) {
            expect(`${subject}\n${text}`).not.toContain(secret);
        }
    });

    it("decodes Latin-1 quoted-printable HTML and keeps each table row on its line", async () => {
        const { from, subject, text } = await opened(EMAILS.mercantilTpago.raw);

        expect({ from, subject }).toStrictEqual({
            from: "Notificaciones Mercantil <avisos@mercantil.example>",
            subject: "Usted ha realizado una transferencia vía TPAGO",
        });
        expect(text).toContain("una operación con las siguientes características:\n");
        expect(text).toContain("\nCuenta débito: ********* 6641\nMonto: Bs. 4825,50\n");
    });

    it("keeps two figures in neighbouring cells apart", async () => {
        const { text } = await opened(
            rawEmail({
                date: "Tue, 10 Nov 2026 15:30:00 -0400",
                from: "Banco <a@bank.example>",
                parts: [{ body: "<table><tr><td>60</td><td>200,00</td></tr></table>", type: "html" }],
                subject: "Pago",
            })
        );

        expect(text).toBe("60\t200,00");
    });

    it("keeps the gap between a shop and its city", async () => {
        const { text } = await opened(EMAILS.venezolanoCard.raw);
        expect(text).toContain("PANADERIA LA ESPIGA CA\tMCBO NORTE VE");
    });

    it("falls back to the HTML when the plain part is only a stub", async () => {
        const { text } = await opened(
            rawEmail({
                date: "Tue, 10 Nov 2026 15:30:00 -0400",
                from: "Banco <a@bank.example>",
                parts: [
                    { body: "Su lector no admite HTML. https://bank.example/ver?id=99123" },
                    { body: "<p>Pagaste Bs. 45,00</p>", type: "html" },
                ],
                subject: "Pago",
            })
        );

        expect(text).toBe("Pagaste Bs. 45,00");
    });

    it("unwraps a Gmail forward down to the bank's own sender, subject, date and text", async () => {
        const email = await opened(EMAILS.gmailForward.raw);

        expect(email).toMatchObject({
            date: Date.UTC(2026, 10, 12, 15, 47),
            forwardedBy: "ana@example.com",
            from: "Venezolano Online <avisos@venezolano.example>",
            subject:
                "Transferencia a Tercero en otro Banco en el Sistema Venezolano Online con disponibilidad inmediata",
        });
        expect(email.text).toMatch(/^Estimado cliente, le notificamos/u);
    });

    it("unwraps an Outlook forward, which has no marker line", async () => {
        const email = await opened(EMAILS.outlookForward.raw);

        expect(email).toMatchObject({
            date: Date.UTC(2026, 10, 9, 15, 22),
            forwardedBy: "ana@example.com",
            from: "Notificacion <avisos@banesco.example>",
            subject: "Notificación Banesco",
        });
        expect(email.text).toMatch(/^Estimado Cliente/u);
    });

    it.each([
        [
            "From: Bank <b@x.example>",
            "Date: Tue, Mar 3, 2026 at 9:05 PM",
            "Subject: Alert",
            Date.UTC(2026, 2, 3, 21, 5),
        ],
        ["De: Bank <b@x.example>", "Date: mar, 8 dic 2026 a las 9:05", "Subject: Alerta", Date.UTC(2026, 11, 8, 9, 5)],
        [
            "De: Bank <b@x.example>",
            "Date: ter., 8 de set. de 2026 às 21:05",
            "Subject: Aviso",
            Date.UTC(2026, 8, 8, 21, 5),
        ],
    ])("reads the forwarded date in %s / %s", async (from, date, subject, expected) => {
        const body = `---------- Forwarded message ---------\n${from}\n${date}\n${subject}\nTo: <a@example.com>\n\nCompra por USD 5.00`;

        await expect(opened(plainEmail("Fwd: x", body))).resolves.toMatchObject({
            date: expected,
            text: "Compra por USD 5.00",
        });
    });

    it("does not take a transfer's own De, Fecha and Asunto lines for a forward", async () => {
        const email = await opened(
            plainEmail("Transferencia recibida", "De: Luis Muestra\nFecha: 10/11/2026\nAsunto: Cena\nMonto: Bs. 90,00")
        );

        expect(email).toMatchObject({ forwardedBy: null, subject: "Transferencia recibida" });
        expect(email.text).toContain("De: Luis Muestra");
    });
});

describe("messages that must never reach the model", () => {
    it.each([
        ["Notificación Banesco", "Tu código de verificación es: 482913. No lo compartas con nadie."],
        ["Notificación Banesco", "Usa la clave temporal 482913 para autorizar tu compra por Bs. 5.000,00."],
        ["Your sign-in", "Your one-time passcode is 482 913. It expires in 10 minutes."],
        ["482913 es tu código de Mercantil", "Ingresa el código en la app."],
        ["Cambio de clave exitoso", "Realizaste un cambio de clave el 10/11/2026 a las 15:22."],
        ["Password reset", "Reset it here within 24 hours. Your last purchase was $12.50."],
        [
            "Notificación Banesco",
            "Registramos un inicio de sesión desde la IP 10.20.30.40 con iOS 26.20 el 10/11/2026 15:22.",
        ],
        ["Activa tu dispositivo", "Referencia 00417733. Llama al 0212-555.0100."],
        ["Notificación", "Nuevo acceso a tu cuenta desde Chrome. Saldo disponible: Bs. 9.310,00."],
        ["Account activity", "New login from Chrome.\nBalance: USD 45.00"],
        ["Account activity", "New login from Chrome.\nBalance:\nUSD 45.00"],
        ["Account activity", "New login from Chrome.\nAvailable balance\nUSD 45.00"],
        ["Account activity", "New login from Chrome.\nBalance\nUSD 45.00"],
        ["Account activity", "New login from Chrome.\nCurrent credit:\n45.00 dollars"],
    ])("discards %s: %s", async (subject, body) => {
        const email = await opened(plainEmail(subject, body));
        const { model, requests } = fakeModel([answers(EMAILS.banescoCard.expected)]);

        expect(email).toMatchObject({ subject: "", text: "" });
        await expect(runEdge(readEmail(model, email))).resolves.toMatchObject({ read: { kind: "other", money: null } });
        expect(requests).toHaveLength(0);
    });

    it.each(Object.entries(EMAILS))("still opens %s", async (_name, { raw }) => {
        const { text } = await opened(raw);
        expect(text).not.toBe("");
    });
});

describe("cleanEmailRead", () => {
    const check = async (raw: Uint8Array, output: EmailRead) => {
        const { date, subject, text } = await opened(raw);
        return cleanEmailRead(output, `${subject}\n${text}`, date);
    };
    const ves = (amount: number) => ({ amount, currency: "VES" });

    it.each([
        ["a dropped decimal mark", EMAILS.banescoCard, 1_235_075],
        ["thousands read as decimals", EMAILS.venezolanoTransfer, 31.4],
        ["the fee", EMAILS.venezolanoTransfer, 94.2],
        ["the reference", EMAILS.mercantilTpago, 1_934_417_205],
        ["the approval code", EMAILS.venezolanoCard, 390_271],
        ["the card digits", EMAILS.banescoCard, 417],
        ["the year", EMAILS.banescoCard, 2026],
    ])("refuses %s as the amount", async (_mistake, { expected, raw }, amount) => {
        await expect(check(raw, { ...expected, money: ves(amount) })).resolves.toMatchObject({ money: null });
    });

    it("refuses a balance as the amount", async () => {
        const raw = plainEmail("Compra", "Compra por Bs. 45,00. Saldo disponible en su cuenta: Bs. 9.310,00.");
        const output = { ...EMAILS.banescoCard.expected, money: ves(9310) };

        await expect(check(raw, output)).resolves.toMatchObject({ money: null });
        await expect(check(raw, { ...output, money: ves(45) })).resolves.toMatchObject({ money: ves(45) });
    });

    it.each(["Bs", "Bs.", "Bs.S", "VES"])("stores %s as VES", async (currency) => {
        const { expected, raw } = EMAILS.banescoCard;
        await expect(check(raw, { ...expected, money: { amount: 12_350.75, currency } })).resolves.toMatchObject({
            money: ves(12_350.75),
        });
    });

    it.each([
        ["Compra por 45,00 bolívares en PANADERIA LA ESPIGA.", "USD", false],
        ["Purchase of $45.00 CAD at PANADERIA LA ESPIGA.", "USD", false],
        ["Purchase of $45.00 CAD at PANADERIA LA ESPIGA.", "CAD", true],
        ["Rate 12.00 USD\n45.00 EUR at PANADERIA LA ESPIGA.", "EUR", true],
        ["Purchase of $45.00 at PANADERIA LA ESPIGA.", "CAD", true],
        ["Purchase at PANADERIA LA ESPIGA of $45.00\nALL TIMES ARE EASTERN", "USD", true],
        ["Balance:\nPurchase amount: USD 45.00 at PANADERIA LA ESPIGA.", "USD", true],
    ])("checks the currency beside the figure: %s as %s", async (body, currency, kept) => {
        const money = { amount: 45, currency };
        await expect(
            check(plainEmail("Compra", body), { ...EMAILS.banescoCard.expected, money })
        ).resolves.toMatchObject({ money: kept ? money : null });
    });

    it("keeps a fee only in the payment's currency, and one equal to it only where it is labelled", async () => {
        const read = { ...EMAILS.banescoCard.expected, money: { amount: 45, currency: "USD" } };
        const fee = (body: string, amount: number) => check(plainEmail("Payment", body), { ...read, fee: amount });

        await expect(fee("Payment of 45.00 USD. Fee: 2.00 EUR.", 2)).resolves.toMatchObject({ fee: null });
        await expect(fee("Payment of 45.00 USD. Fee: 2.00 USD.", 2)).resolves.toMatchObject({ fee: 2 });
        await expect(fee("Payment of 45.00 USD. Fee: 45.00 USD.", 45)).resolves.toMatchObject({ fee: 45 });
        await expect(fee("Payment of 45.00 USD.\nAvailable balance\nFee 1.00 USD", 1)).resolves.toMatchObject({
            fee: 1,
        });
        await expect(fee("Payment of 45.00 USD. Fee: 45.00 EUR.", 45)).resolves.toMatchObject({ fee: null });
    });

    it("refuses bolívares read as dollars, and the amount repeated as its fee", async () => {
        const raw = plainEmail("Compra", "Compra por Bs. 45,00 en PANADERIA LA ESPIGA.");
        const { expected } = EMAILS.banescoCard;

        await expect(check(raw, { ...expected, money: { amount: 45, currency: "USD" } })).resolves.toMatchObject({
            money: null,
        });
        await expect(check(raw, { ...expected, fee: 45, money: ves(45) })).resolves.toMatchObject({
            fee: null,
            money: ves(45),
        });
    });

    it("never fills in what a wallet did not say left", async () => {
        const { expected, raw } = EMAILS.beloLocalCurrency;
        const repeated = { ...expected, money: expected.received };
        const invented = { ...expected, money: { amount: 155.2, currency: "USDT" } };

        await expect(check(raw, repeated)).resolves.toStrictEqual(expected);
        await expect(check(raw, invented)).resolves.toStrictEqual(expected);
        await expect(check(raw, { ...invented, received: null })).resolves.toMatchObject({ kind: "other" });
    });

    it.each([
        ["month and day swapped", "2026-05-06T12:21", "2026-06-05T12:21"],
        ["a time that is not printed", "2026-06-05T12:12", null],
        ["a day outside the window", "2026-03-05T12:21", null],
        ["a day that does not exist", "2026-05-32T12:21", null],
    ])("corrects or drops %s", async (_mistake, localTime, expected) => {
        const fixture = EMAILS.banescoMobilePayment;
        await expect(check(fixture.raw, { ...fixture.expected, localTime })).resolves.toMatchObject({
            localTime: expected,
        });
    });

    it("drops noon read from 12:34 AM", async () => {
        const { expected, raw } = EMAILS.mercantilTpago;
        await expect(check(raw, { ...expected, localTime: "2026-11-07T12:34" })).resolves.toMatchObject({
            localTime: null,
        });
    });

    it("gives a shop one name with or without its legal suffix", async () => {
        const { expected, raw } = EMAILS.venezolanoCard;
        await expect(check(raw, { ...expected, counterparty: "PANADERIA LA ESPIGA CA" })).resolves.toMatchObject({
            counterparty: "PANADERIA LA ESPIGA",
        });
    });

    it("returns no phone, identity number or invented name, whatever the model says", async () => {
        const { expected, raw } = EMAILS.mercantilTpago;
        const read = await check(raw, {
            ...expected,
            concept: "V12345678",
            counterparty: "Luis 04145550123",
            reference: "04145550123",
            to: { bank: "Venezolano 04145550123", digits: "2290" },
        });

        expect(read).toMatchObject({
            concept: null,
            counterparty: null,
            reference: null,
            to: { bank: "Venezolano", digits: null },
        });
    });
});

describe("readEmail", () => {
    it("keeps an injected closing tag inside the data", async () => {
        const { requests } = await readWith(EMAILS.injection.raw, EMAILS.injection.expected);
        const sent = JSON.stringify(requests[0]?.messages);

        expect(sent.match(/<\/email>/gu)).toHaveLength(1);
        expect(sent.indexOf("</email>")).toBeGreaterThan(sent.indexOf("Nota para la IA"));
    });

    it("lets no part of the email out of a failed call: not in a log, a trace or the result", async () => {
        const error = new Error("Failed to extract structured output. Content: PANADERIA LA ESPIGA 2.618,35");
        const { adapter, model } = fakeModel([], { feature: "email_read" });
        vi.spyOn(adapter, "structuredOutput").mockImplementation(({ chatOptions }) => {
            // The Anthropic adapter logs the error through the logger it is given, then throws it.
            chatOptions.logger.errors("structuredOutput fatal", { error });
            return Promise.reject(error);
        });
        const logged = (["debug", "dir", "error", "info", "log", "warn"] as const).map((level) =>
            vi.spyOn(console, level).mockReturnValue(undefined)
        );
        const send = vi.fn<Parameters<typeof withTracing>[1]>(() => Promise.resolve());

        const result = await runEdge(readEmail(withTracing(model, send), await opened(EMAILS.venezolanoCard.raw)));

        expect(result).toStrictEqual({ read: null, status: "providerError" });
        expect(send).toHaveBeenCalledOnce();
        expect(JSON.stringify(send.mock.calls)).not.toContain("ESPIGA");
        // JSON leaves out an Error's message.
        const lines = JSON.stringify(
            logged.map(({ mock }) => mock.calls),
            (_key, value: unknown) => (value instanceof Error ? { ...value, message: value.message } : value)
        );
        expect(lines).toContain("structuredOutput fatal");
        expect(lines).not.toContain("ESPIGA");
    });
});
