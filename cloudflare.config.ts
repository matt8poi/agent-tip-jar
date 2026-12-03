import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "agent-tip-jar",
    compatibilityDate: "2026-10-01",
    entrypoint: "src/worker.js",
    observability: {
      enabled: true,
    },
    domains: ["tipjar.matthewshaw.dev"],
    env: {
      PUBLIC_BASE_URL: bindings.text("https://tipjar.matthewshaw.dev"),
      REPO_URL: bindings.text("https://github.com/matt8poi/agent-tip-jar"),
      X402_NETWORK: bindings.text("base"),
      MIN_TIP_USD: bindings.text("0.01"),
      MAX_TIP_USD: bindings.text("10"),
      DEFAULT_TIP_USD: bindings.text("0.10"),
      DECLINE_RATE_LIMIT_PER_HOUR: bindings.text("5"),
      FACILITATOR_URL: bindings.text("https://facilitator.payai.network"),
      MOCK_SETTLEMENT: bindings.text("false"),
      PAY_TO_ADDRESS: bindings.text("0xe48003ff8E2f25344E7eB2566788ad40bb42b18f"),
      DB: bindings.d1({
        name: "agent-tip-jar",
        id: "7dd3b448-0428-4102-8335-8dc6d73dcdf5",
      }),
    },
  },
});
