mod bestiary;
mod config;
mod gates;
mod hotkey;
mod power;
mod pty;
mod status;
mod summon;
mod window;

pub fn run() {
    let cfg = config::load();
    let show_on_ready = config::intro_pending(&cfg);
    let summon = summon::SummonState::from_config(&cfg);

    tauri::Builder::default()
        .plugin(hotkey::plugin())
        .manage(config::ConfigState::new(cfg.clone()))
        .manage(pty::PtyState::default())
        .manage(status::StatusState::default())
        .manage(summon)
        .invoke_handler(tauri::generate_handler![
            config::get_config,
            config::save_config,
            config::intro_should_play,
            config::mark_intro_seen,
            config::set_theme,
            config::set_crt,
            config::set_music_mode,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            pty::pty_pid,
            window::hide_window,
            window::frontend_ready,
            status::get_hud,
            status::get_pane_activity,
            bestiary::list_processes,
            bestiary::kill_process,
            gates::list_gates,
            gates::kill_gate,
            summon::summon_status,
            summon::summon_set_provider,
            summon::summon_set_key,
            summon::summon_clear_key,
            summon::summon_ask,
            summon::summon_to_command,
            summon::summon_explain,
            power::list_scrolls,
            power::list_history,
            power::open_url,
        ])
        .setup(move |app| {
            window::setup(app, &cfg)?;
            hotkey::register(app.handle(), &cfg.hotkey);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Termati")
        .run(move |app, event| {
            if let tauri::RunEvent::Ready = event {
                if show_on_ready || std::env::args().any(|a| a == "--show") {
                    window::toggle(app);
                }
            }
        });
}
