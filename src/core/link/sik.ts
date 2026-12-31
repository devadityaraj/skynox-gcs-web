// SiK telemetry radio configuration over AT commands (local "AT" and remote "RT").
// Works on a raw serial transport while the radio is NOT used by a MAVLink link.
import type { Transport } from './Connection'
import { sleep } from '../util/emitter'

export interface SikParam { index: number; name: string; value: number }
export interface SikInfo { version: string; board: string; params: SikParam[] }

export interface SikRegion { id: string; label: string; minFreq: number; maxFreq: number; numChannels: number; dutyCycle: number; lbtRssi: number; maxTxPower: number; note: string }
/** Regional presets (kHz). Always check your local regulations — these are common starting points. */
export const SIK_REGIONS: SikRegion[] = [
  { id: 'us915', label: 'USA / Canada 915 MHz (FCC)', minFreq: 915000, maxFreq: 928000, numChannels: 50, dutyCycle: 100, lbtRssi: 0, maxTxPower: 20, note: 'FHSS with ≥50 channels.' },
  { id: 'au915', label: 'Australia 915 MHz', minFreq: 915000, maxFreq: 928000, numChannels: 20, dutyCycle: 100, lbtRssi: 0, maxTxPower: 20, note: 'Class licence LIPD; up to 1 W EIRP with FHSS.' },
  { id: 'nz921', label: 'New Zealand 921 MHz', minFreq: 921000, maxFreq: 928000, numChannels: 20, dutyCycle: 100, lbtRssi: 0, maxTxPower: 20, note: 'GURL 915–928 MHz.' },
  { id: 'eu868', label: 'Europe 868 MHz (ETSI)', minFreq: 868000, maxFreq: 869000, numChannels: 10, dutyCycle: 10, lbtRssi: 25, maxTxPower: 14, note: '25 mW ERP, duty cycle / LBT limits apply.' },
  { id: 'in865', label: 'India 865–867 MHz', minFreq: 865000, maxFreq: 867000, numChannels: 10, dutyCycle: 100, lbtRssi: 0, maxTxPower: 20, note: 'Delicensed band, 1 W max.' },
  { id: 'eu433', label: '433 MHz (ITU Region 1)', minFreq: 433050, maxFreq: 434790, numChannels: 10, dutyCycle: 10, lbtRssi: 25, maxTxPower: 10, note: '10 mW ERP SRD band in most of Europe; amateur licence may be needed elsewhere.' },
]

const enc = new TextEncoder(), dec = new TextDecoder()

export class SikSession {
  private buf = ''
  constructor(private t: Transport) { t.onData = (d) => { this.buf += dec.decode(d) } }

  private async cmd(c: string, wait = 400): Promise<string> {
    this.buf = ''
    this.t.write(enc.encode(c + '\r\n'))
    const end = Date.now() + wait
    let last = ''
    while (Date.now() < end) { await sleep(50); if (this.buf.includes('OK') && this.buf === last) break; last = this.buf }
    return this.buf.replace(new RegExp(`^${c.replace(/[+&]/g, '\\$&')}\\s*`), '').trim()
  }

  /** Enter command mode: 1 s silence, "+++", 1 s silence, expect OK. */
  async enter(): Promise<void> {
    await sleep(1100)
    this.buf = ''
    this.t.write(enc.encode('+++'))
    for (let i = 0; i < 30; i++) { await sleep(100); if (this.buf.includes('OK')) return }
    // maybe already in command mode
    const r = await this.cmd('AT', 600)
    if (!r.includes('OK')) throw new Error('Radio did not enter AT command mode (check port, baud and that no link is using it)')
  }

  async info(remote = false): Promise<SikInfo> {
    const p = remote ? 'RT' : 'AT'
    const version = (await this.cmd(`${p}I`)).split(/\r?\n/)[0] ?? ''
    const board = (await this.cmd(`${p}I2`)).split(/\r?\n/)[0] ?? ''
    const raw = await this.cmd(`${p}I5`, 1500)
    const params: SikParam[] = []
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^S(\d+):(\w+)=(-?\d+)/)
      if (m) params.push({ index: +m[1], name: m[2], value: +m[3] })
    }
    if (!params.length && remote) throw new Error('No answer from the remote radio (is it powered and linked?)')
    return { version, board, params }
  }

  async set(index: number, value: number, remote = false) {
    const r = await this.cmd(`${remote ? 'RT' : 'AT'}S${index}=${value}`)
    if (!r.includes('OK')) throw new Error(`S${index}=${value} rejected: ${r}`)
  }

  async save(remote = false) {
    const p = remote ? 'RT' : 'AT'
    const r = await this.cmd(`${p}&W`, 800)
    if (!r.includes('OK')) throw new Error(`Save failed: ${r}`)
    this.t.write(enc.encode(`${p}Z\r\n`)) // reboot to apply
    await sleep(remote ? 300 : 1500)
  }

  async factoryReset(remote = false) { await this.cmd(`${remote ? 'RT' : 'AT'}&F`, 800) }
  async exit() { await this.cmd('ATO', 300) }
}

export function regionChanges(params: SikParam[], r: SikRegion): { index: number; name: string; value: number }[] {
  const want: Record<string, number> = { MIN_FREQ: r.minFreq, MAX_FREQ: r.maxFreq, NUM_CHANNELS: r.numChannels, DUTY_CYCLE: r.dutyCycle, LBT_RSSI: r.lbtRssi }
  const tx = params.find((p) => p.name === 'TXPOWER')
  if (tx && tx.value > r.maxTxPower) want.TXPOWER = r.maxTxPower
  return params.filter((p) => want[p.name] !== undefined && want[p.name] !== p.value).map((p) => ({ index: p.index, name: p.name, value: want[p.name] }))
}
