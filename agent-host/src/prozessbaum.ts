// Ganzen Prozessbaum beenden – Windows über taskkill /T, Linux/macOS über die Prozessgruppe (Kind mit detached gestartet).
import { spawn, type ChildProcess } from 'node:child_process';

export function baumBeenden(kind: ChildProcess | undefined | null) {
  if (!kind?.pid || kind.exitCode !== null) return;
  const pid = kind.pid;
  if (process.platform === 'win32') {
    const k = spawn('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true });
    k.on('error', () => kind.kill());
    return;
  }
  try { process.kill(-pid, 'SIGTERM'); } catch { kind.kill('SIGTERM'); }
  setTimeout(() => {
    if (kind.exitCode === null) { try { process.kill(-pid, 'SIGKILL'); } catch { kind.kill('SIGKILL'); } }
  }, 4000).unref();
}
