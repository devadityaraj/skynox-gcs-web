import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Sparkles, X, Mic, Send, Power, Volume2, VolumeX, Settings2, ListChecks, MessageSquare, Trash2, Brain, CheckCircle2, XCircle } from 'lucide-react'
import { useAi, ask, startPushToTalk, stopPushToTalk, checkLlm, stopSpeaking, memories, forgetAll } from './assistant'
import { useApp, toast } from '../state/app'
import { useSettings } from '../state/settings'
import { Button, Select, Toggle, Tabs, Empty, cls } from '../components/ui'
import { db, webHttp } from '../platform/bridge'
import { keyLabel } from './pushToTalkKey'
import './ai.css'

type Tab = 'chat' | 'log' | 'setup'
const SUGGEST = ['Status', 'Why won\'t it arm?', 'Take off to 20 m', 'Return home', 'Set battery failsafe to RTL at 10.5 V', 'Analyze my latest flight log', 'Is this flight controller genuine?', 'Create a survey over the current map view', 'Open calibration']

function Chat() {
  const { messages, busy, listening, partial, speaking } = useAi()
  const enabled = useSettings((s) => s.ai.enabled)
  const [text, setText] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' }) }, [messages.length, partial])
  const send = (t = text) => { if (!t.trim()) return; ask(t.trim()); setText('') }
  return (
    <div className="col grow" style={{ minHeight: 0, gap: 8 }}>
      <div ref={box} className="ai-msgs">
        {!messages.length && (
          <div className="col" style={{ gap: 8, padding: 8 }}>
            <div className="dim small">Ask in plain language — voice or text. Skynox AI uses the same commands as the buttons, always shows what it will do, and asks before anything risky.</div>
            <div className="row wrap" style={{ gap: 6 }}>{SUGGEST.map((s) => <button key={s} className="badge" style={{ cursor: 'pointer' }} onClick={() => send(s)}>{s}</button>)}</div>
          </div>
        )}
        {messages.map((m) => (
          <motion.div key={m.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cls('ai-msg', m.role)}>
            {m.role === 'tool' ? <div className="row tiny">{m.ok ? <CheckCircle2 size={12} className="ok" style={{ flex: 'none' }} aria-label="succeeded" /> : <XCircle size={12} className="crit" style={{ flex: 'none' }} aria-label="failed" />}<span className="mono">{m.tool}</span><span className="dim">{m.content.slice(0, 200)}</span></div> : <div style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div>}
          </motion.div>
        ))}
        {partial && <div className="ai-msg user dim">{partial}…</div>}
        {busy && <div className="ai-msg assistant"><span className="ai-dots"><i /><i /><i /></span></div>}
      </div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); send() }}>
        <button type="button" className={cls('btn icon ai-mic', listening && 'on')} aria-label={listening ? 'Listening — release to send' : 'Hold to talk'} disabled={!enabled} data-tip="Hold to talk (or hold Space in the main view)"
          onPointerDown={() => startPushToTalk()} onPointerUp={() => stopPushToTalk()} onPointerLeave={() => listening && stopPushToTalk()}><Mic size={16} /></button>
        <input className="input grow" disabled={!enabled} placeholder={enabled ? 'Ask Skynox AI…' : 'Skynox AI is off'} value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" variant="primary" iconOnly icon={<Send size={15} />} tip="Send" disabled={!enabled || !text.trim()} />
        {speaking && <Button type="button" iconOnly icon={<VolumeX size={15} />} onClick={stopSpeaking} tip="Stop speaking" />}
      </form>
    </div>
  )
}

