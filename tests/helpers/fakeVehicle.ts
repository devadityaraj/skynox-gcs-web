import { Connection, type Transport } from '../../src/core/link/Connection'
import { Vehicle } from '../../src/core/vehicle/Vehicle'
import type { MavPacket } from '../../src/core/mavlink'

export const fakeTransport = (): Transport => ({ open: async () => {}, close: async () => {}, write: () => {} })

/** ArduPilot copter heartbeat */
export const HB = { type: 2, autopilot: 3, base_mode: 0, custom_mode: 0, system_status: 3, mavlink_version: 3 }

/** A Vehicle on a fake link: `sent` records every outgoing message, `rx` feeds a packet as if received from the vehicle. */
export function fakeVehicle(compid = 1) {
  const conn = new Connection({ type: 'tcp', host: 'test', port: 1 }, fakeTransport())
  const sent: { name: string; msg: Record<string, any> }[] = []
  conn.send = ((name: string, msg: Record<string, any>) => { sent.push({ name, msg }) }) as Connection['send']
  const v = new Vehicle(conn, 1, compid)
  const rx = (name: string, msg: Record<string, any>, from = compid, link = conn) =>
    v.handle({ name, msg, sysid: 1, compid: from, time: Date.now() } as MavPacket, link)
  const count = (name: string) => sent.filter((s) => s.name === name).length
  return { v, conn, sent, rx, count }
}
