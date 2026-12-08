import type { NextConfig } from "next";
import { browserConfiguration, STAGING_PROJECT_ID } from "./lib/supabase/environment";

if (process.env.VERCEL_PROJECT_ID === STAGING_PROJECT_ID || process.env.NEXT_PUBLIC_DEPLOYMENT_ENV === "staging") {
  browserConfiguration({
    projectId: process.env.VERCEL_PROJECT_ID,
    environment: process.env.NEXT_PUBLIC_DEPLOYMENT_ENV,
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
}

const nextConfig: NextConfig = {
  /* config options here */
};

export default nextConfig;
