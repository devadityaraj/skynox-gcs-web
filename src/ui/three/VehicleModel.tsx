// Procedural 3D vehicle models (react-three-fiber). Geometry changes with vehicle/frame type.
import { useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { gcs } from '../state/app'
import { token, useThemeVersion } from '../theme/themes'
import type { VehicleClass } from '../../core/vehicle/types'

export interface ModelProps { vclass?: VehicleClass; motors?: number; withYaw?: boolean; attitude?: () => { roll: number; pitch: number; yaw: number }; target?: [number, number, number]; spin?: boolean; color?: string; highlightMotor?: number }

// colours are theme tokens (docs/UI_DESIGN_SYSTEM.md, 3D vehicle model): body, arms text-faint, front props accent, rear props warn
const mat = (k: string, m = 0.3, r = 0.5) => new THREE.MeshStandardMaterial({ color: token(k), metalness: m, roughness: r })
const clear = (k: string, opacity: number) => new THREE.MeshStandardMaterial({ color: token(k), transparent: true, opacity })
/** THREE.Color ignores (and warns about) an alpha channel: 'rgba(r,g,b,a)' → 'rgb(r,g,b)'; hex passes through. */
const opaque = (c: string) => c.replace(/^rgba\(([^,]+,[^,]+,[^,]+),[^)]+\)$/, 'rgb($1)')

function Multirotor({ n = 4, spin, highlight }: { n?: number; spin?: boolean; highlight?: number }) {
  const props = useRef<THREE.Group[]>([])
  useFrame((_, dt) => { if (spin) props.current.forEach((p, i) => p && (p.rotation.y += dt * 30 * (i % 2 ? 1 : -1))) })
  const arms = useMemo(() => Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * Math.PI * 2 + (n === 4 ? 0 : 0)), [n])
  return (
    <group>
      <mesh material={mat('model-body', 0.2, 0.5)}><boxGeometry args={[0.55, 0.16, 0.7]} /></mesh>
      <mesh position={[0, 0.12, -0.05]} material={mat('text-dim', 0.2, 0.3)}><boxGeometry args={[0.32, 0.08, 0.4]} /></mesh>
      {arms.map((a, i) => {
        const x = Math.sin(a) * 1.0, z = -Math.cos(a) * 1.0
        const front = z < -0.1
        return (
          <group key={i}>
            <mesh position={[x / 2, 0, z / 2]} rotation={[0, -a, 0]} material={mat('text-faint')}><boxGeometry args={[0.09, 0.06, 1.0]} /></mesh>
            <mesh position={[x, 0.07, z]} material={mat(highlight === i + 1 ? 'accent' : 'text-dim', 0.7, 0.3)}><cylinderGeometry args={[0.1, 0.1, 0.14, 16]} /></mesh>
            <group position={[x, 0.16, z]} ref={(g) => { if (g) props.current[i] = g }}>
              <mesh material={clear(front ? 'accent' : 'warn', 0.55)}><cylinderGeometry args={[0.42, 0.42, 0.01, 32]} /></mesh>
            </group>
          </group>
        )
      })}
    </group>
  )
}

function Plane({ vtol }: { vtol?: boolean }) {
  return (
    <group>
      <mesh rotation={[Math.PI / 2, 0, 0]} material={mat('model-body', 0.2, 0.5)}><capsuleGeometry args={[0.16, 1.6, 8, 16]} /></mesh>
      <mesh position={[0, 0.02, -0.1]} material={mat('model-body')}><boxGeometry args={[3.0, 0.04, 0.45]} /></mesh>
      <mesh position={[-1.45, 0.03, -0.1]} material={mat('crit')}><boxGeometry args={[0.1, 0.05, 0.46]} /></mesh>
      <mesh position={[1.45, 0.03, -0.1]} material={mat('ok')}><boxGeometry args={[0.1, 0.05, 0.46]} /></mesh>
      <mesh position={[0, 0.02, 0.95]} material={mat('model-body')}><boxGeometry args={[1.0, 0.03, 0.25]} /></mesh>
      <mesh position={[0, 0.25, 0.95]} material={mat('text-faint')}><boxGeometry args={[0.03, 0.45, 0.28]} /></mesh>
      <mesh position={[0, 0, -1.0]} rotation={[Math.PI / 2, 0, 0]} material={mat('accent')}><coneGeometry args={[0.16, 0.25, 16]} /></mesh>
      {vtol && [[-0.8, -0.7], [0.8, -0.7], [-0.8, 0.5], [0.8, 0.5]].map(([x, z], i) => (
        <group key={i}>
          <mesh position={[x, 0, z / 2 - 0.1]} material={mat('text-faint')}><boxGeometry args={[0.06, 0.06, 1.3]} /></mesh>
          <mesh position={[x, 0.1, z]} material={clear(z < 0 ? 'accent' : 'warn', 0.5)}><cylinderGeometry args={[0.32, 0.32, 0.01, 24]} /></mesh>
        </group>
      ))}
    </group>
  )
}

