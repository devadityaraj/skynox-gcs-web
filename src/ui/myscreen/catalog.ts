// My Screen widget library (130 widgets). Data only — renderers live in widgets.tsx.
export type WidgetKind =
  | 'value' | 'text' | 'attitude3d' | 'horizon' | 'compass' | 'hsi' | 'altimeter' | 'asi' | 'vario' | 'turn' | 'gmeter' | 'slip' | 'tacho' | 'gauge'
  | 'cells' | 'battery2' | 'map' | 'map3d' | 'ekf' | 'vibration' | 'compasshealth' | 'sensormatrix' | 'rcbars' | 'sticks' | 'motors' | 'servos'
  | 'relays' | 'gripper' | 'gimbal' | 'camera' | 'parachute' | 'gear' | 'console' | 'alerts' | 'missionlist' | 'paramedit' | 'modebuttons'
  | 'cmdbuttons' | 'timeline' | 'video' | 'notes' | 'clock' | 'timer' | 'expression' | 'mavfield' | 'chart' | 'histogram' | 'fft' | 'xy' | 'image'
  | 'ai' | 'weather' | 'sun' | 'kp' | 'adsb' | 'prearm'

export interface CatalogEntry { type: string; name: string; cat: string; kind: WidgetKind; signal?: string; w: number; h: number; anim?: 'number' | 'gauge' | 'bar' | 'chart' | 'attitude' | 'compass' | 'map' | 'battery' | 'link' | 'status' | 'alerts' | 'motors' | 'matrix' | 'video' | 'fft'; thresholds?: { warn?: number; crit?: number; below?: boolean } }

const v = (type: string, name: string, cat: string, signal = type, extra: Partial<CatalogEntry> = {}): CatalogEntry => ({ type, name, cat, kind: 'value', signal, w: 3, h: 2, anim: 'number', ...extra })
const t = (type: string, name: string, cat: string, signal = type, extra: Partial<CatalogEntry> = {}): CatalogEntry => ({ type, name, cat, kind: 'text', signal, w: 3, h: 2, anim: 'status', ...extra })
const k = (type: string, name: string, cat: string, kind: WidgetKind, w = 4, h = 4, extra: Partial<CatalogEntry> = {}): CatalogEntry => ({ type, name, cat, kind, w, h, ...extra })

const F = 'Flight data', I = 'Instruments', B = 'Battery & power', G = 'GPS & navigation', S = 'Sensors & health', R = 'Radio & link', O = 'Outputs & actuators', M = 'Status, messages & control', E = 'Environment'

