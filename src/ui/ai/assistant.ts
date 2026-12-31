// Skynox AI: local, offline-capable assistant that operates the GCS through the Command Bus.
import { create } from 'zustand'
import { bus } from '../state/commands'
import { gcs, useApp } from '../state/app'
import { useSettings } from '../state/settings'
import { db, webHttp } from '../platform/bridge'
import { parseIntent, PREARM_HELP, type Intent } from './intents'
import type { CommandDef } from '../../core/commandBus'
import { paramMeta } from '../services/paramMeta'

export interface AiMsg { id: number; role: 'user' | 'assistant' | 'system' | 'tool'; content: string; time: number; tool?: string; ok?: boolean }
interface AiStore { messages: AiMsg[]; busy: boolean; listening: boolean; speaking: boolean; llm: 'unknown' | 'ready' | 'offline'; llmDetail: string; partial: string }
export const useAi = create<AiStore>(() => ({ messages: [], busy: false, listening: false, speaking: false, llm: 'unknown', llmDetail: '', partial: '' }))
let mid = 1
const push = (m: Omit<AiMsg, 'id' | 'time'>) => useAi.setState((s) => ({ messages: [...s.messages.slice(-200), { ...m, id: mid++, time: Date.now() }] }))

// ------------------------------ memory ------------------------------
export async function memories(): Promise<string[]> { return ((await db.get<string[]>('ai', 'memory')) ?? []) }
export async function remember(note: string) { const m = await memories(); await db.set('ai', 'memory', [...m, note].slice(-50)) }
export async function forgetAll() { await db.set('ai', 'memory', []) }

