use std::collections::HashMap;
use std::io::{ErrorKind, Read, Write};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::config::ConfigState;

const READ_BUF: usize = 16 * 1024;
const EXIT_EVENT: &str = "termati://pty-exit";

type Writer = Arc<Mutex<Box<dyn Write + Send>>>;

struct Session {
    master: Box<dyn MasterPty + Send>,
    writer: Writer,
    killer: Box<dyn ChildKiller + Send + Sync>,
    pid: Option<u32>,
}

#[derive(Default)]
pub struct PtyState {
    sessions: Mutex<HashMap<u32, Session>>,
    next_id: AtomicU32,
}

impl PtyState {
    fn with_session<T>(
        &self,
        id: u32,
        f: impl FnOnce(&mut Session) -> Result<T, String>,
    ) -> Result<T, String> {
        let mut sessions = self.sessions.lock().map_err(|_| "pty state poisoned")?;
        let session = sessions
            .get_mut(&id)
            .ok_or_else(|| format!("no pty session {id}"))?;
        f(session)
    }

    fn remove(&self, id: u32) -> Option<Session> {
        self.sessions
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .remove(&id)
    }
}

#[derive(Clone, Serialize)]
struct PtyExit {
    id: u32,
    code: Option<u32>,
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        rows: rows.max(1),
        cols: cols.max(1),
        pixel_width: 0,
        pixel_height: 0,
    }
}

/// Drains the valid UTF-8 prefix of `pending`, keeping an incomplete trailing sequence for the next read.
fn take_utf8(pending: &mut Vec<u8>) -> String {
    let mut out = String::new();
    let mut start = 0;
    loop {
        match std::str::from_utf8(&pending[start..]) {
            Ok(s) => {
                out.push_str(s);
                start = pending.len();
                break;
            }
            Err(err) => {
                let valid = start + err.valid_up_to();
                out.push_str(&String::from_utf8_lossy(&pending[start..valid]));
                match err.error_len() {
                    Some(len) => {
                        out.push(char::REPLACEMENT_CHARACTER);
                        start = valid + len;
                    }
                    None => {
                        start = valid;
                        break;
                    }
                }
            }
        }
    }
    pending.drain(..start);
    out
}

fn read_loop(mut reader: Box<dyn Read + Send>, on_data: Channel<String>) {
    let mut buf = vec![0u8; READ_BUF];
    let mut pending = Vec::with_capacity(READ_BUF);
    loop {
        match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                pending.extend_from_slice(&buf[..n]);
                let text = take_utf8(&mut pending);
                if !text.is_empty() && on_data.send(text).is_err() {
                    break;
                }
            }
            Err(err) if err.kind() == ErrorKind::Interrupted => continue,
            Err(_) => break,
        }
    }
}

#[tauri::command]
pub fn pty_spawn(
    app: AppHandle,
    state: State<'_, PtyState>,
    config: State<'_, ConfigState>,
    cols: u16,
    rows: u16,
    on_data: Channel<String>,
) -> Result<u32, String> {
    let pair = native_pty_system()
        .openpty(size(cols, rows))
        .map_err(|e| format!("openpty failed: {e}"))?;

    let shell = config
        .0
        .lock()
        .map_err(|_| "config state poisoned")?
        .shell
        .clone()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| std::env::var("SHELL").ok().filter(|s| !s.is_empty()))
        .unwrap_or_else(|| "/bin/zsh".into());

    let mut cmd = CommandBuilder::new(&shell);
    cmd.arg("-l");
    if let Some(home) = dirs::home_dir() {
        cmd.cwd(home);
    }
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    cmd.env("TERM_PROGRAM", "Termati");

    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("failed to spawn {shell}: {e}"))?;
    drop(pair.slave);

    let reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("pty reader: {e}"))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("pty writer: {e}"))?;
    let killer = child.clone_killer();
    let pid = child.process_id();

    let id = state.next_id.fetch_add(1, Ordering::Relaxed);
    state
        .sessions
        .lock()
        .map_err(|_| "pty state poisoned")?
        .insert(
            id,
            Session {
                master: pair.master,
                writer: Arc::new(Mutex::new(writer)),
                killer,
                pid,
            },
        );

    let reader_thread = thread::Builder::new()
        .name(format!("pty-{id}-reader"))
        .spawn(move || read_loop(reader, on_data));
    if let Err(e) = reader_thread {
        if let Some(mut session) = state.remove(id) {
            let _ = session.killer.kill();
        }
        return Err(format!("failed to start pty reader: {e}"));
    }

    let waiter_thread = thread::Builder::new()
        .name(format!("pty-{id}-waiter"))
        .spawn(move || {
            let code = child.wait().ok().map(|status| status.exit_code());
            // A session already removed by pty_kill was ended on purpose: no exit event.
            if app.state::<PtyState>().remove(id).is_none() {
                return;
            }
            if let Err(e) = app.emit(EXIT_EVENT, PtyExit { id, code }) {
                eprintln!("termati: failed to emit pty exit for {id}: {e}");
            }
        });
    if let Err(e) = waiter_thread {
        if let Some(mut session) = state.remove(id) {
            let _ = session.killer.kill();
        }
        return Err(format!("failed to start pty waiter: {e}"));
    }

    Ok(id)
}

#[tauri::command]
pub fn pty_write(state: State<'_, PtyState>, id: u32, data: String) -> Result<(), String> {
    let writer = state.with_session(id, |s| Ok(Arc::clone(&s.writer)))?;
    let mut writer = writer.lock().map_err(|_| "pty writer poisoned")?;
    writer
        .write_all(data.as_bytes())
        .and_then(|_| writer.flush())
        .map_err(|e| format!("pty write failed: {e}"))
}

#[tauri::command]
pub fn pty_resize(state: State<'_, PtyState>, id: u32, cols: u16, rows: u16) -> Result<(), String> {
    state.with_session(id, |s| {
        s.master
            .resize(size(cols, rows))
            .map_err(|e| format!("pty resize failed: {e}"))
    })
}

#[tauri::command]
pub fn pty_kill(state: State<'_, PtyState>, id: u32) -> Result<(), String> {
    let mut session = state
        .remove(id)
        .ok_or_else(|| format!("no pty session {id}"))?;
    session
        .killer
        .kill()
        .map_err(|e| format!("pty kill failed: {e}"))
}

#[tauri::command]
pub fn pty_pid(state: State<'_, PtyState>, id: u32) -> Result<Option<u32>, String> {
    state.with_session(id, |s| Ok(s.pid))
}

#[cfg(test)]
mod tests {
    use super::take_utf8;

    #[test]
    fn keeps_incomplete_tail() {
        let bytes = "aé€😀".as_bytes();
        let mut pending = bytes[..bytes.len() - 2].to_vec();
        assert_eq!(take_utf8(&mut pending), "aé€");
        assert_eq!(pending.len(), 2);
        pending.extend_from_slice(&bytes[bytes.len() - 2..]);
        assert_eq!(take_utf8(&mut pending), "😀");
        assert!(pending.is_empty());
    }

    #[test]
    fn replaces_invalid_bytes() {
        let mut pending = vec![b'a', 0xff, b'b'];
        assert_eq!(take_utf8(&mut pending), "a\u{FFFD}b");
        assert!(pending.is_empty());
    }
}