export const CATALOG: CatalogEntry[] = [
  // Flight data (1–28)
  v('groundspeed', 'Ground speed', F), v('airspeed', 'Air speed', F), v('tas', 'True airspeed', F), v('vspeed', 'Vertical speed', F),
  v('alt_rel', 'Altitude (relative)', F), v('alt_amsl', 'Altitude (AMSL)', F), v('alt_terrain', 'Altitude (terrain)', F), v('heading', 'Heading', F),
  v('cog', 'Course over ground', F), v('roll', 'Roll', F), v('pitch', 'Pitch', F), v('yaw', 'Yaw', F), v('yaw_rate', 'Yaw rate', F),
  v('throttle', 'Throttle %', F, 'throttle', { anim: 'bar' }), v('climb_target', 'Climb rate target', F), v('wind_speed', 'Wind speed', F), v('wind_dir', 'Wind direction', F),
  v('dist_home', 'Distance to home', F), v('dist_wp', 'Distance to next waypoint', F), v('wp_current', 'Current waypoint number', F), v('flight_time', 'Time of flight', F),
  v('eta_home', 'Time to home (ETA)', F), v('mission_pct', 'Mission progress %', F, 'mission_pct', { anim: 'bar' }), v('xtrack', 'Cross-track error', F),
  v('alt_error', 'Altitude error', F), v('aspd_error', 'Airspeed error', F), v('nav_bearing', 'Navigation bearing', F), v('target_bearing', 'Target bearing', F),
  // Instruments (29–40)
  k('attitude_3d', '3D attitude indicator', I, 'attitude3d', 4, 4, { anim: 'attitude' }), k('horizon_2d', 'Artificial horizon (2D)', I, 'horizon', 5, 4, { anim: 'attitude' }),
  k('compass_rose', 'Compass rose', I, 'compass', 4, 4, { anim: 'compass' }), k('hsi', 'HSI', I, 'hsi', 4, 4, { anim: 'compass' }),
  k('altimeter', 'Altimeter dial', I, 'altimeter', 4, 4, { anim: 'gauge' }), k('asi', 'Airspeed dial', I, 'asi', 4, 4, { anim: 'gauge' }),
  k('variometer', 'Variometer', I, 'vario', 4, 4, { anim: 'gauge' }), k('turn_coord', 'Turn coordinator', I, 'turn', 4, 4, { anim: 'gauge' }),
  k('g_meter', 'G-meter', I, 'gmeter', 4, 4, { anim: 'gauge', signal: 'g_load' }), k('slip_ball', 'Slip/skid ball', I, 'slip', 4, 2, { signal: 'lat_accel' }),
  k('tachometer', 'Tachometer (motor RPM)', I, 'tacho', 4, 4, { anim: 'gauge', signal: 'rpm' }), k('throttle_gauge', 'Throttle gauge', I, 'gauge', 4, 4, { anim: 'gauge', signal: 'throttle' }),
  // Battery & power (41–53)
  v('battery_voltage', 'Battery voltage', B, 'battery_voltage', { anim: 'battery' }), v('battery_current', 'Battery current', B), v('battery_pct', 'Battery % remaining', B, 'battery_pct', { anim: 'battery', thresholds: { warn: 30, crit: 15, below: true } }),
  v('battery_mah', 'mAh consumed', B), v('battery_wh', 'Wh consumed', B), v('battery_power', 'Power (W)', B), k('cell_voltages', 'Cell voltages', B, 'cells', 4, 3, { anim: 'battery' }),
  v('cell_imbalance', 'Cell imbalance', B, 'cell_imbalance', { thresholds: { warn: 50, crit: 100 } }), v('battery_temp', 'Battery temperature', B, 'battery_temp', { thresholds: { warn: 50, crit: 60 } }),
  v('battery_time', 'Battery time remaining', B), k('battery2', 'Second battery panel', B, 'battery2', 4, 3, { anim: 'battery' }),
  v('vcc', 'Power-board voltage (Vcc)', B, 'vcc', { thresholds: { warn: 4.8, crit: 4.5, below: true } }), v('vservo', 'Servo rail voltage', B),
  // GPS & navigation (54–67)
  t('gps_fix', 'GPS fix type', G, 'gps_fix_text'), v('gps_sats', 'Satellite count', G, 'gps_sats', { thresholds: { warn: 8, crit: 5, below: true } }), v('hdop', 'HDOP', G, 'hdop', { thresholds: { warn: 1.5, crit: 2.5 } }), v('vdop', 'VDOP', G),
  v('gps_acc', 'GPS accuracy (h/v)', G, 'gps_hacc'), t('gps2', 'GPS 2 status', G, 'gps2'), t('rtk', 'RTK status & baseline', G, 'rtk'), t('latlon', 'Latitude / Longitude', G, 'latlon', { w: 4 }),
  t('mgrs', 'MGRS / UTM coordinates', G, 'mgrs', { w: 4 }), t('home_pos', 'Home position', G, 'home', { w: 4 }), k('mini_map', 'Mini-map', G, 'map', 4, 4, { anim: 'map' }),
  k('full_map', 'Full map', G, 'map', 8, 6, { anim: 'map' }), k('map_3d', '3D map', G, 'map3d', 8, 6, { anim: 'map' }), v('trail_length', 'Breadcrumb trail length', G),
  // Sensors & health (68–85)
  k('ekf_status', 'EKF status (all variances)', S, 'ekf', 4, 4, { anim: 'bar' }), k('vibration', 'Vibration (X/Y/Z)', S, 'vibration', 4, 3, { anim: 'bar' }), v('clipping', 'Clipping counters', S, 'clipping', { thresholds: { warn: 1, crit: 100 } }),
  k('compass_health', 'Compass health & field strength', S, 'compasshealth', 4, 3), v('gyro_bias', 'Gyro bias', S), v('accel_offsets', 'Accelerometer offsets', S, 'accel_offset'),
  v('baro', 'Barometer pressure & temperature', S, 'baro_press'), v('imu_temp', 'IMU temperature', S), v('rangefinder', 'Rangefinder distance', S),
  v('flow_quality', 'Optical flow quality', S), t('airspeed_health', 'Airspeed sensor health', S), k('prearm_status', 'Pre-arm status', S, 'prearm', 4, 3, { anim: 'status' }),
  k('sensor_matrix', 'Sensor-health matrix', S, 'sensormatrix', 5, 4, { anim: 'matrix' }), v('cpu_load', 'CPU load', S, 'cpu_load', { thresholds: { warn: 70, crit: 90 } }), v('free_ram', 'Memory / free RAM', S),
  v('board_temp', 'Board temperature', S), v('loop_rate', 'Loop rate (Hz)', S), v('esc_temp', 'Servo/ESC temperature', S, 'esc_temp', { thresholds: { warn: 80, crit: 100 } }),
  // Radio, telemetry & link (86–95)
  k('rc_bars', 'RC channel bars', R, 'rcbars', 4, 5, { anim: 'bar' }), v('rc_rssi', 'RC RSSI', R, 'rc_rssi', { anim: 'link', thresholds: { warn: 50, crit: 30, below: true } }), v('tlm_rssi', 'Telemetry RSSI/SNR', R, 'tlm_rssi', { anim: 'link' }),
  v('link_quality', 'Link quality %', R, 'link_quality', { anim: 'link', thresholds: { warn: 90, crit: 70, below: true } }), v('packet_loss', 'Packet loss', R, 'packet_loss', { thresholds: { warn: 5, crit: 20 } }),
  v('data_rate', 'Data rate (kbps)', R), v('latency', 'Latency / ping', R, 'latency', { thresholds: { warn: 300, crit: 800 } }), v('hb_age', 'Heartbeat age', R, 'hb_age', { anim: 'link', thresholds: { warn: 2, crit: 4 } }),
  k('sticks', 'Stick position viewer', R, 'sticks', 4, 3), t('link_type', 'Link-type indicator', R, 'link_type', { w: 4 }),
  // Outputs & actuators (96–103)
  k('motor_outputs', 'Motor outputs', O, 'motors', 4, 4, { anim: 'motors' }), k('servo_outputs', 'Servo outputs (1–32)', O, 'servos', 6, 5, { anim: 'bar' }), k('relay_states', 'Relay states', O, 'relays', 4, 2),
  k('gripper_state', 'Gripper/payload state', O, 'gripper', 3, 2), k('gimbal_angles', 'Gimbal angles', O, 'gimbal', 4, 3), k('camera_status', 'Camera status', O, 'camera', 4, 2),
  k('parachute_status', 'Parachute status', O, 'parachute', 3, 2), k('landing_gear', 'Landing gear state', O, 'gear', 3, 2),
  // Status, messages & control (104–125)
  t('flight_mode', 'Flight mode', M, 'flight_mode'), t('armed_state', 'Armed state', M, 'armed'), t('system_status', 'System status (MAV_STATE)', M, 'system_status'),
  k('message_console', 'Message console (STATUSTEXT)', M, 'console', 6, 4, { anim: 'alerts' }), k('alert_list', 'Alert list', M, 'alerts', 4, 4, { anim: 'alerts' }), k('mission_list', 'Mission list', M, 'missionlist', 4, 5),
  k('param_edit', 'Parameter quick-edit', M, 'paramedit', 4, 3), k('mode_buttons', 'Mode-switch buttons', M, 'modebuttons', 4, 4), k('command_buttons', 'Command buttons', M, 'cmdbuttons', 4, 3),
  k('event_timeline', 'Event timeline', M, 'timeline', 6, 3), k('video_feed', 'Video feed (1–5)', M, 'video', 6, 4, { anim: 'video' }), k('notes', 'Notes / checklist', M, 'notes', 4, 4),
  k('clock', 'Clock / UTC / local', M, 'clock', 3, 2), k('flight_timer', 'Flight timer & odometer', M, 'timer', 3, 2), k('custom_expression', 'Custom-expression widget', M, 'expression', 3, 2, { anim: 'number' }),
  k('custom_field', 'Custom MAVLink field widget', M, 'mavfield', 3, 2, { anim: 'number' }), k('live_chart', 'Live chart (any signal)', M, 'chart', 6, 4, { anim: 'chart' }), k('histogram', 'Histogram', M, 'histogram', 4, 3, { anim: 'chart' }),
  k('fft', 'FFT spectrum view', M, 'fft', 6, 4, { anim: 'fft' }), k('xy_plot', 'XY plot', M, 'xy', 4, 4, { anim: 'chart' }), k('image', 'Image / logo', M, 'image', 3, 3), k('ai_chat', 'AI assistant (Skynox AI chat)', M, 'ai', 5, 5),
  // Environment (126–130)
  k('weather', 'Weather (forecast)', E, 'weather', 4, 3), k('sun_moon', 'Sun / moon times', E, 'sun', 4, 2), v('declination', 'Magnetic declination', E), k('kp_index', 'KP index (GPS risk)', E, 'kp', 3, 2), k('adsb_list', 'ADS-B traffic list', E, 'adsb', 5, 4),
]

