// Command Bus: every action in Skynox GCS is a typed command. UI buttons, the command palette,
// the REST API, plugins and Skynox AI all call the same commands, with the same safety gates.
import type { Gcs } from './Gcs'
import type { Vehicle } from './vehicle/Vehicle'
import { Emitter } from './util/emitter'

export type Risk = 'safe' | 'normal' | 'risky' | 'critical'
export type Category = 'read' | 'edit' | 'control' | 'ui'
export type Actor = 'user' | 'ai' | 'api' | 'plugin' | 'system'

export interface ArgSpec {
  type: 'number' | 'string' | 'boolean' | 'object' | 'array'
  description: string
  required?: boolean
  enum?: (string | number)[]
  min?: number
  max?: number
  default?: unknown
}

export interface CmdContext {
  gcs: Gcs
  vehicle: Vehicle | null
  actor: Actor
  signal?: AbortSignal
}

export interface CommandDef<A = any, R = any> {
  id: string
  title: string
  description: string
  category: Category
  risk: Risk
  args?: Record<string, ArgSpec>
  /** AI may run without a prompt while flying (RTL, Land, Loiter, Hold) */
  inFlightSafe?: boolean
  /** needs a connected vehicle */
  needsVehicle?: boolean
  /** emergency (motor kill): still allowed when the heartbeat is stale, as long as the vehicle exists */
  emergency?: boolean
  /** blocked while armed */
  disarmedOnly?: boolean
  keywords?: string[]
  /** returns a reason string when unavailable (shown as tooltip on disabled controls) */
  available?: (ctx: CmdContext) => true | string
  /** human-readable preview of what will happen (shown in confirmations and spoken by the AI) */
  describe?: (args: A, ctx: CmdContext) => string
  run: (args: A, ctx: CmdContext) => Promise<R>
  /** optional undo (e.g. parameter writes) */
  undo?: (args: A, result: R, ctx: CmdContext) => Promise<void>
}

export interface CmdRecord {
  id: number
  time: number
  command: string
  title: string
  actor: Actor
  args: unknown
  ok: boolean
  result?: unknown
  error?: string
  undoable: boolean
  undone?: boolean
}

export interface ConfirmRequest { title: string; message: string; risk: Risk; actor: Actor; typed?: string }

export interface BusPolicy {
  /** ask the user; resolve true to proceed */
  confirm: (req: ConfirmRequest) => Promise<boolean>
  /** AI permission matrix */
  aiAllowed: (cat: Category) => boolean
  aiEnabled: () => boolean
  /** team role lockout */
  role: () => 'admin' | 'pilot' | 'observer'
  /** "are you sure" gates for user-initiated risky commands */
  confirmUserRisky: () => boolean
}

export class CommandError extends Error {}

let recId = 1

export class CommandBus extends Emitter<{ run: CmdRecord; start: { command: string; actor: Actor; args: unknown } }> {
  private defs = new Map<string, CommandDef>()
  history: CmdRecord[] = []
  constructor(public gcs: Gcs, public policy: BusPolicy) { super() }

  register(def: CommandDef) { this.defs.set(def.id, def) }
  registerAll(defs: CommandDef[]) { defs.forEach((d) => this.register(d)) }
  get(id: string) { return this.defs.get(id) }
  list(): CommandDef[] { return [...this.defs.values()] }

  ctx(actor: Actor, signal?: AbortSignal): CmdContext { return { gcs: this.gcs, vehicle: this.gcs.active, actor, signal } }

  /** Why a command cannot run right now (or true). Used for disabled buttons with tooltips. */
  availability(id: string, actor: Actor = 'user'): true | string {
    const d = this.defs.get(id)
    if (!d) return `Unknown command ${id}`
    const ctx = this.ctx(actor)
    if (d.needsVehicle && !ctx.vehicle) return 'No vehicle connected'
    if (d.needsVehicle && ctx.vehicle && !ctx.vehicle.state.connected && !d.emergency) return 'Vehicle link lost'
    if (d.disarmedOnly && ctx.vehicle?.state.armed) return 'Not allowed while armed'
    if (this.policy.role() === 'observer' && d.category !== 'read' && d.category !== 'ui') return 'Observer role: commands are locked'
    return d.available ? d.available(ctx) : true
  }

