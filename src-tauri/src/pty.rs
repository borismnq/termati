// Stub: implemented by the Rust Core agent against docs/contracts.md.
use tauri::ipc::Channel;
use tauri::{AppHandle, State};

use crate::config::ConfigState;

#[derive(Default)]
pub struct PtyState {}

#[tauri::command]
pub fn pty_spawn(
    _app: AppHandle,
    _state: State<'_, PtyState>,
    _config: State<'_, ConfigState>,
    _cols: u16,
    _rows: u16,
    _on_data: Channel<String>,
) -> Result<u32, String> {
    Err("not implemented".into())
}

#[tauri::command]
pub fn pty_write(_state: State<'_, PtyState>, _id: u32, _data: String) -> Result<(), String> {
    Err("not implemented".into())
}

#[tauri::command]
pub fn pty_resize(
    _state: State<'_, PtyState>,
    _id: u32,
    _cols: u16,
    _rows: u16,
) -> Result<(), String> {
    Err("not implemented".into())
}

#[tauri::command]
pub fn pty_kill(_state: State<'_, PtyState>, _id: u32) -> Result<(), String> {
    Err("not implemented".into())
}
