use super::*;

mod audit_regressions;
mod engine_start;
mod reconnect;
mod shutdown;
mod terminal;

#[cfg(windows)]
struct FixtureChild(std::process::Child);
#[cfg(windows)]
impl FixtureChild {
    fn spawn() -> Self {
        let ping = PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32/ping.exe");
        let mut command = Command::new(ping);
        hide(&mut command);
        Self(
            command
                .args(["-t", "127.0.0.1"])
                .stdout(Stdio::null())
                .spawn()
                .unwrap(),
        )
    }
}
#[cfg(windows)]
impl Drop for FixtureChild {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
