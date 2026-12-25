import { defineConfig } from "vite-plus";

export default defineConfig({
    test: {
        allowOnly: false,
        include: ["{hooks,oxlint}/**/*.test.ts"],
    },
});
