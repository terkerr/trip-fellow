import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import istanbul from "vite-plugin-istanbul"
import { defineConfig } from "vite"

const enableCoverage = process.env.VITE_COVERAGE === "true"

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    ...(enableCoverage
      ? [
          istanbul({
            include: "src/**/*",
            exclude: [
              "node_modules",
              "e2e",
              "src/test/**",
              "src/**/*.test.*",
              "src/**/*.spec.*",
              "src/main.tsx",
              "src/vite-env.d.ts",
              "src/components/AuthLayout.tsx",
              "src/components/expenses/ExpenseLedgerView.tsx",
              "src/components/expenses/ExpensesView.tsx",
              "src/components/expenses/expenseViewData.ts",
            ],
            extension: [".js", ".ts", ".jsx", ".tsx"],
            requireEnv: false,
            cypress: false,
            forceBuildInstrument: true,
          }),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    host: "0.0.0.0",
    port: parseInt(process.env.PORT || "5173"),
    strictPort: true,
    proxy: {
      "/api": {
        target: process.env.VITE_API_PROXY_TARGET || "http://localhost:8000",
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: "0.0.0.0",
    port: parseInt(process.env.PORT || "5173"),
  },
})
