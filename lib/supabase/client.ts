import { createBrowserClient } from "@supabase/ssr";
import { browserConfiguration } from "./environment";

export function createClient() {
  const config = browserConfiguration({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    environment: process.env.NEXT_PUBLIC_DEPLOYMENT_ENV,
    hostname: typeof window === "undefined" ? undefined : window.location.hostname,
  });
  return createBrowserClient(config.url, config.key);
}
