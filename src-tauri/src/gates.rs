use std::process::Command;

use serde::Serialize;
use sysinfo::{Pid, Signal};
use tauri::State;

use crate::status::StatusState;

#[derive(Debug, Clone, Serialize)]
pub struct GateRow {
    pub port: u16,
    pub proto: String,
    pub pid: Option<u32>,
    pub process: Option<String>,
    pub addr: String,
}

#[tauri::command]
pub fn list_gates(state: State<'_, StatusState>) -> Result<Vec<GateRow>, String> {
    let out = Command::new("lsof")
        .args(["-nP", "-iTCP", "-sTCP:LISTEN"])
        .output()
        .map_err(|e| format!("lsof failed: {e}"))?;
    if !out.status.success() && out.stdout.is_empty() {
        return Err("lsof returned no listening ports".into());
    }

    let mut sys = state.sys.lock().map_err(|_| "status state poisoned")?;
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, false);

    let mut rows = Vec::new();
    for line in String::from_utf8_lossy(&out.stdout).lines().skip(1) {
        let cols: Vec<&str> = line.split_whitespace().collect();
        // COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME
        if cols.len() < 9 {
            continue;
        }
        let command = cols[0].to_string();
        let pid = cols[1].parse::<u32>().ok();
        let name = cols[8..].join(" ");
        let (addr, port) = parse_listen_name(&name).unwrap_or_else(|| (name.clone(), 0));
        if port == 0 {
            continue;
        }
        let process = pid
            .and_then(|p| sys.process(Pid::from_u32(p)))
            .map(|p| p.name().to_string_lossy().into_owned())
            .or(Some(command));
        rows.push(GateRow {
            port,
            proto: "tcp".into(),
            pid,
            process,
            addr,
        });
    }

    rows.sort_by_key(|r| r.port);
    rows.dedup_by(|a, b| a.port == b.port && a.pid == b.pid);
    Ok(rows)
}

fn parse_listen_name(name: &str) -> Option<(String, u16)> {
    // Examples: *:3000 (LISTEN), 127.0.0.1:8080 (LISTEN), [::1]:443 (LISTEN)
    let base = name.split_whitespace().next().unwrap_or(name);
    let base = base.trim_end_matches("(LISTEN)").trim();
    if let Some(idx) = base.rfind(':') {
        let port = base[idx + 1..].parse::<u16>().ok()?;
        let addr = base[..idx].to_string();
        Some((addr, port))
    } else {
        None
    }
}

#[tauri::command]
pub fn kill_gate(state: State<'_, StatusState>, pid: u32) -> Result<(), String> {
    let sys = state.sys.lock().map_err(|_| "status state poisoned")?;
    let pid = Pid::from_u32(pid);
    let Some(proc) = sys.process(pid) else {
        return Err(format!("no process {pid} holding that gate"));
    };
    if !proc.kill_with(Signal::Term).unwrap_or(false) {
        return Err(format!("failed to close gate (pid {pid})"));
    }
    Ok(())
}
