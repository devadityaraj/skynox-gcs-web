// Deterministic offline intent parser: common GCS requests work instantly even without an LLM.
// Every intent maps onto Command Bus commands (the same commands the buttons use).
export interface Intent { command: string; args?: Record<string, any>; say?: string }
export interface IntentMatch { intents: Intent[]; reply?: string; special?: string }

const num = (s?: string) => (s === undefined ? undefined : Number(s.replace(',', '.')))
const WIDGET_WORDS: Record<string, string> = {
  speed: 'groundspeed', 'ground speed': 'groundspeed', airspeed: 'airspeed', 'air speed': 'airspeed', altitude: 'alt_rel', height: 'alt_rel', battery: 'battery_pct', voltage: 'battery_voltage',
  current: 'battery_current', heading: 'heading', compass: 'compass_rose', horizon: 'horizon_2d', attitude: 'attitude_3d', gps: 'gps_sats', satellites: 'gps_sats', 'satellite count': 'gps_sats',
  map: 'mini_map', 'mini map': 'mini_map', vibration: 'vibration', rssi: 'rc_rssi', 'flight mode': 'flight_mode', mode: 'flight_mode', 'distance to home': 'dist_home', 'flight time': 'flight_time',
  clock: 'clock', video: 'video_feed', chart: 'live_chart', console: 'message_console', messages: 'message_console', throttle: 'throttle_gauge', 'climb rate': 'vspeed', 'vertical speed': 'vspeed', wind: 'wind_speed', ekf: 'ekf_status', 'rc channels': 'rc_bars', motors: 'motor_outputs', cells: 'cell_voltages',
}

/** Lower-case, strip the wake word ("Skynox, …"), politeness and trailing punctuation. */
const normalize = (raw: string) => raw.toLowerCase().trim().replace(/[.!?]+$/, '').replace(/^(hey |ok |okay )?(sky ?nox|skynocks|sky knocks)[,.!]?\s*/, '').replace(/\b(please|can you|could you|would you)\b/g, '').replace(/\s+/g, ' ').trim()

/**
 * Spoken requests often chain several commands: "what is the battery voltage and switch to loiter mode".
 * Each clause must be understood on its own; if any is not, the whole sentence goes to the LLM instead,
 * so nothing is half-executed from a misunderstanding.
 */
export function parseIntent(raw: string): IntentMatch | null {
  const t = normalize(raw)
  const clauses = t.split(/\s*(?:,|;| and then | then | and also | and | after that )\s*/).map((c) => c.trim()).filter(Boolean)
  if (clauses.length > 1) {
    const parts = clauses.map((c) => parseOne(c, c))
    if (parts.every(Boolean)) {
      const ok = parts as IntentMatch[]
      return { intents: ok.flatMap((x) => x.intents), special: ok.find((x) => x.special)?.special }
    }
  }
  return parseOne(t, raw)
}

const READ_WORDS: [RegExp, string][] = [
  [/battery|voltage|charge|power left/, 'battery'], [/altitude|height|how high/, 'altitude'], [/speed|how fast|velocity/, 'speed'], [/gps|satellite|sats|fix/, 'gps'],
  [/heading|direction|bearing/, 'heading'], [/(flight )?mode/, 'mode'], [/distance|how far|home/, 'distance'], [/signal|rssi|link/, 'link'], [/vibration/, 'vibration'], [/flight time|how long/, 'time'],
]

