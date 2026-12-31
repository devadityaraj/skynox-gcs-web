import { AppOnlyNotice } from '../components/AppOnly'

export function ApiAccess() {
  return (
    <AppOnlyNotice
      title="Local REST / WebSocket API Server"
      description="Hosting a local HTTP / WebSocket API port for external scripts and dashboards is only available on the physical Skynox GCS Desktop App."
      webAlternative="Connect directly to MAVLink hardware via USB / Serial in the browser."
    />
  )
}