// ------------------------------ speech out ------------------------------
let audio: HTMLAudioElement | null = null
export async function speak(text: string) {
  const s = useSettings.getState().ai
  if (!s.tts || !text) return
  const clean = text.replace(/[`*_#>]/g, '').replace(/\n+/g, '. ').slice(0, 600)
  useAi.setState({ speaking: true })
  try {
    if ('speechSynthesis' in window) {
      await new Promise<void>((res) => {
        const u = new SpeechSynthesisUtterance(clean)
        u.rate = 1.05
        u.onend = () => res(); u.onerror = () => res()
        speechSynthesis.cancel(); speechSynthesis.speak(u)
      })
    }
  } finally { useAi.setState({ speaking: false }) }
}
export function stopSpeaking() { audio?.pause(); if ('speechSynthesis' in window) speechSynthesis.cancel(); useAi.setState({ speaking: false }) }

// ------------------------------ speech in (Web Speech API) ------------------------------
let speechRec: any = null
let lastTranscript = ''
export async function startPushToTalk() {
  if (speechRec) return
  stopSpeaking()
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
  if (!SR) {
    push({ role: 'system', content: 'Voice recognition is not supported in this browser. Type your command below, or use Chrome/Edge over HTTPS.' })
    return
  }
  try {
    const r = new SR()
    const lang = useSettings.getState().ai.lang
    r.lang = !lang || lang === 'auto' ? (navigator.language || 'en-US') : lang
    r.interimResults = true
    r.continuous = true
    lastTranscript = ''
    r.onresult = (e: any) => {
      let full = ''
      for (let i = 0; i < e.results.length; i++) full += e.results[i][0].transcript
      lastTranscript = full.trim()
      useAi.setState({ partial: lastTranscript })
    }
    r.onerror = (e: any) => {
      if (e.error !== 'no-speech' && e.error !== 'aborted') push({ role: 'system', content: `Voice input error: ${e.error}` })
    }
    r.onend = () => {
      if (speechRec === r) { speechRec = null; useAi.setState({ listening: false }) }
    }
    speechRec = r
    r.start()
    useAi.setState({ listening: true, partial: '' })
  } catch (e) {
    speechRec = null
    useAi.setState({ listening: false })
    push({ role: 'system', content: `Microphone unavailable: ${(e as Error).message}` })
  }
}
export async function stopPushToTalk() {
  const r = speechRec
  if (!r) return
  speechRec = null
  const text = lastTranscript
  lastTranscript = ''
  try { r.stop() } catch { /* ignore */ }
  useAi.setState({ listening: false, partial: '' })
  if (text) {
    useApp.getState().open('ai')
    await ask(text, true)
  }
}

// ------------------------------ LLM ------------------------------
interface ChatMsg { role: string; content: string; tool_calls?: any[]; tool_call_id?: string; name?: string }

function vehicleSummary() {
  const v = gcs.active
  if (!v) return 'No vehicle connected.'
  const s = v.state
  const b = s.battery[0]
  return `Connected: ${s.firmware} ${s.vclass} (sysid ${s.sysid}${s.version ? `, firmware ${s.version.versionString}` : ''}). Mode ${s.mode}, ${s.armed ? 'ARMED (in flight rules apply)' : 'disarmed'}. ` +
    `GPS fix ${s.gps.fix} with ${s.gps.sats} sats. Battery ${b ? `${b.voltage.toFixed(1)} V ${b.remaining}%` : 'unknown'}. Alt ${Number.isFinite(s.pos.relAlt) ? s.pos.relAlt.toFixed(1) : '?'} m. ` +
    `Pre-arm ${s.prearm.ok ? 'OK' : 'not ready: ' + (s.prearm.messages.slice(0, 3).join('; ') || 'unknown')}.`
}

function pickTools(query: string): CommandDef[] {
  const perms = useSettings.getState().ai.permissions
  const allowed = bus.list().filter((d) => (d.category === 'read' || d.category === 'ui' ? perms.read : d.category === 'edit' ? perms.edit : perms.control))
  const words = query.toLowerCase().split(/\W+/).filter((w) => w.length > 2)
  const core = new Set(['vehicle.status', 'vehicle.setMode', 'vehicle.rtl', 'vehicle.land', 'vehicle.pause', 'ui.openTab', 'ui.openPanel', 'params.get', 'params.set', 'vehicle.messages'])
  const score = (d: CommandDef) => {
    const hay = `${d.id} ${d.title} ${d.description} ${(d.keywords ?? []).join(' ')}`.toLowerCase()
    return words.reduce((a, w) => a + (hay.includes(w) ? 1 : 0), 0) + (core.has(d.id) ? 0.5 : 0)
  }
  return allowed.map((d) => ({ d, s: score(d) })).sort((a, b) => b.s - a.s).slice(0, 28).map((x) => x.d)
}

async function llmChat(messages: ChatMsg[], tools: CommandDef[]): Promise<ChatMsg> {
  const s = useSettings.getState().ai
  const cloud = s.cloud.enabled && s.cloud.url
  const schemas = bus.toolSchemas((d) => tools.includes(d))
  if (!cloud && s.provider === 'ollama') {
    const r = await webHttp(`${s.endpoint}/api/chat`, { method: 'POST', body: JSON.stringify({ model: s.model, messages, tools: schemas, stream: false, options: { temperature: 0.2, num_ctx: 8192 } }) })
    if (!r.ok) throw new Error(`Ollama: ${r.status} ${r.text.slice(0, 200)}`)
    const j = JSON.parse(r.text)
    return j.message
  }
  const url = cloud ? s.cloud.url : `${s.endpoint}/v1/chat/completions`
  const headers: Record<string, string> = cloud && s.cloud.key ? { Authorization: `Bearer ${s.cloud.key}` } : {}
  const r = await webHttp(url.endsWith('/chat/completions') ? url : `${url.replace(/\/$/, '')}/v1/chat/completions`, { method: 'POST', headers, body: JSON.stringify({ model: cloud ? s.cloud.model : s.model, messages, tools: schemas, temperature: 0.2 }) })
  if (!r.ok) throw new Error(`LLM: ${r.status} ${r.text.slice(0, 200)}`)
  const j = JSON.parse(r.text)
  const m = j.choices[0].message
  return { role: 'assistant', content: m.content ?? '', tool_calls: m.tool_calls }
}

export async function checkLlm(): Promise<boolean> {
  const s = useSettings.getState().ai
  try {
    if (s.cloud.enabled && s.cloud.url) { useAi.setState({ llm: 'ready', llmDetail: `Cloud: ${s.cloud.model}` }); return true }
    if (s.provider === 'ollama') {
      const r = await webHttp(`${s.endpoint}/api/tags`, {})
      if (!r.ok) { useAi.setState({ llm: 'offline', llmDetail: `Ollama unreachable (${r.status})` }); return false }
      const models: string[] = JSON.parse(r.text).models?.map((m: any) => m.name) ?? []
      const exact = models.find((m) => m === s.model || m === `${s.model}:latest`)
      if (!exact) {
        const chat = models.filter((m) => !/embed|nomic|bge|minilm/i.test(m))
        const family = s.model.split(':')[0]
        const pick = chat.find((m) => m.split(':')[0] === family) ?? chat.find((m) => /qwen|llama|mistral|gemma|phi/i.test(m)) ?? chat[0]
        if (!pick) { useAi.setState({ llm: 'offline', llmDetail: `No chat model installed in Ollama` }); return false }
        useSettings.getState().setPath('ai.model', pick)
        useAi.setState({ llm: 'ready', llmDetail: `ollama · ${pick} (auto-selected)` })
        return true
      }
    }
    useAi.setState({ llm: 'ready', llmDetail: `${s.provider} · ${s.model}` })
    return true
  } catch (e) { useAi.setState({ llm: 'offline', llmDetail: 'Using built-in offline commands (configure a CORS-enabled LLM endpoint to enable chat).' }); return false }
}

async function runIntent(i: Intent): Promise<{ ok: boolean; text: string }> {
  const d = bus.get(i.command)
  if (!d) return { ok: false, text: `I don't have a "${i.command}" command.` }
  try {
    const r = await bus.run(i.command, i.args ?? {}, { actor: 'ai' })
    const txt = typeof r === 'string' ? r : r === undefined ? 'Done.' : JSON.stringify(r).slice(0, 1200)
    return { ok: true, text: txt }
  } catch (e) { return { ok: false, text: (e as Error).message } }
}

async function special(kind: string): Promise<string | null> {
  if (kind === 'why-not-arming') {
    const v = gcs.active
    if (!v) return 'No vehicle is connected, so I cannot read its pre-arm status. Connect first (top-left link indicator).'
    const s = v.state
    if (s.armed) return 'The vehicle is already armed.'
    if (s.prearm.ok && !s.prearm.messages.length) return 'Pre-arm checks are currently passing. If arming still fails, check that the flight mode is armable, the throttle is low, and the safety switch is pressed.'
    const msgs = s.prearm.messages.length ? s.prearm.messages : s.statustext.filter((m) => /arm/i.test(m.text)).slice(-5).map((m) => m.text)
    if (!msgs.length) return 'The vehicle reports it is not ready to arm but has not sent a reason yet. Try arming once — the autopilot will then report the failing check.'
    const lines = msgs.slice(0, 5).map((m) => {
      const help = PREARM_HELP.find(([re]) => re.test(m))?.[1]
      return `• "${m}"${help ? ` — ${help}` : ''}`
    })
    const bad = v.sensorsUnhealthy
    return `The vehicle won't arm because:\n${lines.join('\n')}${bad.length ? `\nUnhealthy sensors: ${bad.join(', ')}.` : ''}`
  }
  if (kind.startsWith('explain:')) {
    const name = kind.slice(8)
    const v = gcs.active
    const meta = await paramMeta(name, v?.vclass)
    const cur = v?.params.get(name)
    if (!meta && cur === undefined) return `I couldn't find parameter ${name}${v ? ' on this vehicle' : ''}.`
    let txt = `**${name}**${meta?.DisplayName ? ` — ${meta.DisplayName}` : ''}\n${meta?.Description ?? 'No description available offline.'}`
    if (meta?.Units) txt += `\nUnits: ${meta.Units}`
    if (meta?.Range) txt += `\nRange: ${meta.Range.low} … ${meta.Range.high}`
    if (meta?.Values) txt += `\nValues: ${Object.entries(meta.Values).slice(0, 12).map(([k, l]) => `${k}=${l}`).join(', ')}`
    if (cur !== undefined) txt += `\nCurrent value: ${cur}${meta?.Values?.[String(cur)] ? ` (${meta.Values[String(cur)]})` : ''}`
    return txt
  }
  return null
}

const SYSTEM = `You are Skynox AI, the assistant built into Skynox GCS (a ground control station for drones, planes, rovers, boats and submarines).
You operate the GCS ONLY by calling the provided tools (the same commands as the GCS buttons). Rules:
- Say briefly what you are about to do before doing it. Keep answers short and practical.
- Never disable a safety feature silently. Risky actions are confirmed by the user automatically by the GCS.
- If the user asks something you can answer from vehicle status, call vehicle.status first.
- Parameter names are case-sensitive uppercase. Prefer read tools before writing.
- If a tool fails, explain the failure in plain language and suggest the fix.`

/** Main entry: text (typed or transcribed) → actions + reply. */
export async function ask(text: string, spoken = false) {
  const t = text.trim()
  if (!t) return
  push({ role: 'user', content: t })
  useAi.setState({ busy: true })
  let reply = ''
  try {
    const m = parseIntent(t)
    if (m) {
      const parts: string[] = []
      if (m.special && !m.intents.length) { const sp = await special(m.special); if (sp) parts.push(sp) }
      for (const i of m.intents) {
        const d = bus.get(i.command)
        if (d) push({ role: 'assistant', content: `→ ${d.describe ? d.describe(i.args ?? {}, bus.ctx('ai')) : d.title}` })
        const r = await runIntent(i)
        push({ role: 'tool', tool: d?.title ?? i.command, content: r.text, ok: r.ok })
        parts.push(r.ok ? summarize(i.command, r.text) : `I couldn't do that: ${r.text}`)
      }
      if (m.special === 'analyze-after') { const r = await runIntent({ command: 'logs.analyzeLatest' }); parts.push(r.text) }
      reply = parts.filter(Boolean).join('\n')
    } else if (await checkLlm()) {
      reply = await agent(t)
    } else {
      reply = `I understood: "${t}", but the local language model is not available (${useAi.getState().llmDetail}). I can still do direct commands like "arm", "switch to Loiter", "return home", "calibrate compass", "set battery failsafe to RTL at 20 percent", "why is my drone not arming?", "explain ATC_RAT_RLL_P", "download my last log". Install a model in Settings → Skynox AI for open-ended requests.`
    }
  } catch (e) {
    reply = `Something went wrong: ${(e as Error).message}`
  } finally { useAi.setState({ busy: false }) }
  if (reply) {
    push({ role: 'assistant', content: reply })
    if (spoken || useSettings.getState().ai.tts) speak(reply)
  }
}

function summarize(cmd: string, result: string): string {
  if (cmd === 'vehicle.status') {
    try {
      const s = JSON.parse(result)
      return `${s.vehicle} in ${s.mode}, ${s.armed ? 'armed' : 'disarmed'}. Battery ${s.battery ? `${s.battery.voltage} V (${s.battery.remaining}%)` : 'unknown'}. GPS ${s.gps.sats} satellites. Altitude ${s.altitudeRel} m${s.distanceHome !== null ? `, ${s.distanceHome} m from home` : ''}. ${s.prearmOk ? 'Ready to arm.' : s.prearmMessages?.length ? 'Not ready: ' + s.prearmMessages[0] : ''}`
    } catch { return result }
  }
  return result === 'Done.' || result === 'undefined' ? 'Done.' : result
}

async function agent(userText: string): Promise<string> {
  const mem = await memories()
  const messages: ChatMsg[] = [
    { role: 'system', content: `${SYSTEM}\n\nCurrent state: ${vehicleSummary()}${mem.length ? `\nUser notes: ${mem.join(' | ')}` : ''}` },
    ...useAi.getState().messages.filter((m) => m.role === 'user' || (m.role === 'assistant' && !m.content.startsWith('→'))).slice(-8, -1).map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: userText },
  ]
  const tools = pickTools(userText)
  for (let step = 0; step < 6; step++) {
    const res = await llmChat(messages, tools)
    const calls = res.tool_calls ?? []
    if (!calls.length) return res.content?.trim() || 'Done.'
    messages.push({ role: 'assistant', content: res.content ?? '', tool_calls: calls })
    for (const c of calls) {
      const name = String(c.function?.name ?? '').replace(/__/g, '.')
      let args: any = c.function?.arguments ?? {}
      if (typeof args === 'string') { try { args = JSON.parse(args) } catch { args = {} } }
      const d = bus.get(name)
      if (res.content) push({ role: 'assistant', content: res.content })
      push({ role: 'assistant', content: `→ ${d ? (d.describe ? d.describe(args, bus.ctx('ai')) : d.title) : name}` })
      const r = d ? await runIntent({ command: name, args }) : { ok: false, text: `Unknown tool ${name}` }
      push({ role: 'tool', tool: d?.title ?? name, content: r.text, ok: r.ok })
      messages.push({ role: 'tool', content: r.text.slice(0, 3000), tool_call_id: c.id, name: c.function?.name })
    }
  }
  return 'I stopped after several steps; tell me what to do next.'
}

// AI-specific commands
bus.registerAll([
  { id: 'ai.remember', title: 'Remember a note', description: 'Store a note about the user, their vehicles or preferences (local, deletable).', category: 'edit', risk: 'safe',
    args: { note: { type: 'string', description: 'note', required: true } }, run: async (a) => { await remember(a.note); return 'Noted.' } },
  { id: 'ai.forget', title: 'Forget all notes', description: 'Delete all Skynox AI memory notes.', category: 'edit', risk: 'normal', run: async () => { await forgetAll(); return 'Memory cleared.' } },
])
