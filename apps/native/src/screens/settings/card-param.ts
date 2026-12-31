/**
 * A card's name as a route param. The router decodes params twice, so a card named "Visa%20Gold" would open the
 * sheet of the one named "Visa Gold".
 */
export function cardParam(text: string): string {
    return Array.from(text, (char) => char.codePointAt(0)?.toString(36)).join("-");
}
