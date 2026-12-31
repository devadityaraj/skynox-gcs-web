import { motion } from 'framer-motion'
import { Sparkles, X } from 'lucide-react'
import { useApp } from '../state/app'
import { Button } from '../components/ui'
import { AppOnlyNotice } from '../components/AppOnly'
import './ai.css'

export default function AiPanel() {
  const close = () => useApp.getState().open('ai', false)
  return (
    <motion.aside className="ai-panel" initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }}>
      <div className="row" style={{ padding: '14px 16px', borderBottom: '1px solid var(--ai-divider)' }}>
        <div className="ai-orb" aria-hidden><Sparkles size={16} /></div>
        <span className="t-section grow">Skynox AI</span>
        <Button size="sm" iconOnly variant="ghost" icon={<X size={16} />} aria-label="Close Skynox AI" tip="Close" tipPos="left" onClick={close} />
      </div>
      <div className="col grow" style={{ padding: 16, justifyContent: 'flex-start' }}>
        <AppOnlyNotice
          title="Skynox AI is available on the local app only"
          description={
            <>
              Local LLM (Ollama / llama.cpp), offline voice recognition (Whisper), and AI-driven flight control run exclusively on the <b>Skynox GCS Desktop App</b> and are disabled in the hosted web version for security and browser sandbox limits.
            </>
          }
          actions={<Button size="sm" variant="primary" onClick={close}>Got it</Button>}
        />
      </div>
    </motion.aside>
  )
}
