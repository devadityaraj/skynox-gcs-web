import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Battery, BatteryLow, BatteryWarning, ChevronDown } from 'lucide-react'
import { useV } from '../hooks/useVehicle'
import { bus } from '../state/commands'
import { toast } from '../state/app'
import { HoldButton, cls } from '../components/ui'
import { modeBadge } from './panelState'
import type { ModeDef } from '../../core/data/modes'
import type { FirmwareFamily } from '../../core/vehicle/types'

interface BattReadout {
  connected: boolean
  hasVolt: boolean
  voltage: number
  showPct: boolean
  pct: number | null
  tone: 'ok' | 'warn' | 'crit' | 'idle'
  tip: string
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

function computeBatt(
  fw: FirmwareFamily | undefined,
  voltage: number,
  remaining: number,
  cellCountReported: number,
  params: { get: (n: string) => number | undefined } | undefined,
): BattReadout {
  if (!fw) {
    return { connected: false, hasVolt: false, voltage: 0, showPct: false, pct: null, tone: 'idle', tip: 'No vehicle connected' }
  }
  const hasVolt = Number.isFinite(voltage) && voltage > 0.5
  const supportsPct = fw === 'ardupilot' || fw === 'px4'

  if (!supportsPct) {
    const fwLabel = fw === 'inav' ? 'INAV' : fw === 'betaflight' ? 'Betaflight' : fw === 'emuflight' ? 'EmuFlight' : fw === 'rotorflight' ? 'Rotorflight' : fw.toUpperCase()
    return {
      connected: true,
      hasVolt,
      voltage,
      showPct: false,
      pct: null,
      tone: hasVolt ? 'ok' : 'idle',
      tip: hasVolt ? `${voltage.toFixed(2)} V · Voltage only (${fwLabel})` : `No battery voltage reading (${fwLabel})`,
    }
  }

  let pct: number | null = null
  let critV = 0
  let fullV = 0
  let basis = ''

  if (hasVolt && params) {
    if (fw === 'ardupilot') {
      const pCrit = params.get('BATT_CRT_VOLT') ?? 0
      const pMax = params.get('MOT_BAT_VOLT_MAX') ?? 0
      if (pCrit > 0) {
        const cells = cellCountReported > 0 ? cellCountReported : Math.max(1, Math.round(pCrit / 3.4))
        critV = pCrit
        fullV = pMax > pCrit ? pMax : cells * 4.2
        if (fullV > critV) {
          pct = Math.round(clamp(((voltage - critV) / (fullV - critV)) * 100, 0, 100))
          basis = `From ${fullV.toFixed(1)} V full to ${critV.toFixed(1)} V critical`
        }
      }
    } else if (fw === 'px4') {
      const pCells = params.get('BAT1_N_CELLS') ?? 0
      const pEmpty = params.get('BAT1_V_EMPTY') ?? 0
      const pCharged = params.get('BAT1_V_CHARGED') ?? 0
      const pCritThr = params.get('BAT_CRIT_THR') ?? 0
      const cells = pCells > 0 ? Math.round(pCells) : cellCountReported > 0 ? cellCountReported : Math.max(1, Math.ceil(voltage / 4.35))
      const vEmpty = pEmpty > 0 ? pEmpty * cells : 0
      const vFull = pCharged > 0 ? pCharged * cells : cells * 4.2
      if (vEmpty > 0 && vFull > vEmpty) {
        critV = pCritThr > 0 && pCritThr < 1 ? vEmpty + (vFull - vEmpty) * pCritThr : vEmpty
        fullV = vFull
        if (fullV > critV) {
          pct = Math.round(clamp(((voltage - critV) / (fullV - critV)) * 100, 0, 100))
          basis = `From ${fullV.toFixed(1)} V full to ${critV.toFixed(1)} V critical`
        }
      }
    }
  }

  if (pct === null && hasVolt && remaining >= 0) {
    pct = Math.round(clamp(remaining, 0, 100))
    basis = 'FC reported remaining %'
  }

  let tone: BattReadout['tone'] = !hasVolt ? 'idle' : 'ok'
  if (hasVolt && pct !== null) {
    tone = pct <= 15 ? 'crit' : pct <= 30 ? 'warn' : 'ok'
  } else if (hasVolt && critV > 0 && voltage <= critV) {
    tone = 'crit'
  }

  const tip = !hasVolt
    ? 'No battery voltage reading'
    : pct !== null
      ? `${voltage.toFixed(2)} V · ${pct}%${basis ? `\n${basis}` : ''}`
      : `${voltage.toFixed(2)} V\n${fw === 'ardupilot' ? 'Set BATT_CRT_VOLT to calculate % to critical' : 'Set BAT1_V_EMPTY to calculate % to critical'}`

  return { connected: true, hasVolt, voltage, showPct: true, pct, tone, tip }
}

function BattIcon({ tone, size = 14 }: { tone: BattReadout['tone']; size?: number }) {
  if (tone === 'crit') return <BatteryLow size={size} />
  if (tone === 'warn') return <BatteryWarning size={size} />
  return <Battery size={size} />
}

export default function ModesPanel() {
  const info = useV(
    (s, v) => ({
      sysid: s.sysid,
      modes: v.modes,
      current: s.customMode,
      mode: s.mode,
      fw: s.firmware,
      gps: s.gps.fix >= 3,
      volt: s.battery[0]?.voltage ?? 0,
      rem: s.battery[0]?.remaining ?? -1,
      cells: s.battery[0]?.cells.length ?? 0,
      pCrt: v.params.get('BATT_CRT_VOLT'),
      pMax: v.params.get('MOT_BAT_VOLT_MAX'),
      pCells: v.params.get('BAT1_N_CELLS'),
      pEmpty: v.params.get('BAT1_V_EMPTY'),
      pCharged: v.params.get('BAT1_V_CHARGED'),
      pCritThr: v.params.get('BAT_CRIT_THR'),
      params: v.params,
    }),
    {
      hz: 2,
      eq: (a, b) =>
        a?.sysid === b?.sysid &&
        a?.current === b?.current &&
        a?.mode === b?.mode &&
        a?.modes === b?.modes &&
        a?.fw === b?.fw &&
        a?.gps === b?.gps &&
        a?.pCrt === b?.pCrt &&
        a?.pMax === b?.pMax &&
        a?.pCells === b?.pCells &&
        a?.pEmpty === b?.pEmpty &&
        a?.pCharged === b?.pCharged &&
        a?.pCritThr === b?.pCritThr &&
        Math.round((a?.volt ?? 0) * 100) === Math.round((b?.volt ?? 0) * 100) &&
        a?.rem === b?.rem &&
        a?.cells === b?.cells,
    },
  )

  const [menuOpen, setMenuOpen] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const [ackMode, setAckMode] = useState<{ sysid: number; name: string } | null>(null)
  const [menuPos, setMenuPos] = useState<{ top: number; right: number; maxH: number } | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  // Publish live panel height so .map-tools sits cleanly right below the modes card
  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const update = () => {
      const h = Math.round(el.getBoundingClientRect().height)
      document.documentElement.style.setProperty('--modes-h', `${h}px`)
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => {
      ro.disconnect()
      document.documentElement.style.removeProperty('--modes-h')
    }
  }, [])

