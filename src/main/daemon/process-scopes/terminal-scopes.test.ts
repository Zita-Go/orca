import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ensureBoundTerminalSlice, resolveTerminalScopes } from './terminal-scopes'

let shim: string | undefined

afterEach(() => {
  if (shim) {
    rmSync(shim, { recursive: true, force: true })
  }
})

describe.skipIf(process.platform === 'win32')('resolveTerminalScopes', () => {
  it('wraps terminals with the system env, not a shadowing env earlier on PATH', () => {
    shim = mkdtempSync(join(tmpdir(), 'orca-terminal-scopes-'))
    for (const name of ['env', 'systemd-run']) {
      writeFileSync(join(shim, name), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    }

    const resolved = resolveTerminalScopes({
      env: { PATH: `${shim}:/usr/bin:/bin` },
      platform: 'linux',
      daemonScope: 'orca-daemon-test.scope',
      unifiedCgroup: () => true,
      run: (program) => ({
        code: 0,
        timedOut: false,
        stdout: program === 'busctl' ? '' : '0::/user.slice/orca_ptys_x.slice/run-1.scope\n'
      })
    })

    expect(resolved.scopes).toMatchObject({ on: { envBinary: '/usr/bin/env' } })
  })

  it('reuses an already-loaded slice only when BindsTo matches and never stops a reused slice on probe failure', () => {
    const calls: string[][] = []
    const reused = ensureBoundTerminalSlice(
      'orca_ptys_host1.slice',
      'orca-terminal-host-1.scope',
      {},
      (program, args) => {
        calls.push([program, ...args])
        if (program === 'busctl') {
          return { code: 1, timedOut: false, stdout: '' }
        }
        return { code: 0, timedOut: false, stdout: 'BindsTo=orca-terminal-host-1.scope\n' }
      }
    )
    expect(reused).toEqual({ ok: true, created: false })
    expect(calls.map((c) => c[0])).toEqual(['busctl', 'systemctl'])

    const mismatched = ensureBoundTerminalSlice(
      'orca_ptys_host1.slice',
      'orca-terminal-host-1.scope',
      {},
      (program) =>
        program === 'busctl'
          ? { code: 1, timedOut: false, stdout: '' }
          : { code: 0, timedOut: false, stdout: 'BindsTo=orca-daemon-other.scope\n' }
    )
    expect(mismatched).toEqual({ ok: false, timedOut: false })

    const stoppedSlices: string[] = []
    const failedProbe = resolveTerminalScopes({
      env: { PATH: '/usr/bin:/bin' },
      platform: 'linux',
      daemonScope: 'orca-daemon-reused.scope',
      unifiedCgroup: () => true,
      findExecutable: (name) => `/usr/bin/${name}`,
      run: (program, args) => {
        if (program === 'busctl') {
          return { code: 1, timedOut: false, stdout: '' }
        }
        if (program === 'systemctl' && args.includes('show')) {
          return { code: 0, timedOut: false, stdout: 'BindsTo=orca-daemon-reused.scope\n' }
        }
        if (program === 'systemctl' && args.includes('stop')) {
          stoppedSlices.push(args.at(-1) ?? '')
          return { code: 0, timedOut: false, stdout: '' }
        }
        return { code: 1, timedOut: false, stdout: '' }
      }
    })
    expect(failedProbe.scopes).toEqual({ off: 'slice_unavailable' })
    expect(stoppedSlices).toEqual([])
  })
})
