import { describe, expect, it } from "vite-plus/test";

import { brandOf, styledAs } from "./ori-brand";

const readOf = (name: string) => {
    const { maybe, sure } = brandOf(name, undefined);
    return sure === null ? { asks: maybe?.name ?? null } : { wears: sure.name };
};

describe("brandOf", () => {
    it("wears only a brand that was named, and asks about one that just sounds like it", () => {
        const names = ["BofA", "ugly cash", "Chase Savings", "belo", "Velo", "UGLYCLASH", "Banesko", "Taquenos"];
        expect(names.map(readOf)).toStrictEqual([
            { wears: "Bank of America" },
            { wears: "UglyCash" },
            { wears: "Chase" },
            { wears: "Belo" },
            { asks: "Belo" },
            { asks: "UglyCash" },
            { asks: "Banesco" },
            { asks: "Takenos" },
        ]);
    });

    it("leaves the plain names people give their money alone", () => {
        const plain =
            "Savings,Wallet,Cash,Checking,Payroll,Vacation,House,Main,Travel,Joint,Petty cash,Efectivo,Ahorros,Billetera,Nómina,Casa,Banco,Tarjeta,Viaje,Caja chica,Dólares,Bolívares,Mamá,Belo Horizonte,Alma,Zip,Girokonto,Sparkonto,Urlaub,Kreditkarte,Épargne,Espèces,Livret A,Poupança,Carteira,Dinheiro,Conta corrente,Quincena,Cocina,Coche,Carro,Boda,Quito,Colegio,Ropa,Equipo,Kiosco,Tequeños";
        expect(plain.split(",").filter((name) => "wears" in readOf(name) || readOf(name).asks !== null)).toStrictEqual(
            []
        );
    });

    it("trusts the model's brand only when the name has it", () => {
        const guess = { domain: "example.com", name: "Zorro Bank" };
        expect(brandOf("zorrobank savings", guess)).toStrictEqual({ maybe: null, sure: guess });
        expect(brandOf("Soro bang", guess)).toStrictEqual({ maybe: guess, sure: null });
        // The letters are in there, but it is another word.
        const wearsGuess = (name: string, brand: string, domain: string) =>
            brandOf(name, { domain, name: brand }).sure !== null;
        expect([
            wearsGuess("Revoluto", "Revolut", "revolut.com"),
            wearsGuess("Savings", "ING", "ing.com"),
            wearsGuess("Belo Horizonte", "Belo", "belo.app"),
        ]).toStrictEqual([false, false, false]);
    });

    it("writes the name the company's way only when nothing else was said", () => {
        const brand = { domain: "ugly.cash", name: "UglyCash" };
        expect([styledAs("ugly cash", brand), styledAs("Ugly cash trips", brand)]).toStrictEqual([
            "UglyCash",
            "Ugly cash trips",
        ]);
    });
});
