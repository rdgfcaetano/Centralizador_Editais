// Em desenvolvimento, /api é encaminhado à API do backend (porta 3000), sem depender de CORS.
// Em produção, VITE_API_URL indica o endereço da API (veja .env.example).
/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: process.env.API_PROXY ?? "http://localhost:3000",
        rewrite: (caminho) => caminho.replace(/^\/api/, ""),
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/teste/configuracao.ts"],
    css: { modules: { classNameStrategy: "non-scoped" } },
  },
});
