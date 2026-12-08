export const STAGING_PROJECT_ID = "prj_faapbQ8ihSXgdlhQT8gc0ULXSL2O";
export const STAGING_HOST = "constellia-mentis-staging-oauth.vercel.app";
const stagingUrl = "https://vaadbtzszqdirjbptrnd.supabase.co";

export function browserConfiguration(input: {
  url?: string; key?: string; environment?: string; hostname?: string; projectId?: string;
}) {
  const staging = input.environment === "staging" || input.hostname === STAGING_HOST || input.projectId === STAGING_PROJECT_ID;
  if (!input.url || !input.key || (input.environment && !["staging", "production"].includes(input.environment))) {
    throw new Error("Konfigurasi autentikasi tidak tersedia.");
  }
  const url = new URL(input.url);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("Konfigurasi autentikasi tidak valid.");
  }
  if (staging && (input.environment !== "staging" || input.url !== stagingUrl || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(input.key))) {
    throw new Error("Konfigurasi staging tidak valid.");
  }
  if (input.key.startsWith("sb_secret_")) throw new Error("Konfigurasi autentikasi tidak valid.");
  return { url: input.url, key: input.key };
}
