import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ transports: [] as any[], clients: [] as any[], toasts: [] as string[] }))
vi.mock('../src/ui/platform/transports', () => ({
  makeTransport: () => { const t: any = { open: async () => {}, write: () => {}, close: vi.fn(async () => {}), onData: null, onClose: null }; h.transports.push(t); return t },
}))
vi.mock('../src/core/msp/msp', () => ({
  MspClient: class { t: any = {}; cliMode = false; cliDirty = false; exitCli = vi.fn(async () => { this.cliMode = false }); identify = async () => ({ variant: 'BTFL', version: '4.5.1', board: 'S7X2', target: 'STM32F7X2', api: '1.46', uid: '', name: '' }); constructor() { h.clients.push(this) } },
}))
vi.mock('../src/ui/state/app', () => ({ toast: (_k: string, title: string) => { h.toasts.push(title) } }))
const { useMsp, openMsp, closeMsp, rebootFc } = await import('../src/ui/fpv/mspSession')

/** Fake MspClient + transport recording what reaches the board, in order. */
function fake(o: { cliMode: boolean; cliDirty?: boolean }) {
  const log: string[] = []
  const client: any = {
    cliMode: o.cliMode, cliDirty: !!o.cliDirty,
    exitCli: vi.fn(async (save: boolean) => { log.push(save ? 'save' : client.cliDirty ? 'exit' : 'exit noreboot'); client.cliMode = false }),
    reboot: vi.fn(async () => { log.push('msp reboot') }),
  }
  const transport: any = { close: vi.fn(async () => { log.push('close') }) }
  useMsp.setState({ client, transport })
  return { client, transport, log }
}

beforeEach(() => { vi.useRealTimers(); useMsp.setState({ client: null, transport: null }) })

describe('closing the MSP session', () => {
  it('leaves the CLI before closing the port (a board left in its CLI refuses MSP until power-cycled)', async () => {
    const { log } = fake({ cliMode: true })
    await closeMsp()
    expect(log).toEqual(['exit noreboot', 'close'])
    expect(useMsp.getState().client).toBeNull()
  })
  it('a session with changes leaves with exit (reboots, discards); outside the CLI nothing is sent', async () => {
    expect((await (async () => { const f = fake({ cliMode: true, cliDirty: true }); await closeMsp(); return f.log })())).toEqual(['exit', 'close'])
    expect((await (async () => { const f = fake({ cliMode: false }); await closeMsp(); return f.log })())).toEqual(['close'])
  })
  it('the client is still in the store while exiting, so an unmounting page sees cliMode off and sends no second exit', async () => {
    const { client } = fake({ cliMode: true })
    const p = closeMsp()
    expect(useMsp.getState().client).toBe(client)
    await p
    expect(client.exitCli).toHaveBeenCalledTimes(1)
  })
})

describe('Reboot FC', () => {
  const settle = () => new Promise((r) => setTimeout(r, 400)) // rebootFc closes the session 300 ms later
  it('outside the CLI: MSP reboot, then the session closes', async () => {
    const { log } = fake({ cliMode: false })
    await rebootFc(); await settle()
    expect(log).toEqual(['msp reboot', 'close'])
  })
  it('in a clean CLI session: exit noreboot first (MSP is refused in the CLI), then the MSP reboot', async () => {
    const { log } = fake({ cliMode: true })
    await rebootFc(); await settle()
    expect(log).toEqual(['exit noreboot', 'msp reboot', 'close'])
  })
  it('in a CLI session with changes: exit reboots and discards; no second reboot is sent', async () => {
    const { log, client } = fake({ cliMode: true, cliDirty: true })
    await rebootFc(); await settle()
    expect(log).toEqual(['exit', 'close'])
    expect(client.reboot).not.toHaveBeenCalled()
  })
  it('errors reach the caller (the footer toasts them) instead of being unhandled', async () => {
    const { client } = fake({ cliMode: false })
    client.reboot.mockRejectedValueOnce(new Error('port write failed'))
    await expect(rebootFc()).rejects.toThrow('port write failed')
  })
})

describe('unplugging the board', () => {
  it('writes no exit into the gone port, closes the transport (detaching the link listeners) and toasts once', async () => {
    h.toasts.length = 0
    await openMsp('COM9')
    const t = h.transports.at(-1), client = h.clients.at(-1)
    client.cliMode = true // a tuning page holds the CLI
    t.onClose()
    t.onClose() // a second close event from the link is ignored
    await new Promise((r) => setTimeout(r, 0))
    expect(client.exitCli).not.toHaveBeenCalled()
    expect(t.close).toHaveBeenCalledTimes(1)
    expect(h.toasts.filter((x) => x === 'FPV board disconnected')).toHaveLength(1)
    expect(useMsp.getState().client).toBeNull()
  })
  it('our own Disconnect is not reported as an unplug', async () => {
    h.toasts.length = 0
    await openMsp('COM9')
    const t = h.transports.at(-1)
    t.close.mockImplementationOnce(async () => { t.onClose() }) // the link reports the close we asked for
    await closeMsp()
    expect(h.toasts).not.toContain('FPV board disconnected')
    expect(t.close).toHaveBeenCalledTimes(1)
  })
})
