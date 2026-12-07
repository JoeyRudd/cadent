import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  // The app's own "@/" imports, which the server actions use.
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    setupFiles: ["./vitest.setup.ts"],
    // Claude Code session worktrees are other checkouts of this repo; test them in their own folder.
    exclude: [...configDefaults.exclude, ".claude/worktrees/**"],
  },
});
