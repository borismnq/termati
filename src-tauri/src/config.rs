// Stub: implemented by the Rust Core agent against docs/contracts.md.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Config {
    pub hotkey: String,
    pub height_percent: u8,
    pub font_size: u16,
    pub opacity: f32,
    pub shell: Option<String>,
    pub beat_bpm: u16,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            hotkey: "Alt+Space".into(),
            height_percent: 45,
            font_size: 15,
            opacity: 0.96,
            shell: None,
            beat_bpm: 90,
        }
    }
}

pub struct ConfigState(pub Config);

pub fn load() -> Config {
    Config::default()
}

#[tauri::command]
pub fn get_config(state: tauri::State<'_, ConfigState>) -> Config {
    state.0.clone()
}
