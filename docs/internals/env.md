# Environment variables

## Traps

- The Babel and Vite plugins replace the expression `ENV.NAME` with the resolved literal. Destructuring `ENV`, indexing it by a string, or aliasing it leaves a runtime read of varlock's proxy, which is empty on a device. Always write `ENV.NAME`.
- Metro keys its transform cache on file content, not on env values. After changing a value, start Metro with `--clear` (`vp run dev` already does).
- Every native variable is `EXPO_PUBLIC_*`, so every one ships in the bundle. Do not mark one `@sensitive`: the plugin refuses to inline it and the read throws on a device.
- The marketing site builds public `VITE_*` values into the client and Worker with Varlock. Changing them requires a rebuild. Set `SITE_REVISION` when building for deploy so `cloudflare.config.ts` supplies the Worker text binding that `/health` reports. A prebuilt deploy uses the revision from that build.
