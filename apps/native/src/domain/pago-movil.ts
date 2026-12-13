const BANKS = [
    ["0102", "Banco de Venezuela", "BDV"],
    ["0104", "Banco Venezolano de Crédito", "BVC"],
    ["0105", "Banco Mercantil"],
    ["0108", "BBVA Provincial"],
    ["0114", "Bancaribe"],
    ["0115", "Banco Exterior"],
    ["0128", "Banco Caroní"],
    ["0134", "Banesco"],
    ["0137", "Sofitasa"],
    ["0138", "Banco Plaza"],
    ["0146", "Bangente"],
    ["0151", "Banco Fondo Común", "BFC"],
    ["0156", "100% Banco"],
    ["0157", "DelSur"],
    ["0163", "Banco del Tesoro"],
    ["0168", "Bancrecer"],
    ["0169", "R4", "Mi Banco"],
    ["0171", "Banco Activo"],
    ["0172", "Bancamiga"],
    ["0173", "Banco Internacional de Desarrollo"],
    ["0174", "Banplus"],
    ["0175", "Banco Digital de los Trabajadores", "BDT", "Bicentenario"],
    ["0177", "Banfanb"],
    ["0178", "N58"],
    ["0191", "Banco Nacional de Crédito", "BNC"],
] as const;

function searchText(value: string) {
    return value.trim().toLowerCase().normalize("NFD").replaceAll(/\p{M}/gu, "");
}

export function matchingBanks(value: string) {
    const query = searchText(value);
    return query ? BANKS.filter((item) => searchText(item.join(" ")).includes(query)).slice(0, 4) : [];
}

// Previously saved profiles can have only a name. Never infer bank codes from partial search matches.
export function pagoMovilBank(value: string): string | null {
    const query = searchText(value);
    const match = BANKS.find((row) => row.some((item) => searchText(item) === query));
    if (match) {
        return `${match[0]} ${match[1]}`;
    }
    const manual = /^(0\d{3})(?:[\s·-]+(.+))?$/u.exec(value.trim());
    if (!manual) {
        return null;
    }
    const [, code, name] = manual;
    const known = BANKS.find((row) => row[0] === code);
    const named = BANKS.find((row) => row.some((item) => searchText(item) === searchText(name ?? "")));
    if (known !== named) {
        return null;
    }
    return known ? `${known[0]} ${known[1]}` : value.trim();
}

export function pagoMovilDetails(bank: string, document: string, phone: string) {
    const institution = pagoMovilBank(bank);
    const id = document.trim().replaceAll(/[.\s]/gu, "");
    const number = phone.replaceAll(/[()\s.-]/gu, "").replace(/^\+?580?(?=4\d{9}$)/u, "0");
    if (!institution || !/^[VEJGP]-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/u.test(id) || !/^0\d{10}$/u.test(number)) {
        return null;
    }
    return { bank: institution, document: id, phone: number };
}