function ActionLog() {
  const [rows, setRows] = useState<any[]>([])
  useEffect(() => { db.events('ai-action', 300).then(setRows) }, [])
  return (
    <div className="col grow" style={{ overflow: 'auto', minHeight: 0 }}>
      <div className="t-small">Every action Skynox AI took (or tried), with arguments and result — stored locally.</div>
      {!rows.length && <Empty icon={<ListChecks size={30} />} title="No AI actions yet">Commands the assistant runs appear here (stored locally in IndexedDB).</Empty>}
      {rows.map((r, i) => (
        <div key={i} className="row small" style={{ padding: '6px 0', borderBottom: '1px solid var(--border)', alignItems: 'flex-start' }}>
          {r.data?.ok ? <CheckCircle2 size={14} className="ok" style={{ flex: 'none' }} aria-label="succeeded" /> : <XCircle size={14} className="crit" style={{ flex: 'none' }} aria-label="failed" />}
          <div className="grow"><b>{r.data?.title ?? r.data?.command}</b> <span className="mono tiny dim">{JSON.stringify(r.data?.args ?? {}).slice(0, 80)}</span>{r.data?.error && <div className="tiny crit">{r.data.error}</div>}</div>
          <span className="tiny faint">{new Date(r.t).toLocaleTimeString()}</span>
        </div>
      ))}
    </div>
  )
}

function Setup() {
  const ai = useSettings((s) => s.ai)
  const set = (p: Partial<typeof ai>) => useSettings.getState().set({ ai: { ...ai, ...p } })
  const { llm, llmDetail } = useAi()
  const [models, setModels] = useState<string[]>([])
  const [mem, setMem] = useState<string[]>([])
  const refresh = async () => {
    await checkLlm()
    if (ai.provider === 'ollama') { const r = await webHttp(`${ai.endpoint}/api/tags`, {}).catch(() => null); try { setModels((JSON.parse(r?.text ?? '{}').models ?? []).map((m: any) => m.name)) } catch { setModels([]) } }
    setMem(await memories())
  }
  useEffect(() => { refresh() }, [ai.provider, ai.endpoint])
  return (
    <div className="col grow" style={{ overflow: 'auto', minHeight: 0, gap: 10 }}>
      <div className="card col">
        <div className="t-card">Brain (LLM)</div>
        <div className="row"><span className={cls('badge', llm === 'ready' ? 'ok' : llm === 'offline' ? 'warn' : '')}>{llm === 'ready' ? 'ready' : llm === 'offline' ? 'offline — using built-in commands' : 'checking'}</span><span className="tiny dim ellipsis">{llmDetail}</span></div>
        <Select value={ai.provider} onChange={(p) => set({ provider: p })} options={[{ value: 'ollama', label: 'Ollama (local, recommended)' }, { value: 'llamacpp', label: 'llama.cpp server (local)' }, { value: 'openai', label: 'OpenAI-compatible endpoint' }]} />
        <input className="input sm" value={ai.endpoint} onChange={(e) => set({ endpoint: e.target.value })} />
        {ai.provider === 'ollama' && <div className="row wrap"><Select value={ai.model} onChange={(m) => set({ model: m })} options={[...new Set([ai.model, ...models])]} /></div>}
        {ai.provider !== 'ollama' && <input className="input sm" value={ai.model} onChange={(e) => set({ model: e.target.value })} placeholder="model name" />}
        <div className="tiny dim">Without an LLM, Skynox AI still understands common commands (arm, takeoff, RTL, failsafe, logs, calibration…) offline. For local Ollama in the browser, enable CORS via <span className="mono">OLLAMA_ORIGINS</span>.</div>
      </div>
      <div className="card col">
        <div className="t-card">Voice</div>
        <div className="dim small">Uses your browser's built-in Speech Recognition (Chrome / Edge) and Speech Synthesis.</div>
        <Select value={ai.lang} onChange={(l) => set({ lang: l })} options={[{ value: 'auto', label: 'Language: auto-detect' }, ...[['en', 'English'], ['hi', 'Hindi'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'], ['ar', 'Arabic'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ru', 'Russian'], ['ta', 'Tamil'], ['te', 'Telugu'], ['bn', 'Bengali'], ['mr', 'Marathi']].map(([v, l]) => ({ value: v, label: l }))]} />
        <Toggle on={ai.tts} onChange={(t) => set({ tts: t })} label="Speak replies" />
        <div className="row wrap" style={{ gap: 8 }}>
          <Toggle on={!!ai.pttKey} onChange={(t) => set({ pttKey: t ? 'KeyS' : '' })} label="Hold a key to talk" />
          {!!ai.pttKey && <Button size="sm" onClick={() => {
            toast('info', 'Push-to-talk key', 'Press the key you want to hold for talking…')
            const pick = (e: KeyboardEvent) => { e.preventDefault(); if (e.code !== 'Escape') set({ pttKey: e.code }); window.removeEventListener('keydown', pick, true) }
            window.addEventListener('keydown', pick, true)
          }}>Key: {keyLabel(ai.pttKey)} — change</Button>}
          <span className="tiny dim">Hold to record, release to send. Ignored while typing in a text box.</span>
        </div>
      </div>
      <div className="card col">
        <div className="t-card">Permissions</div>
        <Toggle on={ai.permissions.read} onChange={(x) => set({ permissions: { ...ai.permissions, read: x } })} label="Read vehicle data & open screens" />
        <Toggle on={ai.permissions.edit} onChange={(x) => set({ permissions: { ...ai.permissions, edit: x } })} label="Change settings & parameters (always confirmed)" />
        <Toggle on={ai.permissions.control} onChange={(x) => set({ permissions: { ...ai.permissions, control: x } })} label="Control the vehicle (arm, takeoff, modes — confirmed)" />
        <div className="tiny dim">Safety rules that cannot be turned off: risky actions always need your confirmation, motor kill / force disarm need hold-to-confirm, in-flight the AI can only use flight-safe commands.</div>
      </div>
      <div className="card col">
        <div className="row"><Brain size={14} aria-hidden /><span className="t-card grow">Memory</span><Button size="xs" variant="ghost" icon={<Trash2 size={11} />} disabled={!mem.length} onClick={async () => { await forgetAll(); setMem([]) }}>Forget all</Button></div>
        {mem.length ? mem.map((m, i) => <div key={i} className="tiny">• {m}</div>) : <div className="tiny dim">Say "remember that …" to store preferences locally.</div>}
      </div>
    </div>
  )
}

