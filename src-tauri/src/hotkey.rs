// Stub: implemented by the Window agent against docs/contracts.md.
use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Wry};

pub fn plugin() -> TauriPlugin<Wry> {
    tauri_plugin_global_shortcut::Builder::new().build()
}

pub fn register(_app: &AppHandle, _hotkey: &str) {}
