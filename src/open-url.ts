import { invoke } from "@tauri-apps/api/core";

/** Open http(s) URLs via the OS. Falls back to a no-op on failure. */
export function openExternalUrl(uri: string): void {
  const trimmed = uri.trim();
  if (!/^https?:\/\//i.test(trimmed)) return;
  void invoke("open_url", { url: trimmed }).catch((err) =>
    console.warn("open_url failed", err),
  );
}
