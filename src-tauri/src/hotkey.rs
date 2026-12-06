use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const FALLBACK: &str = "F12";

pub fn plugin() -> TauriPlugin<Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                crate::window::toggle(app);
            }
        })
        .build()
}

pub fn is_valid(hotkey: &str) -> bool {
    hotkey.parse::<Shortcut>().is_ok()
}

/// Swap the global shortcut at runtime (Save Point settings).
pub fn reregister(app: &AppHandle, hotkey: &str) {
    let _ = app.global_shortcut().unregister_all();
    register(app, hotkey);
}

pub fn register(app: &AppHandle, hotkey: &str) {
    match try_register(app, hotkey) {
        Ok(()) => return,
        Err(e) => {
            eprintln!("termati: hotkey \"{hotkey}\" failed ({e}), falling back to {FALLBACK}")
        }
    }
    if hotkey == FALLBACK {
        return;
    }
    if let Err(e) = try_register(app, FALLBACK) {
        eprintln!("termati: fallback hotkey {FALLBACK} failed ({e}), no global hotkey registered");
    }
}

fn try_register(app: &AppHandle, hotkey: &str) -> Result<(), String> {
    let shortcut = hotkey.parse::<Shortcut>().map_err(|e| e.to_string())?;
    app.global_shortcut()
        .register(shortcut)
        .map_err(|e| e.to_string())
}
