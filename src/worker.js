import { resolveRuntimeConfig } from "./networks.js";
import { D1Ledger } from "./ledger-d1.js";
import { handleRequest } from "./handler.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const config = resolveRuntimeConfig(env, url.origin);
    const ledger = new D1Ledger(env.DB);
    return handleRequest(request, config, ledger);
  },
};
