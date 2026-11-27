use serde::Serialize;
use sysinfo::{Pid, ProcessesToUpdate, Signal};
use tauri::State;

use crate::status::StatusState;

#[derive(Debug, Clone, Serialize)]
pub struct ProcessRow {
    pub pid: u32,
    pub name: String,
    pub cpu_pct: f32,
    pub mem_bytes: u64,
    pub user: Option<String>,
}

#[tauri::command]
pub fn list_processes(
    state: State<'_, StatusState>,
    query: Option<String>,
) -> Result<Vec<ProcessRow>, String> {
    let mut sys = state.sys.lock().map_err(|_| "status state poisoned")?;
    sys.refresh_cpu_usage();
    sys.refresh_memory();
    sys.refresh_processes(ProcessesToUpdate::All, true);

    let q = query
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_lowercase());

    let mut rows: Vec<ProcessRow> = sys
        .processes()
        .iter()
        .filter_map(|(pid, proc)| {
            let name = proc.name().to_string_lossy().into_owned();
            if name.is_empty() {
                return None;
            }
            if let Some(ref q) = q {
                let pid_s = pid.to_string();
                if !name.to_lowercase().contains(q) && !pid_s.contains(q) {
                    return None;
                }
            }
            Some(ProcessRow {
                pid: pid.as_u32(),
                name,
                cpu_pct: proc.cpu_usage(),
                mem_bytes: proc.memory(),
                user: proc.user_id().map(|u| u.to_string()),
            })
        })
        .collect();

    rows.sort_by(|a, b| {
        b.cpu_pct
            .partial_cmp(&a.cpu_pct)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| b.mem_bytes.cmp(&a.mem_bytes))
    });
    rows.truncate(200);
    Ok(rows)
}

#[tauri::command]
pub fn kill_process(
    state: State<'_, StatusState>,
    pid: u32,
    force: Option<bool>,
) -> Result<(), String> {
    let sys = state.sys.lock().map_err(|_| "status state poisoned")?;
    let pid = Pid::from_u32(pid);
    let Some(proc) = sys.process(pid) else {
        return Err(format!("no process {pid}"));
    };
    let signal = if force.unwrap_or(false) {
        Signal::Kill
    } else {
        Signal::Term
    };
    if !proc.kill_with(signal).unwrap_or(false) {
        return Err(format!("failed to signal process {pid}"));
    }
    Ok(())
}
