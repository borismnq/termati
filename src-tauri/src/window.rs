// Stub: implemented by the Window agent against docs/contracts.md.
use tauri::{App, AppHandle};

use crate::config::Config;

pub fn setup(_app: &mut App, _cfg: &Config) -> tauri::Result<()> {
    Ok(())
}

#[allow(dead_code)]
pub fn toggle(_app: &AppHandle) {}

#[tauri::command]
pub fn hide_window(_app: AppHandle) {}
