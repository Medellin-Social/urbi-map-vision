import { defineConfig, configDefaults } from "vitest/config";
import { resolve } from "path";

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    testTimeout: 15000, // i18n.scan/translate exceden 5s cuando corre toda la suite en paralelo
    // Worktrees de agentes (.claude/worktrees) son copias del repo con deps propias: sus tests no son de este árbol.
    exclude: [...configDefaults.exclude, ".claude/**"],
    setupFiles: ["./src/test-setup.ts"],
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "./src"),
    },
  },
});
