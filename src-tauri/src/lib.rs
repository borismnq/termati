mod config;
mod hotkey;
mod pty;
mod window;

pub fn run() {
    let cfg = config::load();

    tauri::Builder::default()
        .plugin(hotkey::plugin())
        .manage(config::ConfigState(cfg.clone()))
        .manage(pty::PtyState::default())
        .invoke_handler(tauri::generate_handler![
            config::get_config,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            window::hide_window,
        ])
        .setup(move |app| {
            window::setup(app, &cfg)?;
            hotkey::register(app.handle(), &cfg.hotkey);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Termati")
        .run(|app, event| {
            if let tauri::RunEvent::Ready = event {
                if std::env::args().any(|a| a == "--show") {
                    window::toggle(app);
                }
            }
        });
}
