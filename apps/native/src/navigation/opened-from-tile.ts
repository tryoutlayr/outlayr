import type { TileParams } from "./tile-page";

/** The tile this page came out of. Any link can carry `?tile=`, so it only counts on the page that tile opens. */
export function openedFromTile({ name, params }: { name: string; params?: TileParams }): string | undefined {
    return params?.tile === `/${name.replace(/\/index$/u, "")}` ? params.tile : undefined;
}
