export interface InstitutionGroup<T> {
    accounts: T[];
    institution: string;
    linkedAt: number;
}

export function byInstitution<T extends { institution: string; name: string; linkedAt: number }>(
    accounts: readonly T[]
): InstitutionGroup<T>[] {
    const groups = new Map<string, T[]>();
    for (const account of accounts) {
        groups.set(account.institution, [...(groups.get(account.institution) ?? []), account]);
    }
    return [...groups]
        .map(([institution, rows]) => ({
            accounts: [...rows].sort((a, b) => a.name.localeCompare(b.name)),
            institution,
            linkedAt: Math.min(...rows.map((row) => row.linkedAt)),
        }))
        .sort((a, b) => a.linkedAt - b.linkedAt);
}