function Heli() {
  const rotor = useRef<THREE.Mesh>(null)
  useFrame((_, dt) => { if (rotor.current) rotor.current.rotation.y += dt * 12 })
  return (
    <group>
      <mesh material={mat('model-body', 0.2, 0.4)}><sphereGeometry args={[0.35, 24, 16]} /></mesh>
      <mesh position={[0, 0.05, 0.9]} rotation={[Math.PI / 2, 0, 0]} material={mat('text-faint')}><cylinderGeometry args={[0.05, 0.08, 1.3, 12]} /></mesh>
      <mesh position={[0.06, 0.15, 1.5]} rotation={[0, 0, Math.PI / 2]} material={mat('warn')}><boxGeometry args={[0.35, 0.02, 0.05]} /></mesh>
      <mesh ref={rotor} position={[0, 0.45, 0]} material={clear('accent', 0.45)}><cylinderGeometry args={[1.4, 1.4, 0.01, 40]} /></mesh>
      <mesh position={[0, -0.38, 0]} material={mat('text-faint')}><boxGeometry args={[0.6, 0.03, 0.8]} /></mesh>
    </group>
  )
}

function Rover({ boat }: { boat?: boolean }) {
  if (boat) return (
    <group>
      <mesh material={mat('model-body', 0.1, 0.6)} scale={[0.7, 0.35, 1.6]}><sphereGeometry args={[0.8, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} /></mesh>
      <mesh position={[0, 0.12, 0.2]} material={mat('text-dim')}><boxGeometry args={[0.5, 0.25, 0.6]} /></mesh>
      <mesh position={[0, 0.02, -1.1]} material={mat('accent')}><boxGeometry args={[0.1, 0.06, 0.2]} /></mesh>
    </group>
  )
  return (
    <group>
      <mesh position={[0, 0.15, 0]} material={mat('model-body', 0.2, 0.5)}><boxGeometry args={[0.9, 0.25, 1.5]} /></mesh>
      <mesh position={[0, 0.32, -0.55]} material={mat('accent')}><boxGeometry args={[0.6, 0.08, 0.1]} /></mesh>
      {[[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]].map(([x, z], i) => (
        <mesh key={i} position={[x, 0, z]} rotation={[0, 0, Math.PI / 2]} material={mat('text-dim', 0.1, 0.9)}><cylinderGeometry args={[0.22, 0.22, 0.16, 20]} /></mesh>
      ))}
    </group>
  )
}

function Sub() {
  return (
    <group>
      <mesh rotation={[Math.PI / 2, 0, 0]} material={mat('model-body', 0.3, 0.4)}><capsuleGeometry args={[0.3, 1.2, 8, 20]} /></mesh>
      <mesh position={[0, 0.32, 0]} material={mat('text-faint')}><boxGeometry args={[1.3, 0.08, 1.0]} /></mesh>
      <mesh position={[0, 0, -0.95]} material={clear('accent', 0.6)}><sphereGeometry args={[0.28, 16, 12]} /></mesh>
      {[[-0.6, -0.4], [0.6, -0.4], [-0.6, 0.4], [0.6, 0.4]].map(([x, z], i) => <mesh key={i} position={[x, 0.32, z]} material={mat('text-dim')}><cylinderGeometry args={[0.1, 0.1, 0.14, 12]} /></mesh>)}
    </group>
  )
}

function Body(p: ModelProps) {
  useThemeVersion() // the materials read their colours from tokens when rendered
  const g = useRef<THREE.Group>(null)
  const sm = useRef({ r: 0, p: 0, y: 0 })
  useFrame((_, dt) => {
    let a = p.attitude?.()
    if (!a) { const s = gcs.active?.state; a = s ? { roll: s.att.roll, pitch: s.att.pitch, yaw: s.att.yaw } : { roll: 0, pitch: 0, yaw: 0 } }
    if (p.target) a = { roll: p.target[2], pitch: p.target[0], yaw: p.target[1] }
    const k = Math.min(1, dt * 12)
    sm.current.r += (a.roll - sm.current.r) * k
    sm.current.p += (a.pitch - sm.current.p) * k
    let dy = a.yaw - sm.current.y
    while (dy > Math.PI) dy -= 2 * Math.PI
    while (dy < -Math.PI) dy += 2 * Math.PI
    sm.current.y += dy * k
    if (g.current) {
      g.current.rotation.order = 'YXZ'
      g.current.rotation.set(sm.current.p, p.withYaw ? -sm.current.y : 0, -sm.current.r)
    }
  })
  const vc = p.vclass ?? gcs.active?.vclass ?? 'copter'
  return (
    <group ref={g}>
      {vc === 'plane' ? <Plane /> : vc === 'vtol' ? <Plane vtol /> : vc === 'heli' ? <Heli /> : vc === 'rover' ? <Rover /> : vc === 'boat' ? <Rover boat /> : vc === 'sub' ? <Sub /> : <Multirotor n={p.motors ?? 4} spin={p.spin} highlight={p.highlightMotor} />}
    </group>
  )
}

export default function VehicleModel3D(p: ModelProps & { camera?: [number, number, number]; className?: string; style?: React.CSSProperties }) {
  useThemeVersion() // light and grid colours below
  return (
    <Canvas className={p.className} style={p.style} dpr={[1, 2]} camera={{ position: p.camera ?? [0, 1.6, 3.4], fov: 40 }} gl={{ antialias: true, alpha: true }} frameloop="always">
      <ambientLight intensity={0.6} />
      <directionalLight position={[3, 5, 2]} intensity={1.4} />
      <directionalLight position={[-3, 2, -2]} intensity={0.5} color={opaque(token('accent-soft'))} />
      <Body {...p} />
      <gridHelper args={[6, 12, token('border-strong'), token('border')]} position={[0, -0.6, 0]} />
    </Canvas>
  )
}