export default function AiPanel() {
  const enabled = useSettings((s) => s.ai.enabled)
  const tts = useSettings((s) => s.ai.tts)
  const [tab, setTab] = useState<Tab>('chat')
  const close = () => useApp.getState().open('ai', false)
  useEffect(() => { checkLlm() }, [])
  return (
    <motion.aside className="ai-panel glass" initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }}>
      <div className="row" style={{ padding: '12px', borderBottom: '1px solid var(--border)' }}>
        <div className={cls('ai-orb', enabled && 'on')} aria-hidden><Sparkles size={16} /></div>
        <span className="t-section grow">Skynox AI</span>{!enabled && <span className="badge warn">off</span>}
        <Button size="sm" iconOnly variant="ghost" icon={tts ? <Volume2 size={15} /> : <VolumeX size={15} />} tip={tts ? 'Voice replies on' : 'Voice replies off'} onClick={() => useSettings.getState().setPath('ai.tts', !tts)} />
        <Button size="sm" iconOnly variant={enabled ? 'ghost' : 'danger'} icon={<Power size={15} />} tip={enabled ? 'Turn AI off (stops listening & actions)' : 'Turn AI on'} onClick={() => { useSettings.getState().setPath('ai.enabled', !enabled); if (enabled) { stopSpeaking(); toast('info', 'Skynox AI is off', 'It will not listen or act until turned on.') } }} />
        <Button size="sm" iconOnly variant="ghost" icon={<X size={16} />} aria-label="Close Skynox AI" tip="Close" tipPos="left" onClick={close} />
      </div>
      <div style={{ padding: '4px 12px 8px' }}>
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'chat', label: <><MessageSquare size={13} />Chat</> }, { id: 'log', label: <><ListChecks size={13} />Action log</> }, { id: 'setup', label: <><Settings2 size={13} />Setup</> }]} />
      </div>
      <div className="col grow" style={{ padding: '0 12px 12px', minHeight: 0 }}>
        {!enabled && tab === 'chat' && <div className="card row small warn" style={{ borderColor: 'var(--warn)' }}><Power size={14} aria-hidden />Skynox AI is off. Turn it on with the power button.</div>}
        {tab === 'chat' && <Chat />}
        {tab === 'log' && <ActionLog />}
        {tab === 'setup' && <Setup />}
      </div>
    </motion.aside>
  )
}