function parseOne(t: string, raw: string): IntentMatch | null {
  let m: RegExpMatchArray | null
  // telemetry questions: "what is the battery voltage", "how high are we", "tell me the gps status"
  if (/^(what('s| is| are)|how (much|high|fast|far|long|many)|tell me|show me|read|check|give me|current|my)\b/.test(t) && !/mode$/.test(t.replace(/flight mode$/, ''))) {
    for (const [re, what] of READ_WORDS) if (re.test(t) && !/not arm|won'?t arm|can'?t arm|parameter|flight controller|fc\b|autopilot|board/.test(t)) return { intents: [{ command: 'vehicle.read', args: { what } }] }
  }

  if (/^(arm|arm (the )?(drone|vehicle|motors|copter|plane|it))$/.test(t)) return { intents: [{ command: 'vehicle.arm' }] }
  if (/^(disarm|disarm (the )?(drone|vehicle|motors|it))$/.test(t)) return { intents: [{ command: 'vehicle.disarm' }] }
  if (/(emergency stop|kill (the )?motors|motor kill)/.test(t)) return { intents: [{ command: 'vehicle.motorKill' }] }
  if ((m = t.match(/(take ?off|launch)(?: to)?(?: (\d+(?:[.,]\d+)?) ?(m|meters|metres|feet|ft)?)?/))) {
    let alt = num(m[2]) ?? 10
    if (m[3] === 'feet' || m[3] === 'ft') alt *= 0.3048
    return { intents: [{ command: 'vehicle.takeoff', args: { altitude: Math.round(alt * 10) / 10 } }] }
  }
  if (/^(land|land now|land (the )?(drone|vehicle|here)|come down)$/.test(t)) return { intents: [{ command: 'vehicle.land' }] }
  if (/(return to (home|launch)|go home|come (back|home)|^rtl$|return home)/.test(t)) return { intents: [{ command: 'vehicle.rtl' }] }
  if (/^(pause|hold( position)?|stop|brake|wait)$/.test(t)) return { intents: [{ command: 'vehicle.pause' }] }
  if (/^(continue|resume)( (the )?mission)?$/.test(t)) return { intents: [{ command: 'vehicle.resume' }] }
  if (/^(start|begin|fly) (the )?mission$/.test(t)) return { intents: [{ command: 'vehicle.missionStart' }] }
  // units before modes: "switch to metric units" must not become setMode("metric units")
  if ((m = t.match(/(?:switch|change|set)(?: the)?(?: units)? to (metric|imperial|nautical|aviation)(?: units)?/))) return { intents: [{ command: 'ui.setUnits', args: { units: m[1] } }] }
  if ((m = t.match(/^(?:(?:switch|change|set|go|put it|fly)\s+)?(?:(?:to|into|in)\s+)?(?:(?:the )?(?:flight )?mode\s+)?([a-z][a-z ]{1,18}?) mode$/)) || (m = t.match(/^(?:switch|change|set|go)(?: the)?(?: flight)?(?: mode)? (?:to|into) ([a-z][a-z ]{1,18})$/))) return { intents: [{ command: 'vehicle.setMode', args: { mode: m[1].trim() } }] }
  if ((m = t.match(/(?:climb|descend|go|change altitude|set altitude) to (\d+(?:[.,]\d+)?) ?(m|meters|metres|feet|ft)?/))) {
    let a = num(m[1])!; if (m[2] === 'feet' || m[2] === 'ft') a *= 0.3048
    return { intents: [{ command: 'vehicle.changeAltitude', args: { altitude: a } }] }
  }
  if ((m = t.match(/(?:set |change )?speed (?:to )?(\d+(?:[.,]\d+)?)/))) return { intents: [{ command: 'vehicle.changeSpeed', args: { speed: num(m[1]) } }] }
  if (/(take a (photo|picture)|take photo|snap|trigger (the )?camera)/.test(t)) return { intents: [{ command: 'vehicle.cameraTrigger' }] }
  if (/(release|drop) (the )?(payload|package)/.test(t)) return { intents: [{ command: 'vehicle.payloadRelease' }] }
  if (/(find my (drone|vehicle)|beep|buzzer)/.test(t)) return { intents: [{ command: 'vehicle.buzzer' }] }
  if (/lights? on/.test(t)) return { intents: [{ command: 'vehicle.lights', args: { on: true } }] }
  if (/lights? off/.test(t)) return { intents: [{ command: 'vehicle.lights', args: { on: false } }] }
  if (/(rtl|return) all/.test(t)) return { intents: [{ command: 'fleet.rtlAll' }] }
  if (/land all/.test(t)) return { intents: [{ command: 'fleet.landAll' }] }
  if (/(reboot|restart) (the )?(fc|flight controller|autopilot|drone)/.test(t)) return { intents: [{ command: 'vehicle.reboot' }] }

  // calibration
  if (/(calibrate|calibration)/.test(t)) {
    const kinds: [RegExp, string][] = [[/compass|magnetometer|mag\b/, 'compass'], [/accel/, 'accel'], [/gyro/, 'gyro'], [/level|horizon/, 'level'], [/radio|rc|transmitter|sticks/, 'radio'], [/esc/, 'esc'], [/baro|pressure/, 'baro'], [/airspeed|pitot/, 'airspeed'], [/battery|voltage/, 'battery']]
    for (const [re, k] of kinds) if (re.test(t)) return { intents: [{ command: 'calibration.run', args: { kind: k } }] }
    return { intents: [{ command: 'calibration.auto' }] }
  }

  // failsafe: "set the battery failsafe to RTL at 20 percent"
  if ((m = t.match(/battery failsafe (?:to |action )?(rtl|land|smart ?rtl|terminate|hold|brake|continue|none|disabled?)?(?: (?:at|when|below) (\d+(?:[.,]\d+)?) ?(%|percent|v|volts?|mah)?)?/))) {
    const action = (m[1] ?? 'rtl').replace(' ', '')
    const val = num(m[2])
    const unit = m[3]?.startsWith('v') ? 'voltage' : m[3] === 'mah' ? 'mah' : 'percent'
    return { intents: [{ command: 'failsafe.battery', args: { action, value: val, unit } }] }
  }
  if ((m = t.match(/(?:rc|radio|throttle) failsafe (?:to )?(rtl|land|smart ?rtl|continue|disabled?)/))) return { intents: [{ command: 'failsafe.set', args: { trigger: 'rc', action: m[1].replace(' ', '') } }] }
  if ((m = t.match(/(?:gcs|telemetry) failsafe (?:to )?(rtl|land|smart ?rtl|continue|disabled?)/))) return { intents: [{ command: 'failsafe.set', args: { trigger: 'gcs', action: m[1].replace(' ', '') } }] }

  // UI / widgets
  if ((m = t.match(/add (?:an? |the )?(.+?) widgets? (?:to|on) (?:my )?screen/)) || (m = t.match(/add (?:an? |the )?(.+?) widgets?$/))) {
    const parts = m[1].split(/,| and | & /).map((s) => s.replace(/^(an?|the) /, '').replace(/ widgets?$/, '').trim()).filter(Boolean)
    const intents: Intent[] = parts.map((p) => ({ command: 'myscreen.addWidget', args: { type: WIDGET_WORDS[p] ?? p } }))
    return { intents }
  }
  if (/open (the )?(control center|skynox)/.test(t)) return { intents: [{ command: 'ui.openTab', args: { tab: 'setup' } }] }
  const tabs: [RegExp, string][] = [[/param/, 'parameters'], [/failsafe/, 'failsafe'], [/geofence|fence/, 'geofence'], [/mission|planner|plan/, 'mission'], [/calibrat/, 'calibration'], [/motor|esc/, 'motors'], [/radio|rc\b/, 'radio'], [/flight modes?/, 'modes'], [/sensor/, 'sensors'], [/tun/, 'tuning'], [/power|battery settings/, 'power'], [/telemetry|stream/, 'telemetry'], [/camera|gimbal/, 'camera'], [/setup|wizard/, 'setup'], [/advanced|developer|inspector/, 'advanced'], [/pro tools/, 'pro']]
  if ((m = t.match(/^(?:open|show|go to) (?:the )?(.+?)(?: tab| page| screen)?$/))) {
    const target = m[1]
    const panels: [RegExp, string][] = [[/firmware/, 'firmware'], [/video|camera feed/, 'video'], [/my ?screen|dashboard/, 'myscreen'], [/logs?|data download/, 'logs'], [/settings/, 'settings'], [/preflight|checklist/, 'preflight'], [/health|identity/, 'identity'], [/fleet/, 'fleet'], [/fpv|betaflight/, 'fpv']]
    for (const [re, p] of panels) if (re.test(target)) return { intents: [{ command: 'ui.openPanel', args: { panel: p } }] }
    for (const [re, tab] of tabs) if (re.test(target)) return { intents: [{ command: 'ui.openTab', args: { tab } }] }
  }
  if (/(follow|track) (the )?(drone|vehicle)/.test(t)) return { intents: [{ command: 'ui.toggleFollow' }] }

  // logs
  if (/(download|get) (my |the )?(last|latest|most recent) (flight )?log/.test(t)) return { intents: [{ command: 'logs.downloadLatest' }] }
  if (/download (all )?new logs/.test(t)) return { intents: [{ command: 'logs.downloadNew' }], special: /analy/.test(t) ? 'analyze-after' : undefined }
  if (/export (the )?(latest|last) log to csv/.test(t)) return { intents: [{ command: 'logs.exportLatest', args: { format: 'csv' } }] }
  if (/(flight data package|data package)/.test(t)) return { intents: [{ command: 'logs.package', args: { when: /yesterday/.test(t) ? 'yesterday' : 'latest' } }] }
  if (/(how much|remaining|free) (log )?storage|storage left/.test(t)) return { intents: [{ command: 'logs.storage' }] }
  if (/analy[sz]e (my |the )?(last|latest) (flight )?log/.test(t)) return { intents: [{ command: 'logs.analyzeLatest' }] }

  // knowledge / reports
  if (/(why|what).*(not arm|won'?t arm|can'?t arm|arming (fail|problem))/.test(t)) return { intents: [], special: 'why-not-arming' }
  if (/(tell me about|identify|what is) (this|the) (flight controller|fc|autopilot|board)|fc (identity|report)|is (this|my) (fc|flight controller) (genuine|fake|real)/.test(t)) return { intents: [{ command: 'health.identityReport' }], special: 'identity' }
  if ((m = raw.match(/(?:explain|what (?:is|does)) (?:the )?(?:parameter )?([A-Z][A-Z0-9_]{2,15})/i)) && /[A-Z0-9]_[A-Z0-9]/i.test(m[1])) return { intents: [], special: `explain:${m[1].toUpperCase()}` }
  if (/(preflight|pre-flight) (check|status)|ready to fly|go.?no.?go/.test(t)) return { intents: [{ command: 'health.preflight' }] }
  if (/(parameter doctor|check (my )?parameters)/.test(t)) return { intents: [{ command: 'health.paramDoctor' }] }
  if (/^(status|how is (the )?(drone|vehicle)|vehicle status|report)$/.test(t)) return { intents: [{ command: 'vehicle.status' }] }
  if (/(create|make|plan|build) (a )?survey/.test(t)) {
    const a = t.match(/(\d+) ?(m|meters?) (?:altitude|alt|high)/) ?? t.match(/at (\d+) ?(m|meters?)/)
    const o = t.match(/(\d+) ?(%|percent) overlap/)
    return { intents: [{ command: 'mission.survey', args: { ...(a ? { altitude: +a[1] } : {}), ...(o ? { overlap: +o[1] } : {}) } }], special: 'survey' }
  }
  if (/(upload|send) (the )?mission/.test(t)) return { intents: [{ command: 'mission.upload' }] }
  if (/download (the )?mission/.test(t)) return { intents: [{ command: 'mission.download' }] }
  return null
}

/** Plain-language explanations of common ArduPilot / PX4 pre-arm failures. */
export const PREARM_HELP: [RegExp, string][] = [
  [/gps.*(fix|lock|3d)|need 3d fix|bad gps/i, 'The GPS has no 3D fix yet. Move to open sky, wait for 8+ satellites and HDOP below 1.5. Indoors, use Stabilize/AltHold or disable the GPS arming check (not recommended outdoors).'],
  [/hdop|gps horiz|horiz(ontal)? (pos|accuracy)/i, 'GPS accuracy is too poor. Wait longer for satellites, keep the GPS away from video transmitters and power wires.'],
  [/compass.*(not calibrated|calibrat)/i, 'The compass is not calibrated. Open Calibration → Compass and rotate the vehicle until every compass reaches 100%, then reboot.'],
  [/compass.*(inconsistent|offsets|variance)|mag.*inconsistent/i, 'Compasses disagree. Recalibrate away from metal, check that external compass orientation is correct, and keep power wires away from the GPS mast.'],
  [/accel.*(not calibrated|calibrat)|3d accel/i, 'Accelerometers are not calibrated. Run the 6-position accelerometer calibration, then level calibration.'],
  [/accels? inconsistent/i, 'IMUs disagree. Recalibrate accelerometers with the board at stable temperature; if it persists the IMU may be damaged.'],
  [/gyros? (inconsistent|still settling)/i, 'Gyros are still settling or disagree. Keep the vehicle completely still for a few seconds after power-up.'],
  [/rc not (calibrated|found)|radio failsafe|rc (failsafe|not detected)|throttle.*(below|failsafe)/i, 'No valid RC input. Turn on and bind the transmitter, check the receiver protocol (Radio tab), and run radio calibration.'],
  [/batt(ery)? ?\d* unhealthy/i, 'The battery monitor is not reporting. On USB power alone this is expected — connect the flight battery through the power module, or check BATT_MONITOR and the power-module wiring.'],
  [/enospc|log directory|no space/i, 'The SD card is full, missing or unreadable (ENOSPC). Insert a FAT32-formatted card, delete old logs (Logs → Erase all), or replace the card.'],
  [/battery|voltage|low batt|batt.*below/i, 'Battery voltage/capacity is below the arming minimum. Charge the battery or check BATT_ARM_VOLT/BATT_ARM_MAH and the battery monitor calibration.'],
  [/ekf|ahrs|attitude|position estimate|waiting for|not healthy/i, 'The EKF (navigation filter) is not ready. Wait for GPS and sensors to settle, keep the vehicle still; check vibration and compass health.'],
  [/fence|geofence/i, 'The vehicle is outside the geofence, or the fence requires a GPS position. Move inside the fence or adjust Geofence settings.'],
  [/safety switch|hardware safety/i, 'Press and hold the hardware safety switch until it is solid red, or disable BRD_SAFETY_DEFLT if no switch is fitted.'],
  [/(mode|not armable in)/i, 'The current flight mode does not allow arming. Switch to Stabilize, AltHold, Loiter or another armable mode.'],
  [/logging|sd card|log(ging)? fail/i, 'Logging failed — insert or reformat the SD card (FAT32), or check LOG_BACKEND_TYPE.'],
  [/board voltage|vcc|servo voltage/i, 'Board or servo-rail voltage is out of range. Check the power module and BEC.'],
  [/throttle.*(too high|not zero)/i, 'Throttle stick is not at minimum. Lower the throttle completely before arming.'],
  [/vibration|clipping/i, 'Vibration is too high. Balance props, soft-mount the flight controller, and check the vibration widget.'],
  [/motor|esc|servo function|check motors/i, 'Motor outputs are not configured. Check SERVOx_FUNCTION and the frame class/type in Setup.'],
  [/airspeed/i, 'Airspeed sensor not healthy. Calibrate it (cover the pitot) and check ARSPD_TYPE / wiring.'],
  [/radio.*(disconnect|not connected)|no gcs/i, 'GCS heartbeat missing (GCS failsafe enabled). Keep the telemetry link connected.'],
]