export const CATALOG_MAP = new Map(CATALOG.map((c) => [c.type, c]))
export const CATEGORIES = [F, I, B, G, S, R, O, M, E]

export const WIDGET_PRESETS: Record<string, { name: string; widgets: { type: string; x: number; y: number; w?: number; h?: number }[] }> = {
  'multirotor-survey': { name: 'Multirotor survey', widgets: [{ type: 'attitude_3d', x: 0, y: 0 }, { type: 'alt_rel', x: 4, y: 0 }, { type: 'groundspeed', x: 7, y: 0 }, { type: 'battery_pct', x: 4, y: 2 }, { type: 'battery_voltage', x: 7, y: 2 }, { type: 'mini_map', x: 10, y: 0, w: 6, h: 4 }, { type: 'mission_pct', x: 0, y: 4 }, { type: 'dist_wp', x: 3, y: 4 }, { type: 'camera_status', x: 6, y: 4 }, { type: 'gps_sats', x: 9, y: 4 }, { type: 'vibration', x: 12, y: 4 }, { type: 'message_console', x: 0, y: 6, w: 8, h: 3 }] },
  'fixed-wing-cruise': { name: 'Fixed-wing cruise', widgets: [{ type: 'horizon_2d', x: 0, y: 0 }, { type: 'asi', x: 5, y: 0 }, { type: 'altimeter', x: 9, y: 0 }, { type: 'variometer', x: 13, y: 0 }, { type: 'hsi', x: 0, y: 4 }, { type: 'wind_speed', x: 4, y: 4 }, { type: 'wind_dir', x: 7, y: 4 }, { type: 'aspd_error', x: 10, y: 4 }, { type: 'battery_pct', x: 4, y: 6 }, { type: 'dist_home', x: 7, y: 6 }, { type: 'turn_coord', x: 13, y: 4 }] },
  'fpv-race': { name: 'FPV race', widgets: [{ type: 'video_feed', x: 0, y: 0, w: 10, h: 6 }, { type: 'battery_voltage', x: 10, y: 0 }, { type: 'battery_current', x: 13, y: 0 }, { type: 'rc_rssi', x: 10, y: 2 }, { type: 'flight_timer', x: 13, y: 2 }, { type: 'motor_outputs', x: 10, y: 4 }, { type: 'sticks', x: 0, y: 6 }, { type: 'throttle_gauge', x: 4, y: 6 }] },
  'rover-patrol': { name: 'Rover patrol', widgets: [{ type: 'full_map', x: 0, y: 0 }, { type: 'groundspeed', x: 8, y: 0 }, { type: 'heading', x: 11, y: 0 }, { type: 'battery_pct', x: 8, y: 2 }, { type: 'dist_wp', x: 11, y: 2 }, { type: 'video_feed', x: 8, y: 4 }, { type: 'flight_mode', x: 0, y: 6 }, { type: 'command_buttons', x: 3, y: 6 }] },
  'health-monitor': { name: 'Health monitor', widgets: [{ type: 'sensor_matrix', x: 0, y: 0 }, { type: 'ekf_status', x: 5, y: 0 }, { type: 'vibration', x: 9, y: 0 }, { type: 'cpu_load', x: 13, y: 0 }, { type: 'vcc', x: 13, y: 2 }, { type: 'prearm_status', x: 9, y: 3 }, { type: 'compass_health', x: 0, y: 4 }, { type: 'fft', x: 4, y: 4 }, { type: 'alert_list', x: 10, y: 6 }] },
}
