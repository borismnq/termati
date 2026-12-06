use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{
    App, AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewWindow,
    WindowEvent,
};

use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::config::Config;

const MAIN: &str = "main";
const MENU_TOGGLE: &str = "toggle";
const MENU_QUIT: &str = "quit";

/// macOS can report a transient focus loss while an accessory app is being activated.
const SHOW_BLUR_GRACE: Duration = Duration::from_millis(250);

pub struct WindowPrefs {
    pub height_percent: AtomicU8,
    shown_at: Mutex<Option<Instant>>,
}

impl WindowPrefs {
    fn mark_shown(&self) {
        *self.shown_at.lock().unwrap_or_else(|p| p.into_inner()) = Some(Instant::now());
    }

    fn in_show_grace(&self) -> bool {
        self.shown_at
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .is_some_and(|t| t.elapsed() < SHOW_BLUR_GRACE)
    }
}

pub fn setup(app: &mut App, cfg: &Config) -> tauri::Result<()> {
    #[cfg(target_os = "macos")]
    app.set_activation_policy(tauri::ActivationPolicy::Accessory);

    app.manage(WindowPrefs {
        height_percent: AtomicU8::new(cfg.height_percent.clamp(20, 100)),
        shown_at: Mutex::new(None),
    });

    let toggle_item = MenuItem::with_id(app, MENU_TOGGLE, "Show / Hide", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT, "Quit Termati", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&toggle_item, &quit_item])?;

    let mut tray = TrayIconBuilder::with_id("termati")
        .tooltip("Termati")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_TOGGLE => toggle(app),
            MENU_QUIT => app.exit(0),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;

    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.hide();
        #[cfg(target_os = "macos")]
        if let Err(e) = window.set_visible_on_all_workspaces(true) {
            eprintln!("termati: could not make window visible on all spaces: {e}");
        }
        let handle = app.handle().clone();
        window.on_window_event(move |event| {
            if let WindowEvent::Focused(false) = event {
                let in_grace = handle
                    .try_state::<WindowPrefs>()
                    .is_some_and(|p| p.in_show_grace());
                if !in_grace {
                    hide(&handle);
                }
            }
        });
    } else {
        eprintln!("termati: main window not found");
    }

    Ok(())
}

pub fn toggle(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN) else {
        return;
    };
    if window.is_visible().unwrap_or(false) {
        hide(app);
    } else {
        show(app, &window);
    }
}

/// Update the dropdown height at runtime and resize immediately when visible.
pub fn set_height(app: &AppHandle, height_percent: u8) {
    let pct = height_percent.clamp(20, 100);
    if let Some(prefs) = app.try_state::<WindowPrefs>() {
        prefs.height_percent.store(pct, Ordering::Relaxed);
    }
    let Some(window) = app.get_webview_window(MAIN) else {
        return;
    };
    if !window.is_visible().unwrap_or(false) {
        return;
    }
    if let Some(monitor) =
        monitor_under_cursor(app).or_else(|| window.current_monitor().ok().flatten())
    {
        let size = monitor.size();
        let height = size.height * pct as u32 / 100;
        let _ = window.set_size(PhysicalSize::new(size.width, height));
        let _ = window.set_position(PhysicalPosition::new(
            monitor.position().x,
            monitor.position().y,
        ));
    }
}

#[tauri::command]
pub fn hide_window(app: AppHandle) {
    hide(&app);
}

/// Called once the webview has subscribed to events. Re-emits `termati://shown` if the
/// window is already visible, covering the first-launch race where Ready-show fires too early.
#[tauri::command]
pub fn frontend_ready(app: AppHandle) {
    let Some(window) = app.get_webview_window(MAIN) else {
        return;
    };
    if window.is_visible().unwrap_or(false) {
        let _ = app.emit("termati://shown", ());
    }
}

fn show(app: &AppHandle, window: &WebviewWindow) {
    if let Some(monitor) =
        monitor_under_cursor(app).or_else(|| window.current_monitor().ok().flatten())
    {
        let height_percent = app
            .try_state::<WindowPrefs>()
            .map_or(45, |p| p.height_percent.load(Ordering::Relaxed))
            .clamp(20, 100) as u32;
        let pos = monitor.position();
        let size = monitor.size();
        let height = size.height * height_percent / 100;
        let _ = window.set_size(PhysicalSize::new(size.width, height));
        let _ = window.set_position(PhysicalPosition::new(pos.x, pos.y));
    }

    if let Some(prefs) = app.try_state::<WindowPrefs>() {
        prefs.mark_shown();
    }
    #[cfg(target_os = "macos")]
    let _ = app.show();
    let _ = window.show();
    let _ = window.set_focus();
    if window.is_visible().unwrap_or(false) {
        let _ = app.emit("termati://shown", ());
    }
}

fn hide(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN) else {
        return;
    };
    if !window.is_visible().unwrap_or(false) {
        return;
    }
    let _ = app.emit("termati://hidden", ());
    let _ = window.hide();
    // Hiding the app hands focus back to whatever app was active before the dropdown.
    #[cfg(target_os = "macos")]
    let _ = app.hide();
}

fn monitor_under_cursor(app: &AppHandle) -> Option<Monitor> {
    let cursor = app.cursor_position().ok();
    if let (Some(cursor), Ok(monitors)) = (cursor, app.available_monitors()) {
        let hit = monitors.into_iter().find(|m| {
            let pos = m.position();
            let size = m.size();
            let (x, y) = (pos.x as f64, pos.y as f64);
            cursor.x >= x
                && cursor.x < x + size.width as f64
                && cursor.y >= y
                && cursor.y < y + size.height as f64
        });
        if hit.is_some() {
            return hit;
        }
    }
    app.primary_monitor().ok().flatten()
}
