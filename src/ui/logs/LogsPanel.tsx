import { FileDown } from 'lucide-react'
import { Modal } from '../components/ui'
import { useApp } from '../state/app'
import LogsPage from './LogsPage'

export default function LogsPanel() {
  return (
    <Modal title="Logs & Analysis" icon={<FileDown size={18} />} wide glass onClose={() => useApp.getState().open('logs', false)}>
      <LogsPage />
    </Modal>
  )
}
