use std::path::Path;
use std::process::Command;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use sysinfo::{Pid, ProcessesToUpdate, System};
use tauri::State;

pub struct StatusState {
    pub(crate) sys: Mutex<System>,
    last_cpu: Mutex<Instant>,
}

impl Default for StatusState {
    fn default() -> Self {
        let mut sys = System::new();
        sys.refresh_cpu_usage();
        Self {
            sys: Mutex::new(sys),
            last_cpu: Mutex::new(
                Instant::now()
                    .checked_sub(Duration::from_secs(2))
                    .unwrap_or_else(Instant::now),
            ),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct HudSnapshot {
    pub cpu_pct: f32,
    pub mem_used_bytes: u64,
    pub mem_total_bytes: u64,
    pub battery_pct: Option<u8>,
    pub battery_charging: Option<bool>,
    pub cwd: Option<String>,
    pub git_branch: Option<String>,
    pub python_env: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PaneActivity {
    /// Short tab label: foreground command when busy, else cwd basename.
    pub label: String,
    /// `"command"` when a non-shell child is running, otherwise `"cwd"`.
    pub kind: String,
}

const SHELL_COMMS: &[&str] = &[
    "zsh", "-zsh", "bash", "-bash", "fish", "-fish", "sh", "-sh", "dash", "login",
];

fn is_shell_comm(comm: &str) -> bool {
    let base = Path::new(comm)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(comm);
    SHELL_COMMS.iter().any(|s| base.eq_ignore_ascii_case(s))
}

fn pid_comm(pid: u32) -> Option<String> {
    let out = Command::new("ps")
        .args(["-p", &pid.to_string(), "-o", "comm="])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let comm = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if comm.is_empty() {
        None
    } else {
        Some(
            Path::new(&comm)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(&comm)
                .to_string(),
        )
    }
}

fn child_pids(parent: u32) -> Vec<u32> {
    let out = match Command::new("pgrep")
        .args(["-P", &parent.to_string()])
        .output()
    {
        Ok(o) if o.status.success() => o,
        _ => return Vec::new(),
    };
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| line.trim().parse().ok())
        .collect()
}

/// Walk a few levels under the login shell for the first non-shell command.
fn foreground_comm(shell_pid: u32) -> Option<String> {
    let mut frontier = vec![shell_pid];
    for _ in 0..5 {
        let mut next = Vec::new();
        for pid in frontier {
            for child in child_pids(pid) {
                let Some(comm) = pid_comm(child) else {
                    continue;
                };
                if is_shell_comm(&comm) {
                    next.push(child);
                    continue;
                }
                return Some(comm);
            }
        }
        if next.is_empty() {
            break;
        }
        frontier = next;
    }
    None
}

fn short_cwd_label(cwd: &str) -> String {
    let path = Path::new(cwd);
    if let Some(home) = dirs::home_dir() {
        if path == home {
            return "~".into();
        }
        if let Ok(rest) = path.strip_prefix(&home) {
            if let Some(name) = rest.file_name().and_then(|s| s.to_str()) {
                if !name.is_empty() {
                    return name.to_string();
                }
            }
        }
    }
    path.file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(cwd)
        .to_string()
}

fn truncate_label(s: &str, max: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= max {
        return s.to_string();
    }
    if max <= 1 {
        return "…".into();
    }
    chars
        .into_iter()
        .take(max - 1)
        .chain(std::iter::once('…'))
        .collect()
}

fn activity_for(pid: u32) -> PaneActivity {
    if let Some(comm) = foreground_comm(pid) {
        return PaneActivity {
            label: truncate_label(&comm, 18),
            kind: "command".into(),
        };
    }
    if let Some(cwd) = pid_cwd(pid) {
        return PaneActivity {
            label: truncate_label(&short_cwd_label(&cwd), 18),
            kind: "cwd".into(),
        };
    }
    PaneActivity {
        label: "shell".into(),
        kind: "cwd".into(),
    }
}

fn pid_cwd(pid: u32) -> Option<String> {
    let out = Command::new("lsof")
        .args(["-a", "-p", &pid.to_string(), "-d", "cwd", "-Fn"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .find_map(|line| line.strip_prefix('n').map(str::to_string))
        .filter(|p| !p.is_empty() && p != "/")
}

fn git_branch(cwd: &Path) -> Option<String> {
    let out = Command::new("git")
        .args(["-C", cwd.to_str()?, "rev-parse", "--abbrev-ref", "HEAD"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let branch = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if branch.is_empty() || branch == "HEAD" {
        None
    } else {
        Some(branch)
    }
}

fn python_env(cwd: Option<&Path>, pid: Option<u32>) -> Option<String> {
    if let Some(pid) = pid {
        if let Some(env) = env_from_pid(pid) {
            return Some(env);
        }
    }
    let cwd = cwd?;
    for name in [".venv", "venv"] {
        let candidate = cwd.join(name);
        if candidate.is_dir() {
            return Some(name.to_string());
        }
    }
    None
}

fn env_from_pid(pid: u32) -> Option<String> {
    // macOS: `ps eww -p PID` dumps the environment in the command line on some systems;
    // prefer reading via sysctl-like `ps -E` is unreliable. Use `lsof` fallback none —
    // instead parse `ps -p PID -o command=` and look for VIRTUAL_ENV in the wider env
    // via `xargs`/`strings` is too heavy. Try `launchctl`? Skip: use `ps eww`.
    let out = Command::new("ps")
        .args(["eww", "-p", &pid.to_string(), "-o", "command="])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    for key in ["VIRTUAL_ENV=", "CONDA_DEFAULT_ENV=", "PYENV_VERSION="] {
        if let Some(rest) = text.split(key).nth(1) {
            let value = rest
                .split(|c: char| c == ' ' || c == '\n')
                .next()
                .unwrap_or("");
            if !value.is_empty() {
                return Some(
                    Path::new(value)
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or(value)
                        .to_string(),
                );
            }
        }
    }
    None
}

fn battery() -> (Option<u8>, Option<bool>) {
    let out = match Command::new("pmset").args(["-g", "batt"]).output() {
        Ok(o) if o.status.success() => o,
        _ => return (None, None),
    };
    let text = String::from_utf8_lossy(&out.stdout);
    let pct = text.find('%').and_then(|i| {
        text[..i]
            .rsplit(|c: char| !c.is_ascii_digit())
            .next()
            .and_then(|n| n.parse::<u8>().ok())
    });
    let charging = if text.contains("AC Power") || text.to_lowercase().contains("charging") {
        Some(true)
    } else if text.to_lowercase().contains("discharging") || text.contains("Battery Power") {
        Some(false)
    } else {
        None
    };
    (pct, charging)
}

#[tauri::command]
pub fn get_hud(state: State<'_, StatusState>, pid: Option<u32>) -> Result<HudSnapshot, String> {
    let mut sys = state.sys.lock().map_err(|_| "status state poisoned")?;
    let mut last = state.last_cpu.lock().map_err(|_| "status state poisoned")?;

    sys.refresh_memory();
    if last.elapsed() >= sysinfo::MINIMUM_CPU_UPDATE_INTERVAL {
        sys.refresh_cpu_usage();
        *last = Instant::now();
    }

    let cpu_pct = sys.global_cpu_usage();
    let mem_used_bytes = sys.used_memory();
    let mem_total_bytes = sys.total_memory();
    let (battery_pct, battery_charging) = battery();

    let cwd = pid.and_then(pid_cwd);
    let git_branch = cwd.as_deref().and_then(|c| git_branch(Path::new(c)));
    let python_env = python_env(cwd.as_deref().map(Path::new), pid);

    // Keep process list warm for Bestiary without forcing a full refresh every HUD tick.
    let _ = pid.and_then(|p| {
        sys.refresh_processes(ProcessesToUpdate::Some(&[Pid::from_u32(p)]), false);
        Some(())
    });

    Ok(HudSnapshot {
        cpu_pct,
        mem_used_bytes,
        mem_total_bytes,
        battery_pct,
        battery_charging,
        cwd,
        git_branch,
        python_env,
    })
}

#[tauri::command]
pub fn get_pane_activity(pid: Option<u32>) -> Result<PaneActivity, String> {
    Ok(match pid {
        Some(p) => activity_for(p),
        None => PaneActivity {
            label: "shell".into(),
            kind: "cwd".into(),
        },
    })
}

#[cfg(test)]
mod activity_tests {
    use super::{is_shell_comm, short_cwd_label, truncate_label};

    #[test]
    fn shells_detected() {
        assert!(is_shell_comm("zsh"));
        assert!(is_shell_comm("-bash"));
        assert!(!is_shell_comm("npm"));
        assert!(!is_shell_comm("vim"));
    }

    #[test]
    fn truncates_with_ellipsis() {
        assert_eq!(truncate_label("abcdef", 4), "abc…");
        assert_eq!(truncate_label("hi", 4), "hi");
    }

    #[test]
    fn home_cwd_is_tilde() {
        if let Some(home) = dirs::home_dir() {
            assert_eq!(short_cwd_label(home.to_str().unwrap()), "~");
        }
    }
}
