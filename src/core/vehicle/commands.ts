import { E, registry, type MavPacket } from '../mavlink'
import type { Vehicle } from './Vehicle'

export interface CommandOptions {
  int?: boolean
  frame?: number
  timeoutMs?: number
  retries?: number
  targetComp?: number
  signal?: AbortSignal
  onProgress?: (pct: number) => void
  noAck?: boolean
  /** hard cap on the total wait once the vehicle reports IN_PROGRESS (default 10 min) */
  maxWaitMs?: number
  /** while IN_PROGRESS, give up when neither an ACK nor an autopilot heartbeat arrived for this long (default 15 s) */
  stallMs?: number
  /** skip the per-command queue (emergency only) */
  immediate?: boolean
}

export interface CommandResult {
  ok: boolean
  result: number
  resultName: string
  command: number
  commandName: string
  resultParam2?: number
}

export class CommandError extends Error {
  constructor(public res: CommandResult) {
    super(`${res.commandName}: ${res.resultName}`)
  }
}

export const cmdName = (cmd: number) => registry.enumName('MAV_CMD', cmd)

/** COMMAND_LONG / COMMAND_INT microservice with ACK tracking, retries and IN_PROGRESS handling. */
export class CommandManager {
  private chains = new Map<number, Promise<unknown>>()
  constructor(private v: Vehicle) {}

  /** Send a command and wait for its COMMAND_ACK. Resolves with ok=false on rejection (does not throw). */
  send(cmd: number, params: number[] = [], opts: CommandOptions = {}): Promise<CommandResult> {
    if (opts.immediate) return this.sendNow(cmd, params, opts)
    const prev = this.chains.get(cmd) ?? Promise.resolve()
    const run = prev.catch(() => {}).then(() => this.sendNow(cmd, params, opts))
    this.chains.set(cmd, run)
    run.finally(() => { if (this.chains.get(cmd) === run) this.chains.delete(cmd) }).catch(() => {})
    return run
  }

  /** a queued send for this command id is waiting to go out or for its ACK (the entry is removed when the chain settles) */
  busy(cmd: number) { return this.chains.has(cmd) }

  /** Like send() but throws CommandError if not accepted. */
  async run(cmd: number, params: number[] = [], opts: CommandOptions = {}): Promise<CommandResult> {
    const r = await this.send(cmd, params, opts)
    if (!r.ok) throw new CommandError(r)
    return r
  }

  requestMessage(msgId: number, ...extra: number[]) {
    return this.run(E.MAV_CMD.REQUEST_MESSAGE, [msgId, ...extra], { retries: 2 })
  }

  private sendNow(cmd: number, params: number[], opts: CommandOptions): Promise<CommandResult> {
    const p = [...params]
    while (p.length < 7) p.push(0)
    const v = this.v
    const timeout = opts.timeoutMs ?? 1500
    const retries = opts.retries ?? 3
    const targetComp = opts.targetComp ?? v.compid
    const commandName = cmdName(cmd)
    const maxWait = opts.maxWaitMs ?? 600_000
    const stall = opts.stallMs ?? 15_000
    const t0 = Date.now()
    let attempt = 0
    let sentOn = v.conn

    const transmit = () => {
      sentOn = v.conn
      if (opts.int) {
        v.conn.send('COMMAND_INT', {
          target_system: v.sysid, target_component: targetComp,
          frame: opts.frame ?? E.MAV_FRAME.GLOBAL_RELATIVE_ALT_INT, command: cmd, current: 0, autocontinue: 0,
          param1: p[0], param2: p[1], param3: p[2], param4: p[3],
          x: Math.round(p[4]), y: Math.round(p[5]), z: p[6],
        })
      } else {
        v.conn.send('COMMAND_LONG', {
          target_system: v.sysid, target_component: targetComp, command: cmd, confirmation: Math.min(attempt, 255),
          param1: p[0], param2: p[1], param3: p[2], param4: p[3], param5: p[4], param6: p[5], param7: p[6],
        })
      }
    }

    if (opts.noAck) {
      transmit()
      return Promise.resolve({ ok: true, result: 0, resultName: 'SENT', command: cmd, commandName })
    }

    return new Promise<CommandResult>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>
      let inProgress = false
      let heard = 0
      const fail = (resultName: string) => done({ ok: false, result: -1, resultName, command: cmd, commandName })
      const done = (r: CommandResult | Error) => {
        clearTimeout(timer)
        off()
        opts.signal?.removeEventListener('abort', onAbort)
        if (r instanceof Error) reject(r)
        else resolve(r)
      }
      const arm = (ms: number) => {
        clearTimeout(timer)
        timer = setTimeout(() => {
          if (inProgress) { // long-running command: keep waiting while the vehicle is alive, up to the hard cap
            const now = Date.now()
            if (now - t0 >= maxWait) fail('TIMEOUT (still in progress)')
            else if (now - Math.max(heard, v.state.lastHeartbeat) >= stall) fail('NO RESPONSE (link lost while in progress)')
            else arm(ms)
            return
          }
          if (attempt < retries) { attempt++; transmit(); arm(ms) }
          else fail('NO RESPONSE (timeout)')
        }, ms)
      }
      const off = v.onMsg('COMMAND_ACK', (pkt: MavPacket) => {
        const a = pkt.msg
        // redundant links: a lagging link may still deliver an earlier send's ACK, so take ACKs from the primary link, or from the
        // link the last send went out on (the autopilot answers there, e.g. a calibration that outlasted a link switch)
        if (a.command !== cmd || (v.rxLink !== v.conn && v.rxLink !== sentOn)) return
        if (a.target_system && a.target_system !== v.conn.encoder.sysid) return
        if (a.result === E.MAV_RESULT.IN_PROGRESS) {
          inProgress = true
          heard = Date.now()
          if (a.progress !== undefined && a.progress !== 255) opts.onProgress?.(a.progress)
          arm(Math.min(timeout * 4, stall))
          return
        }
        done({
          ok: a.result === E.MAV_RESULT.ACCEPTED,
          result: a.result,
          resultName: registry.enumName('MAV_RESULT', a.result),
          command: cmd,
          commandName,
          resultParam2: a.result_param2,
        })
      })
      const onAbort = () => {
        if (inProgress) v.conn.send('COMMAND_CANCEL', { target_system: v.sysid, target_component: targetComp, command: cmd })
        done(new Error('Cancelled'))
      }
      if (opts.signal?.aborted) { done(new Error('Cancelled')); return }
      opts.signal?.addEventListener('abort', onAbort)
      try { transmit() } catch (e) { done(e as Error); return }
      arm(timeout)
    })
  }
}