  async run<R = any>(id: string, args: any = {}, opts: { actor?: Actor; confirmed?: boolean; signal?: AbortSignal } = {}): Promise<R> {
    const actor = opts.actor ?? 'user'
    const d = this.defs.get(id)
    if (!d) throw new CommandError(`Unknown command ${id}`)
    const ctx = this.ctx(actor, opts.signal)
    const avail = this.availability(id, actor)
    if (avail !== true) throw new CommandError(`${d.title}: ${avail}`)
    // fill defaults + validate
    const a: Record<string, any> = { ...args }
    for (const [k, s] of Object.entries(d.args ?? {})) {
      if (a[k] === undefined && s.default !== undefined) a[k] = s.default
      if (a[k] === undefined && s.required) throw new CommandError(`${d.title}: missing "${k}"`)
      if (a[k] !== undefined && s.type === 'number') {
        a[k] = Number(a[k])
        if (!Number.isFinite(a[k])) throw new CommandError(`${d.title}: "${k}" must be a number`)
        if (s.min !== undefined && a[k] < s.min) throw new CommandError(`${d.title}: "${k}" must be ≥ ${s.min}`)
        if (s.max !== undefined && a[k] > s.max) throw new CommandError(`${d.title}: "${k}" must be ≤ ${s.max}`)
      }
      if (a[k] !== undefined && s.enum && !s.enum.includes(a[k])) throw new CommandError(`${d.title}: "${k}" must be one of ${s.enum.join(', ')}`)
    }
    // AI permission matrix + safety rules (spec 8.4)
    if (actor === 'ai') {
      if (!this.policy.aiEnabled()) throw new CommandError('Skynox AI is switched off')
      if (!this.policy.aiAllowed(d.category)) throw new CommandError(`Skynox AI is not permitted to ${d.category === 'control' ? 'control the vehicle' : d.category === 'edit' ? 'edit settings' : 'do that'} (see AI permissions)`)
    }
    const flying = !!ctx.vehicle?.state.armed
    const needsConfirm = !opts.confirmed && (
      (actor === 'ai' && (d.risk === 'risky' || d.risk === 'critical') && !(flying && d.inFlightSafe)) ||
      (actor === 'ai' && d.category === 'control' && flying && !d.inFlightSafe) ||
      (actor !== 'ai' && d.risk === 'critical') ||
      (actor !== 'ai' && d.risk === 'risky' && this.policy.confirmUserRisky())
    )
    if (needsConfirm) {
      const message = d.describe ? d.describe(a, ctx) : d.description
      const ok = await this.policy.confirm({ title: d.title, message, risk: d.risk, actor })
      if (!ok) throw new CommandError(`${d.title}: cancelled by user`)
      const still = this.availability(id, actor) // state may have changed while the dialog was open (e.g. armed)
      if (still !== true) throw new CommandError(`${d.title}: ${still}`)
    }
    this.emit('start', { command: id, actor, args: a })
    const rec: CmdRecord = { id: recId++, time: Date.now(), command: id, title: d.title, actor, args: a, ok: false, undoable: !!d.undo }
    try {
      const result = await d.run(a, ctx)
      rec.ok = true
      rec.result = result
      return result as R
    } catch (e) {
      rec.error = (e as Error).message
      throw e
    } finally {
      this.history.push(rec)
      if (this.history.length > 2000) this.history.splice(0, this.history.length - 2000)
      this.emit('run', rec)
    }
  }

  async undo(recordId: number) {
    const rec = this.history.find((r) => r.id === recordId)
    if (!rec || !rec.ok || rec.undone) throw new CommandError('Nothing to undo')
    const d = this.defs.get(rec.command)
    if (!d?.undo) throw new CommandError(`${rec.title} cannot be undone`)
    await d.undo(rec.args, rec.result, this.ctx('user'))
    rec.undone = true
    this.emit('run', { ...rec, title: `Undo: ${rec.title}` })
  }

  /** JSON-schema tool definitions for LLM tool calling. */
  toolSchemas(filter: (d: CommandDef) => boolean = () => true) {
    return this.list().filter(filter).map((d) => ({
      type: 'function' as const,
      function: {
        name: d.id.replace(/\./g, '__'),
        description: `${d.title}. ${d.description}${d.risk === 'risky' || d.risk === 'critical' ? ' (requires user confirmation)' : ''}`,
        parameters: {
          type: 'object',
          properties: Object.fromEntries(Object.entries(d.args ?? {}).map(([k, s]) => [k, { type: s.type, description: s.description, ...(s.enum ? { enum: s.enum } : {}) }])),
          required: Object.entries(d.args ?? {}).filter(([, s]) => s.required).map(([k]) => k),
        },
      },
    }))
  }
}
