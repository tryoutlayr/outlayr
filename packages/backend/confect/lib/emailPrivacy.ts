import { amountsIn } from "./emailMoney";

// Venezuelan mobiles, spaced landlines, international and North American numbers, then any run a label calls a phone.
const PHONES = [
    /(?<!\d)(?:\+?58[ .-]?\(?0?|\(?0)4(?:12|14|16|22|24|26)\)?[ .-]?\d{3}[ .-]?\d{2}[ .-]?\d{2}(?!\d)/gu,
    /(?<!\d)\(?0[25]\d{2}\)?[ .-]\d{3}[ .-]?\d{2}[ .-]?\d{2}(?!\d)/gu,
    /\+\d[\d ()-]{7,16}\d/gu,
    /(?<!\d)(?:\(\d{3}\) ?|\d{3}[ -])\d{3}-\d{4}(?!\d)/gu,
    /(?<=(?<!\p{L})(?:tel[eé]fono|celular|whatsapp|phone|mobile)(?!\p{L})[^\d\n\p{Sc}*•]{0,25}\n?[\t ]*)(?:[*•Xx]{2,}[ -]*\d{2,4}|\d{7,15}(?![.,]?\d))/giu,
];
const IDENTITY_NUMBERS = [
    /(?<![\p{L}\d])[VEJ][-.]?\d{1,2}\.?\d{3}\.?\d{3}(?:-?\d)?(?![.,]?\d)/gu,
    /(?<=(?<!\p{L})(?:c[eé]dula|identificaci[oó]n(?! de (?:la )?(?:operaci|pago|transac))|C\.?I\.?|RIF|DNI|CPF|RUT|SSN|passport|pasaporte)(?!\p{L})[^\d\n\p{Sc}]{0,25}\n?[\t ]*)\d[\d.-]{4,}\d[A-Z]?(?![.,]?\d)/giu,
];

/** Also masks the last digits of a hidden phone, which would pass for those of an account. */
export function withoutPersonalNumbers(text: string): string {
    const withoutIds = IDENTITY_NUMBERS.reduce((kept, pattern) => kept.replaceAll(pattern, "[id]"), text);
    return PHONES.reduce((kept, pattern) => kept.replaceAll(pattern, "[phone]"), withoutIds);
}

const SECRET = String.raw`(?:c[oó]digo|clave|contrase[nñ]a|pin|token|senha)`;
const PASS_CODE = String.raw`(?:\d{3}[ -]\d{3}|\d{4,8})(?![-.,]?\d)`;
// An approval or confirmation code belongs to a purchase, so neither word is here.
const ONE_TIME_CODES = [
    new RegExp(
        String.raw`${SECRET} (?:de |para )?(?:un solo uso|verificaci[oó]n|verifica[cç][aã]o|seguridad|seguran[cç]a|acceso|acesso|ingreso|inicio de sesi[oó]n|temporal|din[aá]mic[ao]|[uú]nic[ao])(?: para [^\d\n]{0,40})?\s*(?:es|é|:|=|-)*\s*${PASS_CODE}`,
        "iu"
    ),
    new RegExp(
        String.raw`(?:verification|security|access|log-?in|sign-?in|one-time|temporary) (?:pass)?(?:code|password|word|pin)(?: (?:for|to) [^\d\n]{0,40})?\s*(?:is|:|=|-)*\s*${PASS_CODE}`,
        "iu"
    ),
    /(?<!\d)\d{4,8} (?:es|is|é) (?:tu|su|your|the|o seu|seu) [^\n]{0,30}(?:c[oó]digo|clave|code|password|pin)(?!\p{L})/iu,
    /(?<!\p{L})OTP(?!\p{L})[^\d\n]{0,15}\d{4,8}(?![-.,]?\d)/iu,
];
const ACCOUNT_ACCESS = [
    /(?:cambi|actualiza|restable|recupera|desbloque|modifica|redefini|altera|reset|chang|updat)\p{L}*[^\n]{0,30}(?:clave|contrase[nñ]a|password|pin(?!\p{L})|senha|preguntas de seguridad)/iu,
    /(?:clave|contrase[nñ]a|password|senha)[^\n]{0,25}(?:cambiada|actualizada|restablecida|modificada|reset|changed|updated|alterada)/iu,
    /(?:inici(?:o|aste|[oó]) (?:de )?sesi[oó]n|(?:nuevo|novo) (?:acceso|acesso|ingreso|dispositivo)|(?:new|unusual|recent) (?:sign-?in|log-?in|device))/iu,
    /(?:(?:c[oó]digo|clave) (?:de )?(?:verificaci|seguridad|acceso|temporal|din[aá]mica|especial)|(?:verification|security|one-time|log-?in) (?:code|passcode|password))/iu,
];

/**
 * True for login codes, password and key mails, and anything that prints no amount. Bank footers warn about keys and
 * codes under real purchases, so in the body only a printed code outweighs an amount.
 */
export function isWithoutMovement({ subject, text }: { readonly subject: string; readonly text: string }): boolean {
    const whole = `${subject}\n${text}`;
    if (
        ONE_TIME_CODES.some((pattern) => pattern.test(whole)) ||
        ACCOUNT_ACCESS.some((pattern) => pattern.test(subject))
    ) {
        return true;
    }
    const amounts = amountsIn(whole);
    return amounts === "none" || (amounts === "bare" && ACCOUNT_ACCESS.some((pattern) => pattern.test(text)));
}
