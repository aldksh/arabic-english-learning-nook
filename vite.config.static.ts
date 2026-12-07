import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  vite: {
    base: "/arabic-english-learning-nook/",
  },
  tanstackStart: {
    server: { entry: "server" },
    spa: { enabled: true },
    router: { basepath: "/arabic-english-learning-nook" },
    prerender: { failOnError: false },
  },
  nitro: false,
});
