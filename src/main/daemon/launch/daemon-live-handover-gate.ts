import { readFile } from 'node:fs/promises'
import { resolveDetachedRustPtyHostEndpoint } from '../../pty/rust-pty-host/rust-pty-host-endpoint'
import { cgroupPathFromProc, scopeUnitFromCgroupPath } from '../process-scopes/daemon-cgroup-scope'
import { isDaemonScopeUnit, readProcessCgroup } from '../process-scopes/terminal-host-scope'

async function readDetachedHostPid(runtimeDir: string): Promise<number | null> {
  try {
    const raw = await readFile(resolveDetachedRustPtyHostEndpoint(runtimeDir).pidPath, 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'pid' in parsed &&
      typeof parsed.pid === 'number' &&
      Number.isSafeInteger(parsed.pid) &&
      parsed.pid > 0
    ) {
      return parsed.pid
    }
    return null
  } catch {
    return null
  }
}

export async function liveHandoverDeclineReason(
  kind: 'same-protocol' | 'cross-protocol',
  options?: {
    platform?: NodeJS.Platform
    runtimeDir?: string
    procRoot?: string
  }
): Promise<string | null> {
  const platform = options?.platform ?? process.platform
  if (platform === 'linux') {
    if (!options?.runtimeDir) {
      return 'could not locate the running terminal host; keeping the running daemon so open terminals stay alive'
    }
    const hostPid = await readDetachedHostPid(options.runtimeDir)
    if (hostPid === null) {
      return 'could not read the running terminal host process record; keeping the running daemon so open terminals stay alive'
    }
    const cgroup = await readProcessCgroup(hostPid, options.procRoot)
    if (cgroup === null) {
      return 'could not verify the running terminal host scope; keeping the running daemon so open terminals stay alive'
    }
    const path = cgroupPathFromProc(cgroup)
    const unit = path ? scopeUnitFromCgroupPath(path) : null
    if (isDaemonScopeUnit(unit)) {
      return 'running terminal host shares the daemon scope; keeping it so open terminals stay alive'
    }
    return null
  }
  if (platform === 'win32') {
    return 'Windows terminal jobs are still bound to the running daemon; keeping it so open terminals stay alive'
  }
  return kind === 'same-protocol'
    ? 'same-protocol live handover is temporarily disabled while per-platform takeover is rolled out'
    : null
}

export function describeHandoverDeclineReason(reason: string | undefined): string {
  if (reason === 'detached_rust_host_inactive' || reason === 'non_rust_sessions_present') {
    return 'this install has no terminal host that can move running sessions'
  }
  return reason || 'incumbent declined handover'
}

export function logKeepingRunningDaemon(reason: string): void {
  console.warn(
    `[daemon] Keeping the running terminal daemon: cannot take over in place (${reason})`
  )
}