  // Clear temporary acknowledged label once telemetry catches up or vehicle disconnects/switches
  useEffect(() => {
    if (!ackMode) return
    if (!info || info.sysid !== ackMode.sysid) { setAckMode(null); return }
    if (info.mode?.trim().toLowerCase() === ackMode.name.toLowerCase()) { setAckMode(null); return }
    const t = setTimeout(() => setAckMode(null), 3500)
    return () => clearTimeout(t)
  }, [ackMode, info?.sysid, info?.mode])

  // Close dropdown when losing vehicle modes
  useEffect(() => {
    if (!info?.modes.length) setMenuOpen(false)
  }, [info?.modes.length])

  // Position portalled dropdown directly under the mode pill, right-aligned to the panel edge
  useLayoutEffect(() => {
    if (!menuOpen || !triggerRef.current) return
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect()
      if (!r) return
      const below = window.innerHeight - r.bottom - 14
      const top = r.bottom + 6
      const right = Math.max(8, window.innerWidth - r.right)
      setMenuPos({ top, right, maxH: Math.max(160, Math.min(360, below)) })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [menuOpen])

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [menuOpen])

  const liveMode = modeBadge(info?.mode)
  const mode = ackMode && info && info.sysid === ackMode.sysid ? ackMode.name : liveMode
  const canSelect = !!info && info.modes.length > 0
  const batt = computeBatt(info?.fw, info?.volt ?? 0, info?.rem ?? -1, info?.cells ?? 0, info?.params)

  const change = async (m: ModeDef) => {
    if (!info || m.number === info.current || pending) return
    setPending(m.key)
    try {
      await bus.run('vehicle.setMode', { mode: m.key }, { confirmed: true })
      setAckMode({ sysid: info.sysid, name: m.name })
      setMenuOpen(false)
      toast('ok', `Mode ${m.name}`, 'Acknowledged by vehicle', 2000)
    } catch (e) {
      toast('crit', `Mode ${m.name} rejected`, (e as Error).message)
    } finally {
      setPending(null)
    }
  }

