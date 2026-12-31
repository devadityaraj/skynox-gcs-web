// Opens the Connect dialog on a chosen tab without importing the (lazy-loaded) dialog itself.
import { useApp } from '../state/app'

export type ConnectTab = 'auto' | 'serial' | 'network' | 'other' | 'sitl' | 'history'

let pending: ConnectTab | null = null
let showTab: ((t: ConnectTab) => void) | null = null

/** Opens Connect on `tab`; switches the tab if the dialog is already open. */
export function openConnect(tab: ConnectTab) {
  if (showTab) showTab(tab); else pending = tab
  useApp.getState().open('connect')
}
/** ConnectDialog: the tab requested before it mounted (taken once). */
export function takeConnectTab() { const t = pending; pending = null; return t }
/** ConnectDialog: registers its tab setter while mounted (null on unmount). */
export function onConnectTab(set: ((t: ConnectTab) => void) | null) { showTab = set }
