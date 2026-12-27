# Liquid Glass

[bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass/tree/2107a389cc0afecacc98e94c3ebb935123eea4d9), v4.0.5, MIT. Only the renderer and the DOM painter ship. Base UI owns interaction.

To update, run from `apps/app` with `repo` pointing to a clean upstream checkout at the reviewed commit.

```sh
git -C "$repo" rev-parse HEAD
dest=vendor/liquid-glass
cp "$repo/LICENSE" "$repo/src/components/liquid-glass/engine.ts" "$repo/src/components/liquid-glass/dom-snapshot.ts" "$dest/"
vp exec tsc --ignoreConfig --module esnext --target esnext --skipLibCheck --strict --declaration --emitDeclarationOnly --removeComments --outDir "$dest/types" "$dest"/*.ts
```

Keep both sources byte for byte. Upstream assumes indexed reads exist. The app keeps `noUncheckedIndexedAccess` and checks callers against the generated declarations via `#liquid-glass/*`. Update the pin here and the version in the web licences tab. Recheck context loss, the first draw guard, both themes and the route budgets.