  const primaryModes = info ? info.modes.filter((m) => m.primary) : []
  const extraModes = info ? info.modes.filter((m) => !m.primary) : []

  const battLabel = !batt.hasVolt ? '—' : `${batt.voltage.toFixed(1)} V`
  const battPctText = batt.showPct && batt.pct !== null ? `${batt.pct}%` : null

  return (
    <div className="side right" role="region" aria-label="Flight modes">
      <div ref={wrapRef} className="modes-wrap">
        <div className="glass frosted panel modes-panel">
          <div className="mode-now" aria-live="polite">
            <div className="mode-now-text">
              <span className="label rail-hide">Current mode</span>
              <b>{mode}</b>
            </div>
            <button
              ref={triggerRef}
              type="button"
              className={cls('mode-drop-btn', menuOpen && 'open')}
              disabled={!canSelect || !!pending}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Select flight mode"
              data-tip={!info ? 'Connect a vehicle to change flight modes' : !canSelect ? 'This firmware does not report standard flight modes' : menuOpen ? 'Close modes' : 'Select flight mode (hold to switch)'}
              data-tip-pos="left"
              onClick={() => setMenuOpen((o) => !o)}
            >
              <ChevronDown size={15} className="mode-drop-chev" />
            </button>
          </div>

          <div className={cls('mode-batt', batt.tone)} data-tip={batt.tip} data-tip-pos="left">
            <div className="mode-batt-row">
              <span className="mode-batt-ico"><BattIcon tone={batt.tone} size={14} /></span>
              <span className="mode-batt-v mono">{battLabel}</span>
              {battPctText && <span className="mode-batt-pct mono">{battPctText}</span>}
            </div>
            {batt.showPct && batt.pct !== null && (
              <div className="mode-batt-bar" aria-hidden="true">
                <i style={{ width: `${batt.pct}%` }} />
              </div>
            )}
          </div>
        </div>
      </div>

      {menuOpen && canSelect && menuPos && createPortal(
        <div
          ref={menuRef}
          className="mode-dropdown"
          role="menu"
          aria-label="Flight modes"
          style={{ top: menuPos.top, right: menuPos.right, maxHeight: menuPos.maxH }}
        >
          <div className="mode-drop-hint">Hold a mode to switch</div>
          {primaryModes.map((m) => {
            const isCur = m.number === info!.current
            return isCur ? (
              <div key={m.key} className="mode-drop-current" role="menuitem" aria-current="true" data-tip={m.desc} data-tip-pos="left">
                <span className="mode-drop-dot" />
                <span className="grow">{m.name}</span>
                <span className="mode-drop-tag">Active</span>
              </div>
            ) : (
              <HoldButton
                key={m.key}
                className={cls('mode-drop-item', pending === m.key && 'busy', m.needsGps && !info!.gps && 'needs-gps')}
                onConfirm={() => change(m)}
                disabled={!!pending}
                tip={`${m.desc}${m.needsGps && !info!.gps ? '\nWarning: requires GPS fix' : ''}\nHold to switch`}
              >
                <span className="grow">{m.name}</span>
                {m.needsGps && !info!.gps && <span className="mode-drop-gps">No GPS</span>}
              </HoldButton>
            )
          })}
          {extraModes.length > 0 && (
            <>
              <div className="mode-drop-sep">More modes</div>
              {extraModes.map((m) => {
                const isCur = m.number === info!.current
                return isCur ? (
                  <div key={m.key} className="mode-drop-current" role="menuitem" aria-current="true" data-tip={m.desc} data-tip-pos="left">
                    <span className="mode-drop-dot" />
                    <span className="grow">{m.name}</span>
                    <span className="mode-drop-tag">Active</span>
                  </div>
                ) : (
                  <HoldButton
                    key={m.key}
                    className={cls('mode-drop-item', pending === m.key && 'busy', m.needsGps && !info!.gps && 'needs-gps')}
                    onConfirm={() => change(m)}
                    disabled={!!pending}
                    tip={`${m.desc}${m.needsGps && !info!.gps ? '\nWarning: requires GPS fix' : ''}\nHold to switch`}
                  >
                    <span className="grow">{m.name}</span>
                    {m.needsGps && !info!.gps && <span className="mode-drop-gps">No GPS</span>}
                  </HoldButton>
                )
              })}
            </>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
}
