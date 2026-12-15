export function visitorCountry(request: Request): string | null {
    return request.cf?.country ?? request.headers.get("cf-ipcountry");
}
