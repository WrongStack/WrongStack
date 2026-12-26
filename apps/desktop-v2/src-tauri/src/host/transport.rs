//! Pooled loopback connections to the persistent session host.
//!
//! Every renderer and terminal poll used to open and close its own TCP connection.
//! Terminal streaming polls up to ~60 times a second, and Windows keeps each closed
//! client port in `TIME_WAIT` for minutes, so the dynamic port range (16 384 ports on
//! Windows) could run out during ordinary use. The next `TcpStream::connect_timeout`
//! then failed with WSAEADDRINUSE (`os error 10048`), which reached the UI verbatim.
//!
//! The host now serves several request/response frames sequentially on one connection,
//! and this pool reuses idle connections. A host that closes after one response (an
//! older build) is still supported: a stale pooled socket is discarded before writing,
//! or the request is retried once on a fresh connection when the peer closed it between
//! the liveness check and the write. A fresh connect that still hits `10048` is retried
//! briefly with bounded backoff as a backstop.

use super::{Endpoint, RESPONSE_FRAME_BYTES};
use crate::{err, Result};
use std::{
    io::{BufRead, BufReader, ErrorKind, Write},
    net::{SocketAddr, TcpStream},
    sync::Mutex,
    thread,
    time::Duration,
};

/// Idle sockets kept for reuse. The host allows more simultaneous connections than
/// this; only spikes beyond the steady concurrency open a temporary connection.
const MAX_IDLE_CONNECTIONS: usize = 32;
/// Bounded retry for a fresh connect that hits WSAEADDRINUSE.
const BUSY_ATTEMPTS: usize = 6;
const BUSY_DELAY: Duration = Duration::from_millis(25);
const BUSY_MAX_DELAY: Duration = Duration::from_millis(400);
const WINDOWS_ADDR_IN_USE: i32 = 10048;
const PROBE_CONNECT_TIMEOUT: Duration = Duration::from_millis(400);
const PROBE_READ_TIMEOUT: Duration = Duration::from_secs(1);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(2);
const READ_TIMEOUT: Duration = Duration::from_secs(15);
const WRITE_TIMEOUT: Duration = Duration::from_secs(3);

pub(super) struct ConnectionPool {
    idle: Mutex<Vec<TcpStream>>,
}

impl ConnectionPool {
    pub(super) fn new() -> Self {
        Self {
            idle: Mutex::new(Vec::new()),
        }
    }
    fn take(&self) -> Option<TcpStream> {
        self.idle
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .pop()
    }
    fn put(&self, stream: TcpStream) {
        let mut idle = self
            .idle
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if idle.len() < MAX_IDLE_CONNECTIONS {
            idle.push(stream);
        }
    }
    /// Sends one newline-terminated request and returns the response frame text.
    pub(super) fn request(
        &self,
        endpoint: &Endpoint,
        request: &[u8],
        method: &str,
        params: &serde_json::Value,
    ) -> Result<String> {
        let (connect_timeout, read_timeout) = match method {
            "ping" => (PROBE_CONNECT_TIMEOUT, PROBE_READ_TIMEOUT),
            "project.http" | "profile.http" | "engine.http" => (
                CONNECT_TIMEOUT,
                crate::http_bridge::host_read_timeout(params),
            ),
            _ => (CONNECT_TIMEOUT, READ_TIMEOUT),
        };
        while let Some(mut stream) = self.take() {
            if !usable(&stream) || prepare(&stream, read_timeout).is_err() {
                continue;
            }
            match exchange(&mut stream, request) {
                Ok(text) => {
                    self.put(stream);
                    return Ok(text);
                }
                // The peer closed this pooled socket (idle timeout or a one-shot older
                // host) before answering. It could not have handled this request, so try
                // the next idle socket or a fresh connection.
                Err(Failure::Closed) => continue,
                Err(Failure::Other(error)) => return Err(error),
            }
        }
        let mut stream = connect_with_retry(endpoint, connect_timeout)?;
        prepare(&stream, read_timeout)?;
        let text = exchange(&mut stream, request).map_err(|failure| match failure {
            Failure::Closed => "The session host closed the connection".to_string(),
            Failure::Other(error) => error,
        })?;
        self.put(stream);
        Ok(text)
    }
}

enum Failure {
    Closed,
    Other(String),
}

fn prepare(stream: &TcpStream, read_timeout: Duration) -> Result<()> {
    stream.set_nodelay(true).map_err(err)?;
    stream.set_read_timeout(Some(read_timeout)).map_err(err)?;
    stream.set_write_timeout(Some(WRITE_TIMEOUT)).map_err(err)?;
    Ok(())
}

/// A pooled socket is reusable only when it is still open and has no unexpected bytes.
fn usable(stream: &TcpStream) -> bool {
    if stream.set_nonblocking(true).is_err() {
        return false;
    }
    let mut byte = [0u8; 1];
    let healthy =
        matches!(stream.peek(&mut byte), Err(error) if error.kind() == ErrorKind::WouldBlock);
    let _ = stream.set_nonblocking(false);
    healthy
}

fn exchange(stream: &mut TcpStream, request: &[u8]) -> std::result::Result<String, Failure> {
    if let Err(error) = stream.write_all(request) {
        return Err(classify_io(&error));
    }
    // A fresh BufReader per frame is safe: the host writes exactly one frame per request.
    let mut reader = BufReader::new(&mut *stream);
    let mut text = String::new();
    match reader.read_line(&mut text) {
        Ok(0) => Err(Failure::Closed),
        Ok(_) if text.len() as u64 > RESPONSE_FRAME_BYTES || !text.ends_with('\n') => Err(
            Failure::Other("Native transport frame exceeds its size limit or is incomplete".into()),
        ),
        Ok(_) => Ok(text),
        Err(error) => Err(classify_io(&error)),
    }
}

fn classify_io(error: &std::io::Error) -> Failure {
    if matches!(
        error.kind(),
        ErrorKind::BrokenPipe
            | ErrorKind::ConnectionReset
            | ErrorKind::ConnectionAborted
            | ErrorKind::ConnectionRefused
            | ErrorKind::NotConnected
            | ErrorKind::UnexpectedEof
    ) {
        Failure::Closed
    } else {
        Failure::Other(err(error))
    }
}

fn address_in_use(error: &std::io::Error) -> bool {
    error.kind() == ErrorKind::AddrInUse || error.raw_os_error() == Some(WINDOWS_ADDR_IN_USE)
}

fn retry_on_busy<T>(
    mut attempt: impl FnMut() -> std::io::Result<T>,
    mut wait: impl FnMut(Duration),
) -> std::io::Result<T> {
    let mut delay = BUSY_DELAY;
    for index in 0..BUSY_ATTEMPTS {
        match attempt() {
            Ok(value) => return Ok(value),
            Err(error) if address_in_use(&error) && index + 1 < BUSY_ATTEMPTS => {
                wait(delay);
                delay = (delay * 2).min(BUSY_MAX_DELAY);
            }
            Err(error) => return Err(error),
        }
    }
    unreachable!("the final attempt always returns")
}

fn connect_with_retry(endpoint: &Endpoint, timeout: Duration) -> Result<TcpStream> {
    let address: SocketAddr = format!("127.0.0.1:{}", endpoint.port)
        .parse()
        .map_err(err)?;
    retry_on_busy(
        || TcpStream::connect_timeout(&address, timeout),
        thread::sleep,
    )
    .map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_busy_connect_is_retried_with_bounded_backoff() {
        let busy = || std::io::Error::from_raw_os_error(WINDOWS_ADDR_IN_USE);
        let mut calls = 0;
        let mut waits = Vec::new();
        let value = retry_on_busy(
            || {
                calls += 1;
                if calls < 3 {
                    Err(busy())
                } else {
                    Ok(7)
                }
            },
            |delay| waits.push(delay),
        )
        .unwrap();
        assert_eq!(value, 7);
        assert_eq!(calls, 3);
        assert_eq!(waits, vec![BUSY_DELAY, BUSY_DELAY * 2]);
    }

    #[test]
    fn a_busy_connect_gives_up_after_the_attempt_bound() {
        let mut calls = 0;
        let error = retry_on_busy::<()>(
            || {
                calls += 1;
                Err(std::io::Error::from_raw_os_error(WINDOWS_ADDR_IN_USE))
            },
            |_| {},
        )
        .unwrap_err();
        assert_eq!(calls, BUSY_ATTEMPTS);
        assert_eq!(error.raw_os_error(), Some(WINDOWS_ADDR_IN_USE));
    }

    #[test]
    fn other_connect_errors_fail_immediately() {
        let mut calls = 0;
        let mut waits = 0;
        let error = retry_on_busy::<()>(
            || {
                calls += 1;
                Err(std::io::Error::from(ErrorKind::PermissionDenied))
            },
            |_| waits += 1,
        )
        .unwrap_err();
        assert_eq!(calls, 1);
        assert_eq!(waits, 0);
        assert_eq!(error.kind(), ErrorKind::PermissionDenied);
    }

    #[test]
    fn closed_socket_errors_are_stale_and_timeouts_are_not() {
        assert!(matches!(
            classify_io(&std::io::Error::from(ErrorKind::ConnectionReset)),
            Failure::Closed
        ));
        assert!(matches!(
            classify_io(&std::io::Error::from(ErrorKind::TimedOut)),
            Failure::Other(_)
        ));
    }
}
