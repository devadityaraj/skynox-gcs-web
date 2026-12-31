// AUTO-GENERATED from official MAVLink XML by scripts/gen-mavlink.ts. Do not edit.
/* eslint-disable */
export interface HEARTBEAT {
  custom_mode: number
  type: number
  autopilot: number
  base_mode: number
  system_status: number
  mavlink_version: number
}
export interface SYS_STATUS {
  onboard_control_sensors_present: number
  onboard_control_sensors_enabled: number
  onboard_control_sensors_health: number
  load: number
  voltage_battery: number
  current_battery: number
  drop_rate_comm: number
  errors_comm: number
  errors_count1: number
  errors_count2: number
  errors_count3: number
  errors_count4: number
  battery_remaining: number
  onboard_control_sensors_present_extended: number
  onboard_control_sensors_enabled_extended: number
  onboard_control_sensors_health_extended: number
}
export interface SYSTEM_TIME {
  time_unix_usec: number
  time_boot_ms: number
}
export interface PING {
  time_usec: number
  seq: number
  target_system: number
  target_component: number
}
export interface CHANGE_OPERATOR_CONTROL {
  target_system: number
  control_request: number
  version: number
  passkey: string
}
export interface CHANGE_OPERATOR_CONTROL_ACK {
  gcs_system_id: number
  control_request: number
  ack: number
}
export interface AUTH_KEY {
  key: string
}
export interface LINK_NODE_STATUS {
  timestamp: number
  tx_rate: number
  rx_rate: number
  messages_sent: number
  messages_received: number
  messages_lost: number
  rx_parse_err: number
  tx_overflows: number
  rx_overflows: number
  tx_buf: number
  rx_buf: number
}
export interface SET_MODE {
  custom_mode: number
  target_system: number
  base_mode: number
}
export interface PARAM_REQUEST_READ {
  param_index: number
  target_system: number
  target_component: number
  param_id: string
}
export interface PARAM_REQUEST_LIST {
  target_system: number
  target_component: number
}
export interface PARAM_VALUE {
  param_value: number
  param_count: number
  param_index: number
  param_id: string
  param_type: number
}
export interface PARAM_SET {
  param_value: number
  target_system: number
  target_component: number
  param_id: string
  param_type: number
}
export interface GPS_RAW_INT {
  time_usec: number
  lat: number
  lon: number
  alt: number
  eph: number
  epv: number
  vel: number
  cog: number
  fix_type: number
  satellites_visible: number
  alt_ellipsoid: number
  h_acc: number
  v_acc: number
  vel_acc: number
  hdg_acc: number
  yaw: number
}
export interface GPS_STATUS {
  satellites_visible: number
  satellite_prn: number[]
  satellite_used: number[]
  satellite_elevation: number[]
  satellite_azimuth: number[]
  satellite_snr: number[]
}
export interface SCALED_IMU {
  time_boot_ms: number
  xacc: number
  yacc: number
  zacc: number
  xgyro: number
  ygyro: number
  zgyro: number
  xmag: number
  ymag: number
  zmag: number
  temperature: number
}
export interface RAW_IMU {
  time_usec: number
  xacc: number
  yacc: number
  zacc: number
  xgyro: number
  ygyro: number
  zgyro: number
  xmag: number
  ymag: number
  zmag: number
  id: number
  temperature: number
}
export interface RAW_PRESSURE {
  time_usec: number
  press_abs: number
  press_diff1: number
  press_diff2: number
  temperature: number
}
export interface SCALED_PRESSURE {
  time_boot_ms: number
  press_abs: number
  press_diff: number
  temperature: number
  temperature_press_diff: number
}
export interface ATTITUDE {
  time_boot_ms: number
  roll: number
  pitch: number
  yaw: number
  rollspeed: number
  pitchspeed: number
  yawspeed: number
}
export interface ATTITUDE_QUATERNION {
  time_boot_ms: number
  q1: number
  q2: number
  q3: number
  q4: number
  rollspeed: number
  pitchspeed: number
  yawspeed: number
  repr_offset_q: number[]
}
export interface LOCAL_POSITION_NED {
  time_boot_ms: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
}
export interface GLOBAL_POSITION_INT {
  time_boot_ms: number
  lat: number
  lon: number
  alt: number
  relative_alt: number
  vx: number
  vy: number
  vz: number
  hdg: number
}
export interface RC_CHANNELS_SCALED {
  time_boot_ms: number
  chan1_scaled: number
  chan2_scaled: number
  chan3_scaled: number
  chan4_scaled: number
  chan5_scaled: number
  chan6_scaled: number
  chan7_scaled: number
  chan8_scaled: number
  port: number
  rssi: number
}
export interface RC_CHANNELS_RAW {
  time_boot_ms: number
  chan1_raw: number
  chan2_raw: number
  chan3_raw: number
  chan4_raw: number
  chan5_raw: number
  chan6_raw: number
  chan7_raw: number
  chan8_raw: number
  port: number
  rssi: number
}
export interface SERVO_OUTPUT_RAW {
  time_usec: number
  servo1_raw: number
  servo2_raw: number
  servo3_raw: number
  servo4_raw: number
  servo5_raw: number
  servo6_raw: number
  servo7_raw: number
  servo8_raw: number
  port: number
  servo9_raw: number
  servo10_raw: number
  servo11_raw: number
  servo12_raw: number
  servo13_raw: number
  servo14_raw: number
  servo15_raw: number
  servo16_raw: number
}
export interface MISSION_REQUEST_PARTIAL_LIST {
  start_index: number
  end_index: number
  target_system: number
  target_component: number
  mission_type: number
}
export interface MISSION_WRITE_PARTIAL_LIST {
  start_index: number
  end_index: number
  target_system: number
  target_component: number
  mission_type: number
}
export interface MISSION_ITEM {
  param1: number
  param2: number
  param3: number
  param4: number
  x: number
  y: number
  z: number
  seq: number
  command: number
  target_system: number
  target_component: number
  frame: number
  current: number
  autocontinue: number
  mission_type: number
}
export interface MISSION_REQUEST {
  seq: number
  target_system: number
  target_component: number
  mission_type: number
}
export interface MISSION_SET_CURRENT {
  seq: number
  target_system: number
  target_component: number
}
export interface MISSION_CURRENT {
  seq: number
  total: number
  mission_state: number
  mission_mode: number
  mission_id: number
  fence_id: number
  rally_points_id: number
}
export interface MISSION_REQUEST_LIST {
  target_system: number
  target_component: number
  mission_type: number
}
export interface MISSION_COUNT {
  count: number
  target_system: number
  target_component: number
  mission_type: number
  opaque_id: number
}
export interface MISSION_CLEAR_ALL {
  target_system: number
  target_component: number
  mission_type: number
}
export interface MISSION_ITEM_REACHED {
  seq: number
}
export interface MISSION_ACK {
  target_system: number
  target_component: number
  type: number
  mission_type: number
  opaque_id: number
}
export interface SET_GPS_GLOBAL_ORIGIN {
  latitude: number
  longitude: number
  altitude: number
  target_system: number
  time_usec: number
}
export interface GPS_GLOBAL_ORIGIN {
  latitude: number
  longitude: number
  altitude: number
  time_usec: number
}
export interface PARAM_MAP_RC {
  param_value0: number
  scale: number
  param_value_min: number
  param_value_max: number
  param_index: number
  target_system: number
  target_component: number
  param_id: string
  parameter_rc_channel_index: number
}
export interface MISSION_REQUEST_INT {
  seq: number
  target_system: number
  target_component: number
  mission_type: number
}
export interface SAFETY_SET_ALLOWED_AREA {
  p1x: number
  p1y: number
  p1z: number
  p2x: number
  p2y: number
  p2z: number
  target_system: number
  target_component: number
  frame: number
}
export interface SAFETY_ALLOWED_AREA {
  p1x: number
  p1y: number
  p1z: number
  p2x: number
  p2y: number
  p2z: number
  frame: number
}
export interface ATTITUDE_QUATERNION_COV {
  time_usec: number
  q: number[]
  rollspeed: number
  pitchspeed: number
  yawspeed: number
  covariance: number[]
}
export interface NAV_CONTROLLER_OUTPUT {
  nav_roll: number
  nav_pitch: number
  alt_error: number
  aspd_error: number
  xtrack_error: number
  nav_bearing: number
  target_bearing: number
  wp_dist: number
}
export interface GLOBAL_POSITION_INT_COV {
  time_usec: number
  lat: number
  lon: number
  alt: number
  relative_alt: number
  vx: number
  vy: number
  vz: number
  covariance: number[]
  estimator_type: number
}
export interface LOCAL_POSITION_NED_COV {
  time_usec: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  ax: number
  ay: number
  az: number
  covariance: number[]
  estimator_type: number
}
export interface RC_CHANNELS {
  time_boot_ms: number
  chan1_raw: number
  chan2_raw: number
  chan3_raw: number
  chan4_raw: number
  chan5_raw: number
  chan6_raw: number
  chan7_raw: number
  chan8_raw: number
  chan9_raw: number
  chan10_raw: number
  chan11_raw: number
  chan12_raw: number
  chan13_raw: number
  chan14_raw: number
  chan15_raw: number
  chan16_raw: number
  chan17_raw: number
  chan18_raw: number
  chancount: number
  rssi: number
}
export interface REQUEST_DATA_STREAM {
  req_message_rate: number
  target_system: number
  target_component: number
  req_stream_id: number
  start_stop: number
}
export interface DATA_STREAM {
  message_rate: number
  stream_id: number
  on_off: number
}
export interface MANUAL_CONTROL {
  x: number
  y: number
  z: number
  r: number
  buttons: number
  target: number
  buttons2: number
  enabled_extensions: number
  s: number
  t: number
  aux1: number
  aux2: number
  aux3: number
  aux4: number
  aux5: number
  aux6: number
}
export interface RC_CHANNELS_OVERRIDE {
  chan1_raw: number
  chan2_raw: number
  chan3_raw: number
  chan4_raw: number
  chan5_raw: number
  chan6_raw: number
  chan7_raw: number
  chan8_raw: number
  target_system: number
  target_component: number
  chan9_raw: number
  chan10_raw: number
  chan11_raw: number
  chan12_raw: number
  chan13_raw: number
  chan14_raw: number
  chan15_raw: number
  chan16_raw: number
  chan17_raw: number
  chan18_raw: number
}
export interface MISSION_ITEM_INT {
  param1: number
  param2: number
  param3: number
  param4: number
  x: number
  y: number
  z: number
  seq: number
  command: number
  target_system: number
  target_component: number
  frame: number
  current: number
  autocontinue: number
  mission_type: number
}
export interface VFR_HUD {
  airspeed: number
  groundspeed: number
  alt: number
  climb: number
  heading: number
  throttle: number
}
export interface COMMAND_INT {
  param1: number
  param2: number
  param3: number
  param4: number
  x: number
  y: number
  z: number
  command: number
  target_system: number
  target_component: number
  frame: number
  current: number
  autocontinue: number
}
export interface COMMAND_LONG {
  param1: number
  param2: number
  param3: number
  param4: number
  param5: number
  param6: number
  param7: number
  command: number
  target_system: number
  target_component: number
  confirmation: number
}
export interface COMMAND_ACK {
  command: number
  result: number
  progress: number
  result_param2: number
  target_system: number
  target_component: number
}
export interface COMMAND_CANCEL {
  command: number
  target_system: number
  target_component: number
}
export interface MANUAL_SETPOINT {
  time_boot_ms: number
  roll: number
  pitch: number
  yaw: number
  thrust: number
  mode_switch: number
  manual_override_switch: number
}
export interface SET_ATTITUDE_TARGET {
  time_boot_ms: number
  q: number[]
  body_roll_rate: number
  body_pitch_rate: number
  body_yaw_rate: number
  thrust: number
  target_system: number
  target_component: number
  type_mask: number
  thrust_body: number[]
}
export interface ATTITUDE_TARGET {
  time_boot_ms: number
  q: number[]
  body_roll_rate: number
  body_pitch_rate: number
  body_yaw_rate: number
  thrust: number
  type_mask: number
}
export interface SET_POSITION_TARGET_LOCAL_NED {
  time_boot_ms: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  afx: number
  afy: number
  afz: number
  yaw: number
  yaw_rate: number
  type_mask: number
  target_system: number
  target_component: number
  coordinate_frame: number
}
export interface POSITION_TARGET_LOCAL_NED {
  time_boot_ms: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  afx: number
  afy: number
  afz: number
  yaw: number
  yaw_rate: number
  type_mask: number
  coordinate_frame: number
}
export interface SET_POSITION_TARGET_GLOBAL_INT {
  time_boot_ms: number
  lat_int: number
  lon_int: number
  alt: number
  vx: number
  vy: number
  vz: number
  afx: number
  afy: number
  afz: number
  yaw: number
  yaw_rate: number
  type_mask: number
  target_system: number
  target_component: number
  coordinate_frame: number
}
export interface POSITION_TARGET_GLOBAL_INT {
  time_boot_ms: number
  lat_int: number
  lon_int: number
  alt: number
  vx: number
  vy: number
  vz: number
  afx: number
  afy: number
  afz: number
  yaw: number
  yaw_rate: number
  type_mask: number
  coordinate_frame: number
}
export interface LOCAL_POSITION_NED_SYSTEM_GLOBAL_OFFSET {
  time_boot_ms: number
  x: number
  y: number
  z: number
  roll: number
  pitch: number
  yaw: number
}
export interface HIL_STATE {
  time_usec: number
  roll: number
  pitch: number
  yaw: number
  rollspeed: number
  pitchspeed: number
  yawspeed: number
  lat: number
  lon: number
  alt: number
  vx: number
  vy: number
  vz: number
  xacc: number
  yacc: number
  zacc: number
}
export interface HIL_CONTROLS {
  time_usec: number
  roll_ailerons: number
  pitch_elevator: number
  yaw_rudder: number
  throttle: number
  aux1: number
  aux2: number
  aux3: number
  aux4: number
  mode: number
  nav_mode: number
}
export interface HIL_RC_INPUTS_RAW {
  time_usec: number
  chan1_raw: number
  chan2_raw: number
  chan3_raw: number
  chan4_raw: number
  chan5_raw: number
  chan6_raw: number
  chan7_raw: number
  chan8_raw: number
  chan9_raw: number
  chan10_raw: number
  chan11_raw: number
  chan12_raw: number
  rssi: number
}
export interface HIL_ACTUATOR_CONTROLS {
  time_usec: number
  flags: number
  controls: number[]
  mode: number
}
export interface OPTICAL_FLOW {
  time_usec: number
  flow_comp_m_x: number
  flow_comp_m_y: number
  ground_distance: number
  flow_x: number
  flow_y: number
  sensor_id: number
  quality: number
  flow_rate_x: number
  flow_rate_y: number
}
export interface GLOBAL_VISION_POSITION_ESTIMATE {
  usec: number
  x: number
  y: number
  z: number
  roll: number
  pitch: number
  yaw: number
  covariance: number[]
  reset_counter: number
}
export interface VISION_POSITION_ESTIMATE {
  usec: number
  x: number
  y: number
  z: number
  roll: number
  pitch: number
  yaw: number
  covariance: number[]
  reset_counter: number
}
export interface VISION_SPEED_ESTIMATE {
  usec: number
  x: number
  y: number
  z: number
  covariance: number[]
  reset_counter: number
}
export interface VICON_POSITION_ESTIMATE {
  usec: number
  x: number
  y: number
  z: number
  roll: number
  pitch: number
  yaw: number
  covariance: number[]
}
export interface HIGHRES_IMU {
  time_usec: number
  xacc: number
  yacc: number
  zacc: number
  xgyro: number
  ygyro: number
  zgyro: number
  xmag: number
  ymag: number
  zmag: number
  abs_pressure: number
  diff_pressure: number
  pressure_alt: number
  temperature: number
  fields_updated: number
  id: number
}
export interface OPTICAL_FLOW_RAD {
  time_usec: number
  integration_time_us: number
  integrated_x: number
  integrated_y: number
  integrated_xgyro: number
  integrated_ygyro: number
  integrated_zgyro: number
  time_delta_distance_us: number
  distance: number
  temperature: number
  sensor_id: number
  quality: number
}
export interface HIL_SENSOR {
  time_usec: number
  xacc: number
  yacc: number
  zacc: number
  xgyro: number
  ygyro: number
  zgyro: number
  xmag: number
  ymag: number
  zmag: number
  abs_pressure: number
  diff_pressure: number
  pressure_alt: number
  temperature: number
  fields_updated: number
  id: number
}
export interface SIM_STATE {
  q1: number
  q2: number
  q3: number
  q4: number
  roll: number
  pitch: number
  yaw: number
  xacc: number
  yacc: number
  zacc: number
  xgyro: number
  ygyro: number
  zgyro: number
  lat: number
  lon: number
  alt: number
  std_dev_horz: number
  std_dev_vert: number
  vn: number
  ve: number
  vd: number
  lat_int: number
  lon_int: number
}
export interface RADIO_STATUS {
  rxerrors: number
  fixed: number
  rssi: number
  remrssi: number
  txbuf: number
  noise: number
  remnoise: number
}
export interface FILE_TRANSFER_PROTOCOL {
  target_network: number
  target_system: number
  target_component: number
  payload: number[]
}
export interface TIMESYNC {
  tc1: number
  ts1: number
  target_system: number
  target_component: number
}
export interface CAMERA_TRIGGER {
  time_usec: number
  seq: number
}
export interface HIL_GPS {
  time_usec: number
  lat: number
  lon: number
  alt: number
  eph: number
  epv: number
  vel: number
  vn: number
  ve: number
  vd: number
  cog: number
  fix_type: number
  satellites_visible: number
  id: number
  yaw: number
}
export interface HIL_OPTICAL_FLOW {
  time_usec: number
  integration_time_us: number
  integrated_x: number
  integrated_y: number
  integrated_xgyro: number
  integrated_ygyro: number
  integrated_zgyro: number
  time_delta_distance_us: number
  distance: number
  temperature: number
  sensor_id: number
  quality: number
}
export interface HIL_STATE_QUATERNION {
  time_usec: number
  attitude_quaternion: number[]
  rollspeed: number
  pitchspeed: number
  yawspeed: number
  lat: number
  lon: number
  alt: number
  vx: number
  vy: number
  vz: number
  ind_airspeed: number
  true_airspeed: number
  xacc: number
  yacc: number
  zacc: number
}
export interface SCALED_IMU2 {
  time_boot_ms: number
  xacc: number
  yacc: number
  zacc: number
  xgyro: number
  ygyro: number
  zgyro: number
  xmag: number
  ymag: number
  zmag: number
  temperature: number
}
export interface LOG_REQUEST_LIST {
  start: number
  end: number
  target_system: number
  target_component: number
}
export interface LOG_ENTRY {
  time_utc: number
  size: number
  id: number
  num_logs: number
  last_log_num: number
}
export interface LOG_REQUEST_DATA {
  ofs: number
  count: number
  id: number
  target_system: number
  target_component: number
}
export interface LOG_DATA {
  ofs: number
  id: number
  count: number
  data: number[]
}
export interface LOG_ERASE {
  target_system: number
  target_component: number
}
export interface LOG_REQUEST_END {
  target_system: number
  target_component: number
}
export interface GPS_INJECT_DATA {
  target_system: number
  target_component: number
  len: number
  data: number[]
}
export interface GPS2_RAW {
  time_usec: number
  lat: number
  lon: number
  alt: number
  dgps_age: number
  eph: number
  epv: number
  vel: number
  cog: number
  fix_type: number
  satellites_visible: number
  dgps_numch: number
  yaw: number
  alt_ellipsoid: number
  h_acc: number
  v_acc: number
  vel_acc: number
  hdg_acc: number
}
export interface POWER_STATUS {
  Vcc: number
  Vservo: number
  flags: number
}
export interface SERIAL_CONTROL {
  baudrate: number
  timeout: number
  device: number
  flags: number
  count: number
  data: number[]
  target_system: number
  target_component: number
}
export interface GPS_RTK {
  time_last_baseline_ms: number
  tow: number
  baseline_a_mm: number
  baseline_b_mm: number
  baseline_c_mm: number
  accuracy: number
  iar_num_hypotheses: number
  wn: number
  rtk_receiver_id: number
  rtk_health: number
  rtk_rate: number
  nsats: number
  baseline_coords_type: number
}
export interface GPS2_RTK {
  time_last_baseline_ms: number
  tow: number
  baseline_a_mm: number
  baseline_b_mm: number
  baseline_c_mm: number
  accuracy: number
  iar_num_hypotheses: number
  wn: number
  rtk_receiver_id: number
  rtk_health: number
  rtk_rate: number
  nsats: number
  baseline_coords_type: number
}
export interface SCALED_IMU3 {
  time_boot_ms: number
  xacc: number
  yacc: number
  zacc: number
  xgyro: number
  ygyro: number
  zgyro: number
  xmag: number
  ymag: number
  zmag: number
  temperature: number
}
export interface DATA_TRANSMISSION_HANDSHAKE {
  size: number
  width: number
  height: number
  packets: number
  type: number
  payload: number
  jpg_quality: number
}
export interface ENCAPSULATED_DATA {
  seqnr: number
  data: number[]
}
export interface DISTANCE_SENSOR {
  time_boot_ms: number
  min_distance: number
  max_distance: number
  current_distance: number
  type: number
  id: number
  orientation: number
  covariance: number
  horizontal_fov: number
  vertical_fov: number
  quaternion: number[]
  signal_quality: number
}
export interface TERRAIN_REQUEST {
  mask: number
  lat: number
  lon: number
  grid_spacing: number
}
export interface TERRAIN_DATA {
  lat: number
  lon: number
  grid_spacing: number
  data: number[]
  gridbit: number
}
export interface TERRAIN_CHECK {
  lat: number
  lon: number
}
export interface TERRAIN_REPORT {
  lat: number
  lon: number
  terrain_height: number
  current_height: number
  spacing: number
  pending: number
  loaded: number
}
export interface SCALED_PRESSURE2 {
  time_boot_ms: number
  press_abs: number
  press_diff: number
  temperature: number
  temperature_press_diff: number
}
export interface ATT_POS_MOCAP {
  time_usec: number
  q: number[]
  x: number
  y: number
  z: number
  covariance: number[]
}
export interface SET_ACTUATOR_CONTROL_TARGET {
  time_usec: number
  controls: number[]
  group_mlx: number
  target_system: number
  target_component: number
}
export interface ACTUATOR_CONTROL_TARGET {
  time_usec: number
  controls: number[]
  group_mlx: number
}
export interface ALTITUDE {
  time_usec: number
  altitude_monotonic: number
  altitude_amsl: number
  altitude_local: number
  altitude_relative: number
  altitude_terrain: number
  bottom_clearance: number
}
export interface RESOURCE_REQUEST {
  request_id: number
  uri_type: number
  uri: number[]
  transfer_type: number
  storage: number[]
}
export interface SCALED_PRESSURE3 {
  time_boot_ms: number
  press_abs: number
  press_diff: number
  temperature: number
  temperature_press_diff: number
}
export interface FOLLOW_TARGET {
  timestamp: number
  custom_state: number
  lat: number
  lon: number
  alt: number
  vel: number[]
  acc: number[]
  attitude_q: number[]
  rates: number[]
  position_cov: number[]
  est_capabilities: number
}
export interface CONTROL_SYSTEM_STATE {
  time_usec: number
  x_acc: number
  y_acc: number
  z_acc: number
  x_vel: number
  y_vel: number
  z_vel: number
  x_pos: number
  y_pos: number
  z_pos: number
  airspeed: number
  vel_variance: number[]
  pos_variance: number[]
  q: number[]
  roll_rate: number
  pitch_rate: number
  yaw_rate: number
}
export interface BATTERY_STATUS {
  current_consumed: number
  energy_consumed: number
  temperature: number
  voltages: number[]
  current_battery: number
  id: number
  battery_function: number
  type: number
  battery_remaining: number
  time_remaining: number
  charge_state: number
  voltages_ext: number[]
  mode: number
  fault_bitmask: number
}
export interface AUTOPILOT_VERSION {
  capabilities: number
  uid: number
  flight_sw_version: number
  middleware_sw_version: number
  os_sw_version: number
  board_version: number
  vendor_id: number
  product_id: number
  flight_custom_version: number[]
  middleware_custom_version: number[]
  os_custom_version: number[]
  uid2: number[]
}
export interface LANDING_TARGET {
  time_usec: number
  angle_x: number
  angle_y: number
  distance: number
  size_x: number
  size_y: number
  target_num: number
  frame: number
  x: number
  y: number
  z: number
  q: number[]
  type: number
  position_valid: number
}
export interface SENSOR_OFFSETS {
  mag_declination: number
  raw_press: number
  raw_temp: number
  gyro_cal_x: number
  gyro_cal_y: number
  gyro_cal_z: number
  accel_cal_x: number
  accel_cal_y: number
  accel_cal_z: number
  mag_ofs_x: number
  mag_ofs_y: number
  mag_ofs_z: number
}
export interface SET_MAG_OFFSETS {
  mag_ofs_x: number
  mag_ofs_y: number
  mag_ofs_z: number
  target_system: number
  target_component: number
}
export interface MEMINFO {
  brkval: number
  freemem: number
  freemem32: number
}
export interface AP_ADC {
  adc1: number
  adc2: number
  adc3: number
  adc4: number
  adc5: number
  adc6: number
}
export interface DIGICAM_CONFIGURE {
  extra_value: number
  shutter_speed: number
  target_system: number
  target_component: number
  mode: number
  aperture: number
  iso: number
  exposure_type: number
  command_id: number
  engine_cut_off: number
  extra_param: number
}
export interface DIGICAM_CONTROL {
  extra_value: number
  target_system: number
  target_component: number
  session: number
  zoom_pos: number
  zoom_step: number
  focus_lock: number
  shot: number
  command_id: number
  extra_param: number
}
export interface MOUNT_CONFIGURE {
  target_system: number
  target_component: number
  mount_mode: number
  stab_roll: number
  stab_pitch: number
  stab_yaw: number
}
export interface MOUNT_CONTROL {
  input_a: number
  input_b: number
  input_c: number
  target_system: number
  target_component: number
  save_position: number
}
export interface MOUNT_STATUS {
  pointing_a: number
  pointing_b: number
  pointing_c: number
  target_system: number
  target_component: number
  mount_mode: number
}
export interface FENCE_POINT {
  lat: number
  lng: number
  target_system: number
  target_component: number
  idx: number
  count: number
}
export interface FENCE_FETCH_POINT {
  target_system: number
  target_component: number
  idx: number
}
export interface FENCE_STATUS {
  breach_time: number
  breach_count: number
  breach_status: number
  breach_type: number
  breach_mitigation: number
}
export interface AHRS {
  omegaIx: number
  omegaIy: number
  omegaIz: number
  accel_weight: number
  renorm_val: number
  error_rp: number
  error_yaw: number
}
export interface SIMSTATE {
  roll: number
  pitch: number
  yaw: number
  xacc: number
  yacc: number
  zacc: number
  xgyro: number
  ygyro: number
  zgyro: number
  lat: number
  lng: number
}
export interface HWSTATUS {
  Vcc: number
  I2Cerr: number
}
export interface RADIO {
  rxerrors: number
  fixed: number
  rssi: number
  remrssi: number
  txbuf: number
  noise: number
  remnoise: number
}
export interface LIMITS_STATUS {
  last_trigger: number
  last_action: number
  last_recovery: number
  last_clear: number
  breach_count: number
  limits_state: number
  mods_enabled: number
  mods_required: number
  mods_triggered: number
}
export interface WIND {
  direction: number
  speed: number
  speed_z: number
}
export interface DATA16 {
  type: number
  len: number
  data: number[]
}
export interface DATA32 {
  type: number
  len: number
  data: number[]
}
export interface DATA64 {
  type: number
  len: number
  data: number[]
}
export interface DATA96 {
  type: number
  len: number
  data: number[]
}
export interface RANGEFINDER {
  distance: number
  voltage: number
}
export interface AIRSPEED_AUTOCAL {
  vx: number
  vy: number
  vz: number
  diff_pressure: number
  EAS2TAS: number
  ratio: number
  state_x: number
  state_y: number
  state_z: number
  Pax: number
  Pby: number
  Pcz: number
}
export interface RALLY_POINT {
  lat: number
  lng: number
  alt: number
  break_alt: number
  land_dir: number
  target_system: number
  target_component: number
  idx: number
  count: number
  flags: number
}
export interface RALLY_FETCH_POINT {
  target_system: number
  target_component: number
  idx: number
}
export interface COMPASSMOT_STATUS {
  current: number
  CompensationX: number
  CompensationY: number
  CompensationZ: number
  throttle: number
  interference: number
}
export interface AHRS2 {
  roll: number
  pitch: number
  yaw: number
  altitude: number
  lat: number
  lng: number
}
export interface CAMERA_STATUS {
  time_usec: number
  p1: number
  p2: number
  p3: number
  p4: number
  img_idx: number
  target_system: number
  cam_idx: number
  event_id: number
}
export interface CAMERA_FEEDBACK {
  time_usec: number
  lat: number
  lng: number
  alt_msl: number
  alt_rel: number
  roll: number
  pitch: number
  yaw: number
  foc_len: number
  img_idx: number
  target_system: number
  cam_idx: number
  flags: number
  completed_captures: number
}
export interface BATTERY2 {
  voltage: number
  current_battery: number
}
export interface AHRS3 {
  roll: number
  pitch: number
  yaw: number
  altitude: number
  lat: number
  lng: number
  v1: number
  v2: number
  v3: number
  v4: number
}
export interface AUTOPILOT_VERSION_REQUEST {
  target_system: number
  target_component: number
}
export interface REMOTE_LOG_DATA_BLOCK {
  seqno: number
  target_system: number
  target_component: number
  data: number[]
}
export interface REMOTE_LOG_BLOCK_STATUS {
  seqno: number
  target_system: number
  target_component: number
  status: number
}
export interface LED_CONTROL {
  target_system: number
  target_component: number
  instance: number
  pattern: number
  custom_len: number
  custom_bytes: number[]
}
export interface MAG_CAL_PROGRESS {
  direction_x: number
  direction_y: number
  direction_z: number
  compass_id: number
  cal_mask: number
  cal_status: number
  attempt: number
  completion_pct: number
  completion_mask: number[]
}
export interface MAG_CAL_REPORT {
  fitness: number
  ofs_x: number
  ofs_y: number
  ofs_z: number
  diag_x: number
  diag_y: number
  diag_z: number
  offdiag_x: number
  offdiag_y: number
  offdiag_z: number
  compass_id: number
  cal_mask: number
  cal_status: number
  autosaved: number
  orientation_confidence: number
  old_orientation: number
  new_orientation: number
  scale_factor: number
}
export interface EKF_STATUS_REPORT {
  velocity_variance: number
  pos_horiz_variance: number
  pos_vert_variance: number
  compass_variance: number
  terrain_alt_variance: number
  flags: number
  airspeed_variance: number
}
export interface PID_TUNING {
  desired: number
  achieved: number
  FF: number
  P: number
  I: number
  D: number
  axis: number
  SRate: number
  PDmod: number
}
export interface DEEPSTALL {
  landing_lat: number
  landing_lon: number
  path_lat: number
  path_lon: number
  arc_entry_lat: number
  arc_entry_lon: number
  altitude: number
  expected_travel_distance: number
  cross_track_error: number
  stage: number
}
export interface GIMBAL_REPORT {
  delta_time: number
  delta_angle_x: number
  delta_angle_y: number
  delta_angle_z: number
  delta_velocity_x: number
  delta_velocity_y: number
  delta_velocity_z: number
  joint_roll: number
  joint_el: number
  joint_az: number
  target_system: number
  target_component: number
}
export interface GIMBAL_CONTROL {
  demanded_rate_x: number
  demanded_rate_y: number
  demanded_rate_z: number
  target_system: number
  target_component: number
}
export interface GIMBAL_TORQUE_CMD_REPORT {
  rl_torque_cmd: number
  el_torque_cmd: number
  az_torque_cmd: number
  target_system: number
  target_component: number
}
export interface GOPRO_HEARTBEAT {
  status: number
  capture_mode: number
  flags: number
}
export interface GOPRO_GET_REQUEST {
  target_system: number
  target_component: number
  cmd_id: number
}
export interface GOPRO_GET_RESPONSE {
  cmd_id: number
  status: number
  value: number[]
}
export interface GOPRO_SET_REQUEST {
  target_system: number
  target_component: number
  cmd_id: number
  value: number[]
}
export interface GOPRO_SET_RESPONSE {
  cmd_id: number
  status: number
}
export interface COMMAND_INT_STAMPED {
  vehicle_timestamp: number
  utc_time: number
  param1: number
  param2: number
  param3: number
  param4: number
  x: number
  y: number
  z: number
  command: number
  target_system: number
  target_component: number
  frame: number
  current: number
  autocontinue: number
}
export interface COMMAND_LONG_STAMPED {
  vehicle_timestamp: number
  utc_time: number
  param1: number
  param2: number
  param3: number
  param4: number
  param5: number
  param6: number
  param7: number
  command: number
  target_system: number
  target_component: number
  confirmation: number
}
export interface EFI_STATUS {
  ecu_index: number
  rpm: number
  fuel_consumed: number
  fuel_flow: number
  engine_load: number
  throttle_position: number
  spark_dwell_time: number
  barometric_pressure: number
  intake_manifold_pressure: number
  intake_manifold_temperature: number
  cylinder_head_temperature: number
  ignition_timing: number
  injection_time: number
  exhaust_gas_temperature: number
  throttle_out: number
  pt_compensation: number
  health: number
  ignition_voltage: number
  fuel_pressure: number
}
export interface RPM {
  rpm1: number
  rpm2: number
}
export interface ESTIMATOR_STATUS {
  time_usec: number
  vel_ratio: number
  pos_horiz_ratio: number
  pos_vert_ratio: number
  mag_ratio: number
  hagl_ratio: number
  tas_ratio: number
  pos_horiz_accuracy: number
  pos_vert_accuracy: number
  flags: number
}
export interface WIND_COV {
  time_usec: number
  wind_x: number
  wind_y: number
  wind_z: number
  var_horiz: number
  var_vert: number
  wind_alt: number
  horiz_accuracy: number
  vert_accuracy: number
}
export interface GPS_INPUT {
  time_usec: number
  time_week_ms: number
  lat: number
  lon: number
  alt: number
  hdop: number
  vdop: number
  vn: number
  ve: number
  vd: number
  speed_accuracy: number
  horiz_accuracy: number
  vert_accuracy: number
  ignore_flags: number
  time_week: number
  gps_id: number
  fix_type: number
  satellites_visible: number
  yaw: number
}
export interface GPS_RTCM_DATA {
  flags: number
  len: number
  data: number[]
}
export interface HIGH_LATENCY {
  custom_mode: number
  latitude: number
  longitude: number
  roll: number
  pitch: number
  heading: number
  heading_sp: number
  altitude_amsl: number
  altitude_sp: number
  wp_distance: number
  base_mode: number
  landed_state: number
  throttle: number
  airspeed: number
  airspeed_sp: number
  groundspeed: number
  climb_rate: number
  gps_nsat: number
  gps_fix_type: number
  battery_remaining: number
  temperature: number
  temperature_air: number
  failsafe: number
  wp_num: number
}
export interface HIGH_LATENCY2 {
  timestamp: number
  latitude: number
  longitude: number
  custom_mode: number
  altitude: number
  target_altitude: number
  target_distance: number
  wp_num: number
  failure_flags: number
  type: number
  autopilot: number
  heading: number
  target_heading: number
  throttle: number
  airspeed: number
  airspeed_sp: number
  groundspeed: number
  windspeed: number
  wind_heading: number
  eph: number
  epv: number
  temperature_air: number
  climb_rate: number
  battery: number
  custom0: number
  custom1: number
  custom2: number
}
export interface VIBRATION {
  time_usec: number
  vibration_x: number
  vibration_y: number
  vibration_z: number
  clipping_0: number
  clipping_1: number
  clipping_2: number
}
export interface HOME_POSITION {
  latitude: number
  longitude: number
  altitude: number
  x: number
  y: number
  z: number
  q: number[]
  approach_x: number
  approach_y: number
  approach_z: number
  time_usec: number
}
export interface SET_HOME_POSITION {
  latitude: number
  longitude: number
  altitude: number
  x: number
  y: number
  z: number
  q: number[]
  approach_x: number
  approach_y: number
  approach_z: number
  target_system: number
  time_usec: number
}
export interface MESSAGE_INTERVAL {
  interval_us: number
  message_id: number
}
export interface EXTENDED_SYS_STATE {
  vtol_state: number
  landed_state: number
}
export interface ADSB_VEHICLE {
  ICAO_address: number
  lat: number
  lon: number
  altitude: number
  heading: number
  hor_velocity: number
  ver_velocity: number
  flags: number
  squawk: number
  altitude_type: number
  callsign: string
  emitter_type: number
  tslc: number
}
export interface COLLISION {
  id: number
  time_to_minimum_delta: number
  altitude_minimum_delta: number
  horizontal_minimum_delta: number
  src: number
  action: number
  threat_level: number
}
export interface V2_EXTENSION {
  message_type: number
  target_network: number
  target_system: number
  target_component: number
  payload: number[]
}
export interface MEMORY_VECT {
  address: number
  ver: number
  type: number
  value: number[]
}
export interface DEBUG_VECT {
  time_usec: number
  x: number
  y: number
  z: number
  name: string
}
export interface NAMED_VALUE_FLOAT {
  time_boot_ms: number
  value: number
  name: string
}
export interface NAMED_VALUE_INT {
  time_boot_ms: number
  value: number
  name: string
}
export interface STATUSTEXT {
  severity: number
  text: string
  id: number
  chunk_seq: number
}
export interface DEBUG {
  time_boot_ms: number
  value: number
  ind: number
}
export interface SETUP_SIGNING {
  initial_timestamp: number
  target_system: number
  target_component: number
  secret_key: number[]
}
export interface BUTTON_CHANGE {
  time_boot_ms: number
  last_change_ms: number
  state: number
}
export interface PLAY_TUNE {
  target_system: number
  target_component: number
  tune: string
  tune2: string
}
export interface CAMERA_INFORMATION {
  time_boot_ms: number
  firmware_version: number
  focal_length: number
  sensor_size_h: number
  sensor_size_v: number
  flags: number
  resolution_h: number
  resolution_v: number
  cam_definition_version: number
  vendor_name: number[]
  model_name: number[]
  lens_id: number
  cam_definition_uri: string
  gimbal_device_id: number
  camera_device_id: number
}
export interface CAMERA_SETTINGS {
  time_boot_ms: number
  mode_id: number
  zoomLevel: number
  focusLevel: number
  camera_device_id: number
}
export interface STORAGE_INFORMATION {
  time_boot_ms: number
  total_capacity: number
  used_capacity: number
  available_capacity: number
  read_speed: number
  write_speed: number
  storage_id: number
  storage_count: number
  status: number
  type: number
  name: string
  storage_usage: number
}
export interface CAMERA_CAPTURE_STATUS {
  time_boot_ms: number
  image_interval: number
  recording_time_ms: number
  available_capacity: number
  image_status: number
  video_status: number
  image_count: number
  camera_device_id: number
}
export interface CAMERA_IMAGE_CAPTURED {
  time_utc: number
  time_boot_ms: number
  lat: number
  lon: number
  alt: number
  relative_alt: number
  q: number[]
  image_index: number
  camera_id: number
  capture_result: number
  file_url: string
}
export interface FLIGHT_INFORMATION {
  arming_time_utc: number
  takeoff_time_utc: number
  flight_uuid: number
  time_boot_ms: number
  landing_time: number
}
export interface MOUNT_ORIENTATION {
  time_boot_ms: number
  roll: number
  pitch: number
  yaw: number
  yaw_absolute: number
}
export interface LOGGING_DATA {
  sequence: number
  target_system: number
  target_component: number
  length: number
  first_message_offset: number
  data: number[]
}
export interface LOGGING_DATA_ACKED {
  sequence: number
  target_system: number
  target_component: number
  length: number
  first_message_offset: number
  data: number[]
}
export interface LOGGING_ACK {
  sequence: number
  target_system: number
  target_component: number
}
export interface VIDEO_STREAM_INFORMATION {
  framerate: number
  bitrate: number
  flags: number
  resolution_h: number
  resolution_v: number
  rotation: number
  hfov: number
  stream_id: number
  count: number
  type: number
  name: string
  uri: string
  encoding: number
  camera_device_id: number
  vfov: number
}
export interface VIDEO_STREAM_STATUS {
  framerate: number
  bitrate: number
  flags: number
  resolution_h: number
  resolution_v: number
  rotation: number
  hfov: number
  stream_id: number
  camera_device_id: number
  vfov: number
}
export interface CAMERA_FOV_STATUS {
  time_boot_ms: number
  lat_camera: number
  lon_camera: number
  alt_camera: number
  lat_image: number
  lon_image: number
  alt_image: number
  q: number[]
  hfov: number
  vfov: number
  camera_device_id: number
  stream_id: number
}
export interface CAMERA_TRACKING_IMAGE_STATUS {
  point_x: number
  point_y: number
  radius: number
  rec_top_x: number
  rec_top_y: number
  rec_bottom_x: number
  rec_bottom_y: number
  tracking_status: number
  tracking_mode: number
  target_data: number
  camera_device_id: number
}
export interface CAMERA_TRACKING_GEO_STATUS {
  lat: number
  lon: number
  alt: number
  h_acc: number
  v_acc: number
  vel_n: number
  vel_e: number
  vel_d: number
  vel_acc: number
  dist: number
  hdg: number
  hdg_acc: number
  tracking_status: number
  camera_device_id: number
}
export interface CAMERA_THERMAL_RANGE {
  time_boot_ms: number
  max: number
  max_point_x: number
  max_point_y: number
  min: number
  min_point_x: number
  min_point_y: number
  stream_id: number
  camera_device_id: number
}
export interface GIMBAL_MANAGER_INFORMATION {
  time_boot_ms: number
  cap_flags: number
  roll_min: number
  roll_max: number
  pitch_min: number
  pitch_max: number
  yaw_min: number
  yaw_max: number
  gimbal_device_id: number
}
export interface GIMBAL_MANAGER_STATUS {
  time_boot_ms: number
  flags: number
  gimbal_device_id: number
  primary_control_sysid: number
  primary_control_compid: number
  secondary_control_sysid: number
  secondary_control_compid: number
}
export interface GIMBAL_MANAGER_SET_ATTITUDE {
  flags: number
  q: number[]
  angular_velocity_x: number
  angular_velocity_y: number
  angular_velocity_z: number
  target_system: number
  target_component: number
  gimbal_device_id: number
}
export interface GIMBAL_DEVICE_INFORMATION {
  uid: number
  time_boot_ms: number
  firmware_version: number
  hardware_version: number
  roll_min: number
  roll_max: number
  pitch_min: number
  pitch_max: number
  yaw_min: number
  yaw_max: number
  cap_flags: number
  custom_cap_flags: number
  vendor_name: string
  model_name: string
  custom_name: string
  gimbal_device_id: number
  cap_flags2: number
}
export interface GIMBAL_DEVICE_SET_ATTITUDE {
  q: number[]
  angular_velocity_x: number
  angular_velocity_y: number
  angular_velocity_z: number
  flags: number
  target_system: number
  target_component: number
}
export interface GIMBAL_DEVICE_ATTITUDE_STATUS {
  time_boot_ms: number
  q: number[]
  angular_velocity_x: number
  angular_velocity_y: number
  angular_velocity_z: number
  failure_flags: number
  flags: number
  target_system: number
  target_component: number
  delta_yaw: number
  delta_yaw_velocity: number
  gimbal_device_id: number
}
export interface AUTOPILOT_STATE_FOR_GIMBAL_DEVICE {
  time_boot_us: number
  q: number[]
  q_estimated_delay_us: number
  vx: number
  vy: number
  vz: number
  v_estimated_delay_us: number
  feed_forward_angular_velocity_z: number
  estimator_status: number
  target_system: number
  target_component: number
  landed_state: number
  angular_velocity_z: number
}
export interface GIMBAL_MANAGER_SET_PITCHYAW {
  flags: number
  pitch: number
  yaw: number
  pitch_rate: number
  yaw_rate: number
  target_system: number
  target_component: number
  gimbal_device_id: number
}
export interface GIMBAL_MANAGER_SET_MANUAL_CONTROL {
  flags: number
  pitch: number
  yaw: number
  pitch_rate: number
  yaw_rate: number
  target_system: number
  target_component: number
  gimbal_device_id: number
}
export interface ESC_INFO {
  time_usec: number
  error_count: number[]
  counter: number
  failure_flags: number[]
  temperature: number[]
  index: number
  count: number
  connection_type: number
  info: number
}
export interface ESC_STATUS {
  time_usec: number
  rpm: number[]
  voltage: number[]
  current: number[]
  index: number
}
export interface ESC_EEPROM {
  write_mask: number[]
  target_system: number
  target_component: number
  firmware: number
  msg_index: number
  msg_count: number
  esc_index: number
  length: number
  data: number[]
}
export interface AIRSPEED {
  airspeed: number
  raw_press: number
  temperature: number
  id: number
  flags: number
}
export interface GLOBAL_POSITION_SENSOR {
  time_usec: number
  processing_time: number
  lat: number
  lon: number
  alt_ellipsoid: number
  alt: number
  eph: number
  epv: number
  target_system: number
  target_component: number
  id: number
  source: number
  flags: number
}
export interface WIFI_CONFIG_AP {
  ssid: string
  password: string
  mode: number
  response: number
}
export interface PROTOCOL_VERSION {
  version: number
  min_version: number
  max_version: number
  spec_version_hash: number[]
  library_version_hash: number[]
}
export interface AIS_VESSEL {
  MMSI: number
  lat: number
  lon: number
  COG: number
  heading: number
  velocity: number
  dimension_bow: number
  dimension_stern: number
  tslc: number
  flags: number
  turn_rate: number
  navigational_status: number
  type: number
  dimension_port: number
  dimension_starboard: number
  callsign: string
  name: string
}
export interface UAVCAN_NODE_STATUS {
  time_usec: number
  uptime_sec: number
  vendor_specific_status_code: number
  health: number
  mode: number
  sub_mode: number
}
export interface UAVCAN_NODE_INFO {
  time_usec: number
  uptime_sec: number
  sw_vcs_commit: number
  name: string
  hw_version_major: number
  hw_version_minor: number
  hw_unique_id: number[]
  sw_version_major: number
  sw_version_minor: number
}
export interface PARAM_EXT_REQUEST_READ {
  param_index: number
  target_system: number
  target_component: number
  param_id: string
}
export interface PARAM_EXT_REQUEST_LIST {
  target_system: number
  target_component: number
}
export interface PARAM_EXT_VALUE {
  param_count: number
  param_index: number
  param_id: string
  param_value: string
  param_type: number
}
export interface PARAM_EXT_SET {
  target_system: number
  target_component: number
  param_id: string
  param_value: string
  param_type: number
}
export interface PARAM_EXT_ACK {
  param_id: string
  param_value: string
  param_type: number
  param_result: number
}
export interface OBSTACLE_DISTANCE {
  time_usec: number
  distances: number[]
  min_distance: number
  max_distance: number
  sensor_type: number
  increment: number
  increment_f: number
  angle_offset: number
  frame: number
}
export interface ODOMETRY {
  time_usec: number
  x: number
  y: number
  z: number
  q: number[]
  vx: number
  vy: number
  vz: number
  rollspeed: number
  pitchspeed: number
  yawspeed: number
  pose_covariance: number[]
  velocity_covariance: number[]
  frame_id: number
  child_frame_id: number
  reset_counter: number
  estimator_type: number
  quality: number
}
export interface TRAJECTORY_REPRESENTATION_WAYPOINTS {
  time_usec: number
  pos_x: number[]
  pos_y: number[]
  pos_z: number[]
  vel_x: number[]
  vel_y: number[]
  vel_z: number[]
  acc_x: number[]
  acc_y: number[]
  acc_z: number[]
  pos_yaw: number[]
  vel_yaw: number[]
  command: number[]
  valid_points: number
}
export interface TRAJECTORY_REPRESENTATION_BEZIER {
  time_usec: number
  pos_x: number[]
  pos_y: number[]
  pos_z: number[]
  delta: number[]
  pos_yaw: number[]
  valid_points: number
}
export interface CELLULAR_STATUS {
  mcc: number
  mnc: number
  lac: number
  status: number
  failure_reason: number
  type: number
  quality: number
  id: number
  link_tx_rate: number
  link_rx_rate: number
  cell_tower_id: string
  band_number: number
  band_frequency: number
  channel_number: number
  rx_level: number
  tx_level: number
  rx_quality: number
  sinr: number
}
export interface ISBD_LINK_STATUS {
  timestamp: number
  last_heartbeat: number
  failed_sessions: number
  successful_sessions: number
  signal_quality: number
  ring_pending: number
  tx_session_pending: number
  rx_session_pending: number
}
export interface CELLULAR_CONFIG {
  enable_lte: number
  enable_pin: number
  pin: string
  new_pin: string
  apn: string
  puk: string
  roaming: number
  response: number
}
export interface RAW_RPM {
  frequency: number
  index: number
}
export interface UTM_GLOBAL_POSITION {
  time: number
  lat: number
  lon: number
  alt: number
  relative_alt: number
  next_lat: number
  next_lon: number
  next_alt: number
  vx: number
  vy: number
  vz: number
  h_acc: number
  v_acc: number
  vel_acc: number
  update_rate: number
  uas_id: number[]
  flight_state: number
  flags: number
}
export interface PARAM_ERROR {
  param_index: number
  target_system: number
  target_component: number
  param_id: string
  error: number
}
export interface DEBUG_FLOAT_ARRAY {
  time_usec: number
  array_id: number
  name: string
  data: number[]
}
export interface SET_VELOCITY_LIMITS {
  horizontal_speed_limit: number
  vertical_speed_limit: number
  yaw_rate_limit: number
  target_system: number
  target_component: number
}
export interface VELOCITY_LIMITS {
  horizontal_speed_limit: number
  vertical_speed_limit: number
  yaw_rate_limit: number
}
export interface ORBIT_EXECUTION_STATUS {
  time_usec: number
  radius: number
  x: number
  y: number
  z: number
  frame: number
}
export interface FIGURE_EIGHT_EXECUTION_STATUS {
  time_usec: number
  major_radius: number
  minor_radius: number
  orientation: number
  x: number
  y: number
  z: number
  frame: number
}
export interface BATTERY_STATUS_V2 {
  voltage: number
  current: number
  capacity_consumed: number
  capacity_remaining: number
  state_of_charge: number
  status_flags: number
  temperature: number
  id: number
}
export interface SMART_BATTERY_INFO {
  capacity_full_specification: number
  capacity_full: number
  cycle_count: number
  weight: number
  discharge_minimum_voltage: number
  charging_minimum_voltage: number
  resting_minimum_voltage: number
  id: number
  battery_function: number
  type: number
  serial_number: string
  device_name: string
  charging_maximum_voltage: number
  cells_in_series: number
  discharge_maximum_current: number
  discharge_maximum_burst_current: number
  manufacture_date: string
}
export interface FUEL_STATUS {
  maximum_fuel: number
  consumed_fuel: number
  remaining_fuel: number
  flow_rate: number
  temperature: number
  fuel_type: number
  id: number
  percent_remaining: number
}
export interface BATTERY_INFO {
  discharge_minimum_voltage: number
  charging_minimum_voltage: number
  resting_minimum_voltage: number
  charging_maximum_voltage: number
  charging_maximum_current: number
  nominal_voltage: number
  discharge_maximum_current: number
  discharge_maximum_burst_current: number
  design_capacity: number
  full_charge_capacity: number
  cycle_count: number
  weight: number
  id: number
  battery_function: number
  type: number
  state_of_health: number
  cells_in_series: number
  manufacture_date: string
  serial_number: string
  name: string
}
export interface GENERATOR_STATUS {
  status: number
  battery_current: number
  load_current: number
  power_generated: number
  bus_voltage: number
  bat_current_setpoint: number
  runtime: number
  time_until_maintenance: number
  generator_speed: number
  rectifier_temperature: number
  generator_temperature: number
}
export interface ACTUATOR_OUTPUT_STATUS {
  time_usec: number
  active: number
  actuator: number[]
}
export interface RELAY_STATUS {
  time_boot_ms: number
  on: number
  present: number
}
export interface TIME_ESTIMATE_TO_TARGET {
  safe_return: number
  land: number
  mission_next_item: number
  mission_end: number
  commanded_action: number
}
export interface TUNNEL {
  payload_type: number
  target_system: number
  target_component: number
  payload_length: number
  payload: number[]
}
export interface CAN_FRAME {
  id: number
  target_system: number
  target_component: number
  bus: number
  len: number
  data: number[]
}
export interface CANFD_FRAME {
  id: number
  target_system: number
  target_component: number
  bus: number
  len: number
  data: number[]
}
export interface CAN_FILTER_MODIFY {
  ids: number[]
  target_system: number
  target_component: number
  bus: number
  operation: number
  num_ids: number
}
export interface ONBOARD_COMPUTER_STATUS {
  time_usec: number
  uptime: number
  ram_usage: number
  ram_total: number
  storage_type: number[]
  storage_usage: number[]
  storage_total: number[]
  link_type: number[]
  link_tx_rate: number[]
  link_rx_rate: number[]
  link_tx_max: number[]
  link_rx_max: number[]
  fan_speed: number[]
  type: number
  cpu_cores: number[]
  cpu_combined: number[]
  gpu_cores: number[]
  gpu_combined: number[]
  temperature_board: number
  temperature_core: number[]
  status_flags: number
}
export interface COMPONENT_INFORMATION {
  time_boot_ms: number
  general_metadata_file_crc: number
  peripherals_metadata_file_crc: number
  general_metadata_uri: string
  peripherals_metadata_uri: string
}
export interface COMPONENT_INFORMATION_BASIC {
  capabilities: number
  time_boot_ms: number
  time_manufacture_s: number
  vendor_name: string
  model_name: string
  software_version: string
  hardware_version: string
  serial_number: string
}
export interface COMPONENT_METADATA {
  time_boot_ms: number
  file_crc: number
  uri: string
}
export interface PLAY_TUNE_V2 {
  format: number
  target_system: number
  target_component: number
  tune: string
}
export interface SUPPORTED_TUNES {
  format: number
  target_system: number
  target_component: number
}
export interface EVENT {
  id: number
  event_time_boot_ms: number
  sequence: number
  destination_component: number
  destination_system: number
  log_levels: number
  arguments: number[]
}
export interface CURRENT_EVENT_SEQUENCE {
  sequence: number
  flags: number
}
export interface REQUEST_EVENT {
  first_sequence: number
  last_sequence: number
  target_system: number
  target_component: number
}
export interface RESPONSE_EVENT_ERROR {
  sequence: number
  sequence_oldest_available: number
  target_system: number
  target_component: number
  reason: number
}
export interface GROUP_START {
  time_usec: number
  group_id: number
  mission_checksum: number
}
export interface GROUP_END {
  time_usec: number
  group_id: number
  mission_checksum: number
}
export interface RADIO_RC_CHANNELS {
  time_last_update_ms: number
  flags: number
  target_system: number
  target_component: number
  count: number
  channels: number[]
}
export interface RC_CHANNELS_OVERRIDE_V2 {
  active_mask: number
  target_system: number
  target_component: number
  channels: number[]
}
export interface AVAILABLE_MODES {
  custom_mode: number
  properties: number
  number_modes: number
  mode_index: number
  standard_mode: number
  mode_name: string
  seq: number
}
export interface CURRENT_MODE {
  custom_mode: number
  intended_custom_mode: number
  standard_mode: number
}
export interface AVAILABLE_MODES_MONITOR {
  seq: number
}
export interface ILLUMINATOR_STATUS {
  uptime_ms: number
  error_status: number
  brightness: number
  strobe_period: number
  strobe_duty_cycle: number
  temp_c: number
  min_strobe_period: number
  max_strobe_period: number
  enable: number
  mode_bitmask: number
  mode: number
}
export interface GNSS_INTEGRITY {
  system_errors: number
  raim_hfom: number
  raim_vfom: number
  id: number
  authentication_state: number
  jamming_state: number
  spoofing_state: number
  raim_state: number
  corrections_quality: number
  system_status_summary: number
  gnss_signal_quality: number
  post_processing_quality: number
}
export interface EFI_PERFORMANCE {
  status_flags: number
  fuel_mass_rate: number
  commanded_rpm: number
  engine_runtime: number
  boost_pressure: number
  coolant_pressure: number
  fuel_pump_voltage: number
  fuel_pump_current: number
  ecu_supply_voltage: number
  ecu_current: number
  ecu_temperature: number
  servo_supply_voltage: number
  engine_torque: number
  ecu_index: number
  fuel_pump_duty_cycle: number
  ecu_cpu_load: number
  servo_output_level: number
  water_pump_duty_cycle: number
  injector_duty_cycle: number
  error_memory_count: number
}
export interface TARGET_ABSOLUTE {
  timestamp: number
  lat: number
  lon: number
  alt: number
  vel: number[]
  acc: number[]
  q_target: number[]
  rates: number[]
  position_std: number[]
  vel_std: number[]
  acc_std: number[]
  id: number
  sensor_capabilities: number
}
export interface TARGET_RELATIVE {
  timestamp: number
  x: number
  y: number
  z: number
  pos_std: number[]
  yaw_std: number
  q_target: number[]
  q_sensor: number[]
  id: number
  frame: number
  type: number
}
export interface CONTROL_STATUS {
  flags: number
  gcs_main: number
  gcs_secondary: number[]
}
export interface RANGING_BEACON {
  time_usec: number
  range: number
  lat: number
  lon: number
  alt: number
  hacc_est: number
  vacc_est: number
  range_accuracy: number
  beacon_id: number
  carrier_freq: number
  target_system: number
  target_component: number
  alt_type: number
  sequence: number
  status: number
}
export interface ESTIMATOR_SENSOR_FUSION_STATUS {
  test_ratio: number[]
  intended: number[]
  active: number[]
}
export interface MANUAL_INPUT_STATUS {
  source: number
  sender_system_id: number
  sender_component_id: number
}
export interface DISTANCE_SENSOR_INFO {
  min_distance: number
  max_distance: number
  horizontal_fov: number
  vertical_fov: number
  id: number
  type: number
  orientation: number
  quaternion: number[]
}
export interface DISTANCE_SENSOR_V2 {
  time_boot_ms: number
  distance: number
  id: number
  signal_quality: number
}
export interface SENS_POWER {
  adc121_vspb_volt: number
  adc121_cspb_amp: number
  adc121_cs1_amp: number
  adc121_cs2_amp: number
}
export interface SENS_MPPT {
  mppt_timestamp: number
  mppt1_volt: number
  mppt1_amp: number
  mppt2_volt: number
  mppt2_amp: number
  mppt3_volt: number
  mppt3_amp: number
  mppt1_pwm: number
  mppt2_pwm: number
  mppt3_pwm: number
  mppt1_status: number
  mppt2_status: number
  mppt3_status: number
}
export interface ASLCTRL_DATA {
  timestamp: number
  h: number
  hRef: number
  hRef_t: number
  PitchAngle: number
  PitchAngleRef: number
  q: number
  qRef: number
  uElev: number
  uThrot: number
  uThrot2: number
  nZ: number
  AirspeedRef: number
  YawAngle: number
  YawAngleRef: number
  RollAngle: number
  RollAngleRef: number
  p: number
  pRef: number
  r: number
  rRef: number
  uAil: number
  uRud: number
  aslctrl_mode: number
  SpoilersEngaged: number
}
export interface ASLCTRL_DEBUG {
  i32_1: number
  f_1: number
  f_2: number
  f_3: number
  f_4: number
  f_5: number
  f_6: number
  f_7: number
  f_8: number
  i8_1: number
  i8_2: number
}
export interface ASLUAV_STATUS {
  Motor_rpm: number
  LED_status: number
  SATCOM_status: number
  Servo_status: number[]
}
export interface EKF_EXT {
  timestamp: number
  Windspeed: number
  WindDir: number
  WindZ: number
  Airspeed: number
  beta: number
  alpha: number
}
export interface ASL_OBCTRL {
  timestamp: number
  uElev: number
  uThrot: number
  uThrot2: number
  uAilL: number
  uAilR: number
  uRud: number
  obctrl_status: number
}
export interface SENS_ATMOS {
  timestamp: number
  TempAmbient: number
  Humidity: number
}
export interface SENS_BATMON {
  batmon_timestamp: number
  temperature: number
  safetystatus: number
  operationstatus: number
  voltage: number
  current: number
  batterystatus: number
  serialnumber: number
  cellvoltage1: number
  cellvoltage2: number
  cellvoltage3: number
  cellvoltage4: number
  cellvoltage5: number
  cellvoltage6: number
  SoC: number
}
export interface FW_SOARING_DATA {
  timestamp: number
  timestampModeChanged: number
  xW: number
  xR: number
  xLat: number
  xLon: number
  VarW: number
  VarR: number
  VarLat: number
  VarLon: number
  LoiterRadius: number
  LoiterDirection: number
  DistToSoarPoint: number
  vSinkExp: number
  z1_LocalUpdraftSpeed: number
  z2_DeltaRoll: number
  z1_exp: number
  z2_exp: number
  ThermalGSNorth: number
  ThermalGSEast: number
  TSE_dot: number
  DebugVar1: number
  DebugVar2: number
  ControlMode: number
  valid: number
}
export interface SENSORPOD_STATUS {
  timestamp: number
  free_space: number
  visensor_rate_1: number
  visensor_rate_2: number
  visensor_rate_3: number
  visensor_rate_4: number
  recording_nodes_count: number
  cpu_temp: number
}
export interface SENS_POWER_BOARD {
  timestamp: number
  pwr_brd_system_volt: number
  pwr_brd_servo_volt: number
  pwr_brd_digital_volt: number
  pwr_brd_mot_l_amp: number
  pwr_brd_mot_r_amp: number
  pwr_brd_analog_amp: number
  pwr_brd_digital_amp: number
  pwr_brd_ext_amp: number
  pwr_brd_aux_amp: number
  pwr_brd_status: number
  pwr_brd_led_status: number
}
export interface GSM_LINK_STATUS {
  timestamp: number
  gsm_modem_type: number
  gsm_link_type: number
  rssi: number
  rsrp_rscp: number
  sinr_ecio: number
  rsrq: number
}
export interface SATCOM_LINK_STATUS {
  timestamp: number
  last_heartbeat: number
  failed_sessions: number
  successful_sessions: number
  signal_quality: number
  ring_pending: number
  tx_session_pending: number
  rx_session_pending: number
}
export interface SENSOR_AIRFLOW_ANGLES {
  timestamp: number
  angleofattack: number
  sideslip: number
  angleofattack_valid: number
  sideslip_valid: number
}
export interface WHEEL_DISTANCE {
  time_usec: number
  distance: number[]
  count: number
}
export interface WINCH_STATUS {
  time_usec: number
  line_length: number
  speed: number
  tension: number
  voltage: number
  current: number
  status: number
  temperature: number
}
export interface UAVIONIX_ADSB_OUT_CFG {
  ICAO: number
  stallSpeed: number
  callsign: string
  emitterType: number
  aircraftSize: number
  gpsOffsetLat: number
  gpsOffsetLon: number
  rfSelect: number
}
export interface UAVIONIX_ADSB_OUT_DYNAMIC {
  utcTime: number
  gpsLat: number
  gpsLon: number
  gpsAlt: number
  baroAltMSL: number
  accuracyHor: number
  accuracyVert: number
  accuracyVel: number
  velVert: number
  velNS: number
  VelEW: number
  state: number
  squawk: number
  gpsFix: number
  numSats: number
  emergencyStatus: number
}
export interface UAVIONIX_ADSB_TRANSCEIVER_HEALTH_REPORT {
  rfHealth: number
}
export interface UAVIONIX_ADSB_OUT_CFG_REGISTRATION {
  registration: string
}
export interface UAVIONIX_ADSB_OUT_CFG_FLIGHTID {
  flight_id: string
}
export interface UAVIONIX_ADSB_GET {
  ReqMessageId: number
}
export interface UAVIONIX_ADSB_OUT_CONTROL {
  baroAltMSL: number
  squawk: number
  state: number
  emergencyStatus: number
  flight_id: string
  x_bit: number
}
export interface UAVIONIX_ADSB_OUT_STATUS {
  squawk: number
  state: number
  NIC_NACp: number
  boardTemp: number
  fault: number
  flight_id: string
}
export interface LOWEHEISER_GOV_EFI {
  volt_batt: number
  curr_batt: number
  curr_gen: number
  curr_rot: number
  fuel_level: number
  throttle: number
  runtime: number
  until_maintenance: number
  rectifier_temp: number
  generator_temp: number
  efi_batt: number
  efi_rpm: number
  efi_pw: number
  efi_fuel_flow: number
  efi_fuel_consumed: number
  efi_baro: number
  efi_mat: number
  efi_clt: number
  efi_tps: number
  efi_exhaust_gas_temperature: number
  generator_status: number
  efi_status: number
  efi_index: number
}
export interface DEVICE_OP_READ {
  request_id: number
  target_system: number
  target_component: number
  bustype: number
  bus: number
  address: number
  busname: string
  regstart: number
  count: number
  bank: number
}
export interface DEVICE_OP_READ_REPLY {
  request_id: number
  result: number
  regstart: number
  count: number
  data: number[]
  bank: number
}
export interface DEVICE_OP_WRITE {
  request_id: number
  target_system: number
  target_component: number
  bustype: number
  bus: number
  address: number
  busname: string
  regstart: number
  count: number
  data: number[]
  bank: number
}
export interface DEVICE_OP_WRITE_REPLY {
  request_id: number
  result: number
}
export interface SECURE_COMMAND {
  sequence: number
  operation: number
  target_system: number
  target_component: number
  data_length: number
  sig_length: number
  data: number[]
}
export interface SECURE_COMMAND_REPLY {
  sequence: number
  operation: number
  result: number
  data_length: number
  data: number[]
}
export interface ADAP_TUNING {
  desired: number
  achieved: number
  error: number
  theta: number
  omega: number
  sigma: number
  theta_dot: number
  omega_dot: number
  sigma_dot: number
  f: number
  f_dot: number
  u: number
  axis: number
}
export interface VISION_POSITION_DELTA {
  time_usec: number
  time_delta_usec: number
  angle_delta: number[]
  position_delta: number[]
  confidence: number
}
export interface AOA_SSA {
  time_usec: number
  AOA: number
  SSA: number
}
export interface ESC_TELEMETRY_1_TO_4 {
  voltage: number[]
  current: number[]
  totalcurrent: number[]
  rpm: number[]
  count: number[]
  temperature: number[]
}
export interface ESC_TELEMETRY_5_TO_8 {
  voltage: number[]
  current: number[]
  totalcurrent: number[]
  rpm: number[]
  count: number[]
  temperature: number[]
}
export interface ESC_TELEMETRY_9_TO_12 {
  voltage: number[]
  current: number[]
  totalcurrent: number[]
  rpm: number[]
  count: number[]
  temperature: number[]
}
export interface OSD_PARAM_CONFIG {
  request_id: number
  min_value: number
  max_value: number
  increment: number
  target_system: number
  target_component: number
  osd_screen: number
  osd_index: number
  param_id: string
  config_type: number
}
export interface OSD_PARAM_CONFIG_REPLY {
  request_id: number
  result: number
}
export interface OSD_PARAM_SHOW_CONFIG {
  request_id: number
  target_system: number
  target_component: number
  osd_screen: number
  osd_index: number
}
export interface OSD_PARAM_SHOW_CONFIG_REPLY {
  request_id: number
  min_value: number
  max_value: number
  increment: number
  result: number
  param_id: string
  config_type: number
}
export interface OBSTACLE_DISTANCE_3D {
  time_boot_ms: number
  x: number
  y: number
  z: number
  min_distance: number
  max_distance: number
  obstacle_id: number
  sensor_type: number
  frame: number
}
export interface WATER_DEPTH {
  time_boot_ms: number
  lat: number
  lng: number
  alt: number
  roll: number
  pitch: number
  yaw: number
  distance: number
  temperature: number
  id: number
  healthy: number
}
export interface MCU_STATUS {
  MCU_temperature: number
  MCU_voltage: number
  MCU_voltage_min: number
  MCU_voltage_max: number
  id: number
}
export interface ESC_TELEMETRY_13_TO_16 {
  voltage: number[]
  current: number[]
  totalcurrent: number[]
  rpm: number[]
  count: number[]
  temperature: number[]
}
export interface ESC_TELEMETRY_17_TO_20 {
  voltage: number[]
  current: number[]
  totalcurrent: number[]
  rpm: number[]
  count: number[]
  temperature: number[]
}
export interface ESC_TELEMETRY_21_TO_24 {
  voltage: number[]
  current: number[]
  totalcurrent: number[]
  rpm: number[]
  count: number[]
  temperature: number[]
}
export interface ESC_TELEMETRY_25_TO_28 {
  voltage: number[]
  current: number[]
  totalcurrent: number[]
  rpm: number[]
  count: number[]
  temperature: number[]
}
export interface ESC_TELEMETRY_29_TO_32 {
  voltage: number[]
  current: number[]
  totalcurrent: number[]
  rpm: number[]
  count: number[]
  temperature: number[]
}
export interface NAMED_VALUE_STRING {
  time_boot_ms: number
  name: string
  value: string
}
export interface OPEN_DRONE_ID_BASIC_ID {
  target_system: number
  target_component: number
  id_or_mac: number[]
  id_type: number
  ua_type: number
  uas_id: number[]
}
export interface OPEN_DRONE_ID_LOCATION {
  latitude: number
  longitude: number
  altitude_barometric: number
  altitude_geodetic: number
  height: number
  timestamp: number
  direction: number
  speed_horizontal: number
  speed_vertical: number
  target_system: number
  target_component: number
  id_or_mac: number[]
  status: number
  height_reference: number
  horizontal_accuracy: number
  vertical_accuracy: number
  barometer_accuracy: number
  speed_accuracy: number
  timestamp_accuracy: number
}
export interface OPEN_DRONE_ID_AUTHENTICATION {
  timestamp: number
  target_system: number
  target_component: number
  id_or_mac: number[]
  authentication_type: number
  data_page: number
  last_page_index: number
  length: number
  authentication_data: number[]
}
export interface OPEN_DRONE_ID_SELF_ID {
  target_system: number
  target_component: number
  id_or_mac: number[]
  description_type: number
  description: string
}
export interface OPEN_DRONE_ID_SYSTEM {
  operator_latitude: number
  operator_longitude: number
  area_ceiling: number
  area_floor: number
  operator_altitude_geo: number
  timestamp: number
  area_count: number
  area_radius: number
  target_system: number
  target_component: number
  id_or_mac: number[]
  operator_location_type: number
  classification_type: number
  category_eu: number
  class_eu: number
}
export interface OPEN_DRONE_ID_OPERATOR_ID {
  target_system: number
  target_component: number
  id_or_mac: number[]
  operator_id_type: number
  operator_id: string
}
export interface OPEN_DRONE_ID_MESSAGE_PACK {
  target_system: number
  target_component: number
  id_or_mac: number[]
  single_message_size: number
  msg_pack_size: number
  messages: number[]
}
export interface OPEN_DRONE_ID_ARM_STATUS {
  status: number
  error: string
}
export interface OPEN_DRONE_ID_SYSTEM_UPDATE {
  operator_latitude: number
  operator_longitude: number
  operator_altitude_geo: number
  timestamp: number
  target_system: number
  target_component: number
}
export interface HYGROMETER_SENSOR {
  temperature: number
  humidity: number
  id: number
}
export interface ICAROUS_HEARTBEAT {
  status: number
}
export interface ICAROUS_KINEMATIC_BANDS {
  min1: number
  max1: number
  min2: number
  max2: number
  min3: number
  max3: number
  min4: number
  max4: number
  min5: number
  max5: number
  numBands: number
  type1: number
  type2: number
  type3: number
  type4: number
  type5: number
}
export interface CUBEPILOT_RAW_RC {
  rc_raw: number[]
}
export interface HERELINK_VIDEO_STREAM_INFORMATION {
  framerate: number
  bitrate: number
  resolution_h: number
  resolution_v: number
  rotation: number
  camera_id: number
  status: number
  uri: string
}
export interface HERELINK_TELEM {
  rf_freq: number
  link_bw: number
  link_rate: number
  snr: number
  cpu_temp: number
  board_temp: number
  rssi: number
}
export interface CUBEPILOT_FIRMWARE_UPDATE_START {
  size: number
  crc: number
  target_system: number
  target_component: number
}
export interface CUBEPILOT_FIRMWARE_UPDATE_RESP {
  offset: number
  target_system: number
  target_component: number
}
export interface AIRLINK_AUTH {
  login: string
  password: string
}
export interface AIRLINK_AUTH_RESPONSE {
  resp_type: number
}
export interface CONTROL_LOADING_AXIS {
  time_boot_ms: number
  position: number
  velocity: number
  force: number
  axis: number
}
export interface MOTION_PLATFORM_STATE {
  time_boot_ms: number
  x: number
  y: number
  z: number
  roll: number
  pitch: number
  yaw: number
  vel_x: number
  vel_y: number
  vel_z: number
  vel_roll: number
  vel_pitch: number
  vel_yaw: number
  acc_x: number
  acc_y: number
  acc_z: number
  acc_roll: number
  acc_pitch: number
  acc_yaw: number
  health: number
  mode: number
}
export interface REXROTH_MOTION_PLATFORM {
  time_boot_ms: number
  frame_count: number
  motion_status: number
  actuator1: number
  actuator2: number
  actuator3: number
  actuator4: number
  actuator5: number
  actuator6: number
  platform_setpoint_x: number
  platform_setpoint_y: number
  platform_setpoint_z: number
  platform_setpoint_roll: number
  platform_setpoint_pitch: number
  platform_setpoint_yaw: number
  effect_setpoint_x: number
  effect_setpoint_y: number
  effect_setpoint_z: number
  effect_setpoint_roll: number
  effect_setpoint_pitch: number
  effect_setpoint_yaw: number
  error_code: number
}
export interface MOTION_CUE_EXTRA {
  time_boot_ms: number
  vel_roll: number
  vel_pitch: number
  vel_yaw: number
  acc_x: number
  acc_y: number
  acc_z: number
}
export interface EYE_TRACKING_DATA {
  time_usec: number
  gaze_origin_x: number
  gaze_origin_y: number
  gaze_origin_z: number
  gaze_direction_x: number
  gaze_direction_y: number
  gaze_direction_z: number
  video_gaze_x: number
  video_gaze_y: number
  surface_gaze_x: number
  surface_gaze_y: number
  sensor_id: number
  surface_id: number
}
export interface LED_STRIP_CONFIG {
  colors: number[]
  target_system: number
  target_component: number
  mode: number
  index: number
  length: number
  id: number
}
export interface LED_STRIP_STATE {
  colors: number[]
  length: number
  index: number
  id: number
  following_flight_mode: number
}
export interface AUTOPILOT_STATE_FOR_GIMBAL_DEVICE_EXT {
  time_boot_us: number
  wind_x: number
  wind_y: number
  wind_correction_angle: number
  target_system: number
  target_component: number
}
export interface STORM32_GIMBAL_MANAGER_INFORMATION {
  device_cap_flags: number
  manager_cap_flags: number
  roll_min: number
  roll_max: number
  pitch_min: number
  pitch_max: number
  yaw_min: number
  yaw_max: number
  gimbal_id: number
}
export interface STORM32_GIMBAL_MANAGER_STATUS {
  device_flags: number
  manager_flags: number
  gimbal_id: number
  supervisor: number
  profile: number
}
export interface STORM32_GIMBAL_MANAGER_CONTROL {
  q: number[]
  angular_velocity_x: number
  angular_velocity_y: number
  angular_velocity_z: number
  device_flags: number
  manager_flags: number
  target_system: number
  target_component: number
  gimbal_id: number
  client: number
}
export interface STORM32_GIMBAL_MANAGER_CONTROL_PITCHYAW {
  pitch: number
  yaw: number
  pitch_rate: number
  yaw_rate: number
  device_flags: number
  manager_flags: number
  target_system: number
  target_component: number
  gimbal_id: number
  client: number
}
export interface STORM32_GIMBAL_MANAGER_CORRECT_ROLL {
  roll: number
  target_system: number
  target_component: number
  gimbal_id: number
  client: number
}
export interface QSHOT_STATUS {
  mode: number
  shot_state: number
}
export interface FRSKY_PASSTHROUGH_ARRAY {
  time_boot_ms: number
  count: number
  packet_buf: number[]
}
export interface PARAM_VALUE_ARRAY {
  param_count: number
  param_index_first: number
  flags: number
  param_array_len: number
  packet_buf: number[]
}
export interface MLRS_RADIO_LINK_STATS {
  flags: number
  target_system: number
  target_component: number
  rx_LQ_rc: number
  rx_LQ_ser: number
  rx_rssi1: number
  rx_snr1: number
  tx_LQ_ser: number
  tx_rssi1: number
  tx_snr1: number
  rx_rssi2: number
  rx_snr2: number
  tx_rssi2: number
  tx_snr2: number
  frequency1: number
  frequency2: number
}
export interface MLRS_RADIO_LINK_INFORMATION {
  tx_frame_rate: number
  rx_frame_rate: number
  tx_ser_data_rate: number
  rx_ser_data_rate: number
  target_system: number
  target_component: number
  type: number
  mode: number
  tx_power: number
  rx_power: number
  mode_str: string
  band_str: string
  tx_receive_sensitivity: number
  rx_receive_sensitivity: number
}
export interface MLRS_RADIO_LINK_FLOW_CONTROL {
  tx_ser_rate: number
  rx_ser_rate: number
  tx_used_ser_bandwidth: number
  rx_used_ser_bandwidth: number
  txbuf: number
}
export interface AVSS_PRS_SYS_STATUS {
  time_boot_ms: number
  error_status: number
  battery_status: number
  arm_status: number
  charge_status: number
}
export interface AVSS_DRONE_POSITION {
  time_boot_ms: number
  lat: number
  lon: number
  alt: number
  ground_alt: number
  barometer_alt: number
}
export interface AVSS_DRONE_IMU {
  time_boot_ms: number
  q1: number
  q2: number
  q3: number
  q4: number
  xacc: number
  yacc: number
  zacc: number
  xgyro: number
  ygyro: number
  zgyro: number
}
export interface AVSS_DRONE_OPERATION_MODE {
  time_boot_ms: number
  M300_operation_mode: number
  horsefly_operation_mode: number
}
export interface MessageMap {
  HEARTBEAT: HEARTBEAT
  SYS_STATUS: SYS_STATUS
  SYSTEM_TIME: SYSTEM_TIME
  PING: PING
  CHANGE_OPERATOR_CONTROL: CHANGE_OPERATOR_CONTROL
  CHANGE_OPERATOR_CONTROL_ACK: CHANGE_OPERATOR_CONTROL_ACK
  AUTH_KEY: AUTH_KEY
  LINK_NODE_STATUS: LINK_NODE_STATUS
  SET_MODE: SET_MODE
  PARAM_REQUEST_READ: PARAM_REQUEST_READ
  PARAM_REQUEST_LIST: PARAM_REQUEST_LIST
  PARAM_VALUE: PARAM_VALUE
  PARAM_SET: PARAM_SET
  GPS_RAW_INT: GPS_RAW_INT
  GPS_STATUS: GPS_STATUS
  SCALED_IMU: SCALED_IMU
  RAW_IMU: RAW_IMU
  RAW_PRESSURE: RAW_PRESSURE
  SCALED_PRESSURE: SCALED_PRESSURE
  ATTITUDE: ATTITUDE
  ATTITUDE_QUATERNION: ATTITUDE_QUATERNION
  LOCAL_POSITION_NED: LOCAL_POSITION_NED
  GLOBAL_POSITION_INT: GLOBAL_POSITION_INT
  RC_CHANNELS_SCALED: RC_CHANNELS_SCALED
  RC_CHANNELS_RAW: RC_CHANNELS_RAW
  SERVO_OUTPUT_RAW: SERVO_OUTPUT_RAW
  MISSION_REQUEST_PARTIAL_LIST: MISSION_REQUEST_PARTIAL_LIST
  MISSION_WRITE_PARTIAL_LIST: MISSION_WRITE_PARTIAL_LIST
  MISSION_ITEM: MISSION_ITEM
  MISSION_REQUEST: MISSION_REQUEST
  MISSION_SET_CURRENT: MISSION_SET_CURRENT
  MISSION_CURRENT: MISSION_CURRENT
  MISSION_REQUEST_LIST: MISSION_REQUEST_LIST
  MISSION_COUNT: MISSION_COUNT
  MISSION_CLEAR_ALL: MISSION_CLEAR_ALL
  MISSION_ITEM_REACHED: MISSION_ITEM_REACHED
  MISSION_ACK: MISSION_ACK
  SET_GPS_GLOBAL_ORIGIN: SET_GPS_GLOBAL_ORIGIN
  GPS_GLOBAL_ORIGIN: GPS_GLOBAL_ORIGIN
  PARAM_MAP_RC: PARAM_MAP_RC
  MISSION_REQUEST_INT: MISSION_REQUEST_INT
  SAFETY_SET_ALLOWED_AREA: SAFETY_SET_ALLOWED_AREA
  SAFETY_ALLOWED_AREA: SAFETY_ALLOWED_AREA
  ATTITUDE_QUATERNION_COV: ATTITUDE_QUATERNION_COV
  NAV_CONTROLLER_OUTPUT: NAV_CONTROLLER_OUTPUT
  GLOBAL_POSITION_INT_COV: GLOBAL_POSITION_INT_COV
  LOCAL_POSITION_NED_COV: LOCAL_POSITION_NED_COV
  RC_CHANNELS: RC_CHANNELS
  REQUEST_DATA_STREAM: REQUEST_DATA_STREAM
  DATA_STREAM: DATA_STREAM
  MANUAL_CONTROL: MANUAL_CONTROL
  RC_CHANNELS_OVERRIDE: RC_CHANNELS_OVERRIDE
  MISSION_ITEM_INT: MISSION_ITEM_INT
  VFR_HUD: VFR_HUD
  COMMAND_INT: COMMAND_INT
  COMMAND_LONG: COMMAND_LONG
  COMMAND_ACK: COMMAND_ACK
  COMMAND_CANCEL: COMMAND_CANCEL
  MANUAL_SETPOINT: MANUAL_SETPOINT
  SET_ATTITUDE_TARGET: SET_ATTITUDE_TARGET
  ATTITUDE_TARGET: ATTITUDE_TARGET
  SET_POSITION_TARGET_LOCAL_NED: SET_POSITION_TARGET_LOCAL_NED
  POSITION_TARGET_LOCAL_NED: POSITION_TARGET_LOCAL_NED
  SET_POSITION_TARGET_GLOBAL_INT: SET_POSITION_TARGET_GLOBAL_INT
  POSITION_TARGET_GLOBAL_INT: POSITION_TARGET_GLOBAL_INT
  LOCAL_POSITION_NED_SYSTEM_GLOBAL_OFFSET: LOCAL_POSITION_NED_SYSTEM_GLOBAL_OFFSET
  HIL_STATE: HIL_STATE
  HIL_CONTROLS: HIL_CONTROLS
  HIL_RC_INPUTS_RAW: HIL_RC_INPUTS_RAW
  HIL_ACTUATOR_CONTROLS: HIL_ACTUATOR_CONTROLS
  OPTICAL_FLOW: OPTICAL_FLOW
  GLOBAL_VISION_POSITION_ESTIMATE: GLOBAL_VISION_POSITION_ESTIMATE
  VISION_POSITION_ESTIMATE: VISION_POSITION_ESTIMATE
  VISION_SPEED_ESTIMATE: VISION_SPEED_ESTIMATE
  VICON_POSITION_ESTIMATE: VICON_POSITION_ESTIMATE
  HIGHRES_IMU: HIGHRES_IMU
  OPTICAL_FLOW_RAD: OPTICAL_FLOW_RAD
  HIL_SENSOR: HIL_SENSOR
  SIM_STATE: SIM_STATE
  RADIO_STATUS: RADIO_STATUS
  FILE_TRANSFER_PROTOCOL: FILE_TRANSFER_PROTOCOL
  TIMESYNC: TIMESYNC
  CAMERA_TRIGGER: CAMERA_TRIGGER
  HIL_GPS: HIL_GPS
  HIL_OPTICAL_FLOW: HIL_OPTICAL_FLOW
  HIL_STATE_QUATERNION: HIL_STATE_QUATERNION
  SCALED_IMU2: SCALED_IMU2
  LOG_REQUEST_LIST: LOG_REQUEST_LIST
  LOG_ENTRY: LOG_ENTRY
  LOG_REQUEST_DATA: LOG_REQUEST_DATA
  LOG_DATA: LOG_DATA
  LOG_ERASE: LOG_ERASE
  LOG_REQUEST_END: LOG_REQUEST_END
  GPS_INJECT_DATA: GPS_INJECT_DATA
  GPS2_RAW: GPS2_RAW
  POWER_STATUS: POWER_STATUS
  SERIAL_CONTROL: SERIAL_CONTROL
  GPS_RTK: GPS_RTK
  GPS2_RTK: GPS2_RTK
  SCALED_IMU3: SCALED_IMU3
  DATA_TRANSMISSION_HANDSHAKE: DATA_TRANSMISSION_HANDSHAKE
  ENCAPSULATED_DATA: ENCAPSULATED_DATA
  DISTANCE_SENSOR: DISTANCE_SENSOR
  TERRAIN_REQUEST: TERRAIN_REQUEST
  TERRAIN_DATA: TERRAIN_DATA
  TERRAIN_CHECK: TERRAIN_CHECK
  TERRAIN_REPORT: TERRAIN_REPORT
  SCALED_PRESSURE2: SCALED_PRESSURE2
  ATT_POS_MOCAP: ATT_POS_MOCAP
  SET_ACTUATOR_CONTROL_TARGET: SET_ACTUATOR_CONTROL_TARGET
  ACTUATOR_CONTROL_TARGET: ACTUATOR_CONTROL_TARGET
  ALTITUDE: ALTITUDE
  RESOURCE_REQUEST: RESOURCE_REQUEST
  SCALED_PRESSURE3: SCALED_PRESSURE3
  FOLLOW_TARGET: FOLLOW_TARGET
  CONTROL_SYSTEM_STATE: CONTROL_SYSTEM_STATE
  BATTERY_STATUS: BATTERY_STATUS
  AUTOPILOT_VERSION: AUTOPILOT_VERSION
  LANDING_TARGET: LANDING_TARGET
  SENSOR_OFFSETS: SENSOR_OFFSETS
  SET_MAG_OFFSETS: SET_MAG_OFFSETS
  MEMINFO: MEMINFO
  AP_ADC: AP_ADC
  DIGICAM_CONFIGURE: DIGICAM_CONFIGURE
  DIGICAM_CONTROL: DIGICAM_CONTROL
  MOUNT_CONFIGURE: MOUNT_CONFIGURE
  MOUNT_CONTROL: MOUNT_CONTROL
  MOUNT_STATUS: MOUNT_STATUS
  FENCE_POINT: FENCE_POINT
  FENCE_FETCH_POINT: FENCE_FETCH_POINT
  FENCE_STATUS: FENCE_STATUS
  AHRS: AHRS
  SIMSTATE: SIMSTATE
  HWSTATUS: HWSTATUS
  RADIO: RADIO
  LIMITS_STATUS: LIMITS_STATUS
  WIND: WIND
  DATA16: DATA16
  DATA32: DATA32
  DATA64: DATA64
  DATA96: DATA96
  RANGEFINDER: RANGEFINDER
  AIRSPEED_AUTOCAL: AIRSPEED_AUTOCAL
  RALLY_POINT: RALLY_POINT
  RALLY_FETCH_POINT: RALLY_FETCH_POINT
  COMPASSMOT_STATUS: COMPASSMOT_STATUS
  AHRS2: AHRS2
  CAMERA_STATUS: CAMERA_STATUS
  CAMERA_FEEDBACK: CAMERA_FEEDBACK
  BATTERY2: BATTERY2
  AHRS3: AHRS3
  AUTOPILOT_VERSION_REQUEST: AUTOPILOT_VERSION_REQUEST
  REMOTE_LOG_DATA_BLOCK: REMOTE_LOG_DATA_BLOCK
  REMOTE_LOG_BLOCK_STATUS: REMOTE_LOG_BLOCK_STATUS
  LED_CONTROL: LED_CONTROL
  MAG_CAL_PROGRESS: MAG_CAL_PROGRESS
  MAG_CAL_REPORT: MAG_CAL_REPORT
  EKF_STATUS_REPORT: EKF_STATUS_REPORT
  PID_TUNING: PID_TUNING
  DEEPSTALL: DEEPSTALL
  GIMBAL_REPORT: GIMBAL_REPORT
  GIMBAL_CONTROL: GIMBAL_CONTROL
  GIMBAL_TORQUE_CMD_REPORT: GIMBAL_TORQUE_CMD_REPORT
  GOPRO_HEARTBEAT: GOPRO_HEARTBEAT
  GOPRO_GET_REQUEST: GOPRO_GET_REQUEST
  GOPRO_GET_RESPONSE: GOPRO_GET_RESPONSE
  GOPRO_SET_REQUEST: GOPRO_SET_REQUEST
  GOPRO_SET_RESPONSE: GOPRO_SET_RESPONSE
  COMMAND_INT_STAMPED: COMMAND_INT_STAMPED
  COMMAND_LONG_STAMPED: COMMAND_LONG_STAMPED
  EFI_STATUS: EFI_STATUS
  RPM: RPM
  ESTIMATOR_STATUS: ESTIMATOR_STATUS
  WIND_COV: WIND_COV
  GPS_INPUT: GPS_INPUT
  GPS_RTCM_DATA: GPS_RTCM_DATA
  HIGH_LATENCY: HIGH_LATENCY
  HIGH_LATENCY2: HIGH_LATENCY2
  VIBRATION: VIBRATION
  HOME_POSITION: HOME_POSITION
  SET_HOME_POSITION: SET_HOME_POSITION
  MESSAGE_INTERVAL: MESSAGE_INTERVAL
  EXTENDED_SYS_STATE: EXTENDED_SYS_STATE
  ADSB_VEHICLE: ADSB_VEHICLE
  COLLISION: COLLISION
  V2_EXTENSION: V2_EXTENSION
  MEMORY_VECT: MEMORY_VECT
  DEBUG_VECT: DEBUG_VECT
  NAMED_VALUE_FLOAT: NAMED_VALUE_FLOAT
  NAMED_VALUE_INT: NAMED_VALUE_INT
  STATUSTEXT: STATUSTEXT
  DEBUG: DEBUG
  SETUP_SIGNING: SETUP_SIGNING
  BUTTON_CHANGE: BUTTON_CHANGE
  PLAY_TUNE: PLAY_TUNE
  CAMERA_INFORMATION: CAMERA_INFORMATION
  CAMERA_SETTINGS: CAMERA_SETTINGS
  STORAGE_INFORMATION: STORAGE_INFORMATION
  CAMERA_CAPTURE_STATUS: CAMERA_CAPTURE_STATUS
  CAMERA_IMAGE_CAPTURED: CAMERA_IMAGE_CAPTURED
  FLIGHT_INFORMATION: FLIGHT_INFORMATION
  MOUNT_ORIENTATION: MOUNT_ORIENTATION
  LOGGING_DATA: LOGGING_DATA
  LOGGING_DATA_ACKED: LOGGING_DATA_ACKED
  LOGGING_ACK: LOGGING_ACK
  VIDEO_STREAM_INFORMATION: VIDEO_STREAM_INFORMATION
  VIDEO_STREAM_STATUS: VIDEO_STREAM_STATUS
  CAMERA_FOV_STATUS: CAMERA_FOV_STATUS
  CAMERA_TRACKING_IMAGE_STATUS: CAMERA_TRACKING_IMAGE_STATUS
  CAMERA_TRACKING_GEO_STATUS: CAMERA_TRACKING_GEO_STATUS
  CAMERA_THERMAL_RANGE: CAMERA_THERMAL_RANGE
  GIMBAL_MANAGER_INFORMATION: GIMBAL_MANAGER_INFORMATION
  GIMBAL_MANAGER_STATUS: GIMBAL_MANAGER_STATUS
  GIMBAL_MANAGER_SET_ATTITUDE: GIMBAL_MANAGER_SET_ATTITUDE
  GIMBAL_DEVICE_INFORMATION: GIMBAL_DEVICE_INFORMATION
  GIMBAL_DEVICE_SET_ATTITUDE: GIMBAL_DEVICE_SET_ATTITUDE
  GIMBAL_DEVICE_ATTITUDE_STATUS: GIMBAL_DEVICE_ATTITUDE_STATUS
  AUTOPILOT_STATE_FOR_GIMBAL_DEVICE: AUTOPILOT_STATE_FOR_GIMBAL_DEVICE
  GIMBAL_MANAGER_SET_PITCHYAW: GIMBAL_MANAGER_SET_PITCHYAW
  GIMBAL_MANAGER_SET_MANUAL_CONTROL: GIMBAL_MANAGER_SET_MANUAL_CONTROL
  ESC_INFO: ESC_INFO
  ESC_STATUS: ESC_STATUS
  ESC_EEPROM: ESC_EEPROM
  AIRSPEED: AIRSPEED
  GLOBAL_POSITION_SENSOR: GLOBAL_POSITION_SENSOR
  WIFI_CONFIG_AP: WIFI_CONFIG_AP
  PROTOCOL_VERSION: PROTOCOL_VERSION
  AIS_VESSEL: AIS_VESSEL
  UAVCAN_NODE_STATUS: UAVCAN_NODE_STATUS
  UAVCAN_NODE_INFO: UAVCAN_NODE_INFO
  PARAM_EXT_REQUEST_READ: PARAM_EXT_REQUEST_READ
  PARAM_EXT_REQUEST_LIST: PARAM_EXT_REQUEST_LIST
  PARAM_EXT_VALUE: PARAM_EXT_VALUE
  PARAM_EXT_SET: PARAM_EXT_SET
  PARAM_EXT_ACK: PARAM_EXT_ACK
  OBSTACLE_DISTANCE: OBSTACLE_DISTANCE
  ODOMETRY: ODOMETRY
  TRAJECTORY_REPRESENTATION_WAYPOINTS: TRAJECTORY_REPRESENTATION_WAYPOINTS
  TRAJECTORY_REPRESENTATION_BEZIER: TRAJECTORY_REPRESENTATION_BEZIER
  CELLULAR_STATUS: CELLULAR_STATUS
  ISBD_LINK_STATUS: ISBD_LINK_STATUS
  CELLULAR_CONFIG: CELLULAR_CONFIG
  RAW_RPM: RAW_RPM
  UTM_GLOBAL_POSITION: UTM_GLOBAL_POSITION
  PARAM_ERROR: PARAM_ERROR
  DEBUG_FLOAT_ARRAY: DEBUG_FLOAT_ARRAY
  SET_VELOCITY_LIMITS: SET_VELOCITY_LIMITS
  VELOCITY_LIMITS: VELOCITY_LIMITS
  ORBIT_EXECUTION_STATUS: ORBIT_EXECUTION_STATUS
  FIGURE_EIGHT_EXECUTION_STATUS: FIGURE_EIGHT_EXECUTION_STATUS
  BATTERY_STATUS_V2: BATTERY_STATUS_V2
  SMART_BATTERY_INFO: SMART_BATTERY_INFO
  FUEL_STATUS: FUEL_STATUS
  BATTERY_INFO: BATTERY_INFO
  GENERATOR_STATUS: GENERATOR_STATUS
  ACTUATOR_OUTPUT_STATUS: ACTUATOR_OUTPUT_STATUS
  RELAY_STATUS: RELAY_STATUS
  TIME_ESTIMATE_TO_TARGET: TIME_ESTIMATE_TO_TARGET
  TUNNEL: TUNNEL
  CAN_FRAME: CAN_FRAME
  CANFD_FRAME: CANFD_FRAME
  CAN_FILTER_MODIFY: CAN_FILTER_MODIFY
  ONBOARD_COMPUTER_STATUS: ONBOARD_COMPUTER_STATUS
  COMPONENT_INFORMATION: COMPONENT_INFORMATION
  COMPONENT_INFORMATION_BASIC: COMPONENT_INFORMATION_BASIC
  COMPONENT_METADATA: COMPONENT_METADATA
  PLAY_TUNE_V2: PLAY_TUNE_V2
  SUPPORTED_TUNES: SUPPORTED_TUNES
  EVENT: EVENT
  CURRENT_EVENT_SEQUENCE: CURRENT_EVENT_SEQUENCE
  REQUEST_EVENT: REQUEST_EVENT
  RESPONSE_EVENT_ERROR: RESPONSE_EVENT_ERROR
  GROUP_START: GROUP_START
  GROUP_END: GROUP_END
  RADIO_RC_CHANNELS: RADIO_RC_CHANNELS
  RC_CHANNELS_OVERRIDE_V2: RC_CHANNELS_OVERRIDE_V2
  AVAILABLE_MODES: AVAILABLE_MODES
  CURRENT_MODE: CURRENT_MODE
  AVAILABLE_MODES_MONITOR: AVAILABLE_MODES_MONITOR
  ILLUMINATOR_STATUS: ILLUMINATOR_STATUS
  GNSS_INTEGRITY: GNSS_INTEGRITY
  EFI_PERFORMANCE: EFI_PERFORMANCE
  TARGET_ABSOLUTE: TARGET_ABSOLUTE
  TARGET_RELATIVE: TARGET_RELATIVE
  CONTROL_STATUS: CONTROL_STATUS
  RANGING_BEACON: RANGING_BEACON
  ESTIMATOR_SENSOR_FUSION_STATUS: ESTIMATOR_SENSOR_FUSION_STATUS
  MANUAL_INPUT_STATUS: MANUAL_INPUT_STATUS
  DISTANCE_SENSOR_INFO: DISTANCE_SENSOR_INFO
  DISTANCE_SENSOR_V2: DISTANCE_SENSOR_V2
  SENS_POWER: SENS_POWER
  SENS_MPPT: SENS_MPPT
  ASLCTRL_DATA: ASLCTRL_DATA
  ASLCTRL_DEBUG: ASLCTRL_DEBUG
  ASLUAV_STATUS: ASLUAV_STATUS
  EKF_EXT: EKF_EXT
  ASL_OBCTRL: ASL_OBCTRL
  SENS_ATMOS: SENS_ATMOS
  SENS_BATMON: SENS_BATMON
  FW_SOARING_DATA: FW_SOARING_DATA
  SENSORPOD_STATUS: SENSORPOD_STATUS
  SENS_POWER_BOARD: SENS_POWER_BOARD
  GSM_LINK_STATUS: GSM_LINK_STATUS
  SATCOM_LINK_STATUS: SATCOM_LINK_STATUS
  SENSOR_AIRFLOW_ANGLES: SENSOR_AIRFLOW_ANGLES
  WHEEL_DISTANCE: WHEEL_DISTANCE
  WINCH_STATUS: WINCH_STATUS
  UAVIONIX_ADSB_OUT_CFG: UAVIONIX_ADSB_OUT_CFG
  UAVIONIX_ADSB_OUT_DYNAMIC: UAVIONIX_ADSB_OUT_DYNAMIC
  UAVIONIX_ADSB_TRANSCEIVER_HEALTH_REPORT: UAVIONIX_ADSB_TRANSCEIVER_HEALTH_REPORT
  UAVIONIX_ADSB_OUT_CFG_REGISTRATION: UAVIONIX_ADSB_OUT_CFG_REGISTRATION
  UAVIONIX_ADSB_OUT_CFG_FLIGHTID: UAVIONIX_ADSB_OUT_CFG_FLIGHTID
  UAVIONIX_ADSB_GET: UAVIONIX_ADSB_GET
  UAVIONIX_ADSB_OUT_CONTROL: UAVIONIX_ADSB_OUT_CONTROL
  UAVIONIX_ADSB_OUT_STATUS: UAVIONIX_ADSB_OUT_STATUS
  LOWEHEISER_GOV_EFI: LOWEHEISER_GOV_EFI
  DEVICE_OP_READ: DEVICE_OP_READ
  DEVICE_OP_READ_REPLY: DEVICE_OP_READ_REPLY
  DEVICE_OP_WRITE: DEVICE_OP_WRITE
  DEVICE_OP_WRITE_REPLY: DEVICE_OP_WRITE_REPLY
  SECURE_COMMAND: SECURE_COMMAND
  SECURE_COMMAND_REPLY: SECURE_COMMAND_REPLY
  ADAP_TUNING: ADAP_TUNING
  VISION_POSITION_DELTA: VISION_POSITION_DELTA
  AOA_SSA: AOA_SSA
  ESC_TELEMETRY_1_TO_4: ESC_TELEMETRY_1_TO_4
  ESC_TELEMETRY_5_TO_8: ESC_TELEMETRY_5_TO_8
  ESC_TELEMETRY_9_TO_12: ESC_TELEMETRY_9_TO_12
  OSD_PARAM_CONFIG: OSD_PARAM_CONFIG
  OSD_PARAM_CONFIG_REPLY: OSD_PARAM_CONFIG_REPLY
  OSD_PARAM_SHOW_CONFIG: OSD_PARAM_SHOW_CONFIG
  OSD_PARAM_SHOW_CONFIG_REPLY: OSD_PARAM_SHOW_CONFIG_REPLY
  OBSTACLE_DISTANCE_3D: OBSTACLE_DISTANCE_3D
  WATER_DEPTH: WATER_DEPTH
  MCU_STATUS: MCU_STATUS
  ESC_TELEMETRY_13_TO_16: ESC_TELEMETRY_13_TO_16
  ESC_TELEMETRY_17_TO_20: ESC_TELEMETRY_17_TO_20
  ESC_TELEMETRY_21_TO_24: ESC_TELEMETRY_21_TO_24
  ESC_TELEMETRY_25_TO_28: ESC_TELEMETRY_25_TO_28
  ESC_TELEMETRY_29_TO_32: ESC_TELEMETRY_29_TO_32
  NAMED_VALUE_STRING: NAMED_VALUE_STRING
  OPEN_DRONE_ID_BASIC_ID: OPEN_DRONE_ID_BASIC_ID
  OPEN_DRONE_ID_LOCATION: OPEN_DRONE_ID_LOCATION
  OPEN_DRONE_ID_AUTHENTICATION: OPEN_DRONE_ID_AUTHENTICATION
  OPEN_DRONE_ID_SELF_ID: OPEN_DRONE_ID_SELF_ID
  OPEN_DRONE_ID_SYSTEM: OPEN_DRONE_ID_SYSTEM
  OPEN_DRONE_ID_OPERATOR_ID: OPEN_DRONE_ID_OPERATOR_ID
  OPEN_DRONE_ID_MESSAGE_PACK: OPEN_DRONE_ID_MESSAGE_PACK
  OPEN_DRONE_ID_ARM_STATUS: OPEN_DRONE_ID_ARM_STATUS
  OPEN_DRONE_ID_SYSTEM_UPDATE: OPEN_DRONE_ID_SYSTEM_UPDATE
  HYGROMETER_SENSOR: HYGROMETER_SENSOR
  ICAROUS_HEARTBEAT: ICAROUS_HEARTBEAT
  ICAROUS_KINEMATIC_BANDS: ICAROUS_KINEMATIC_BANDS
  CUBEPILOT_RAW_RC: CUBEPILOT_RAW_RC
  HERELINK_VIDEO_STREAM_INFORMATION: HERELINK_VIDEO_STREAM_INFORMATION
  HERELINK_TELEM: HERELINK_TELEM
  CUBEPILOT_FIRMWARE_UPDATE_START: CUBEPILOT_FIRMWARE_UPDATE_START
  CUBEPILOT_FIRMWARE_UPDATE_RESP: CUBEPILOT_FIRMWARE_UPDATE_RESP
  AIRLINK_AUTH: AIRLINK_AUTH
  AIRLINK_AUTH_RESPONSE: AIRLINK_AUTH_RESPONSE
  CONTROL_LOADING_AXIS: CONTROL_LOADING_AXIS
  MOTION_PLATFORM_STATE: MOTION_PLATFORM_STATE
  REXROTH_MOTION_PLATFORM: REXROTH_MOTION_PLATFORM
  MOTION_CUE_EXTRA: MOTION_CUE_EXTRA
  EYE_TRACKING_DATA: EYE_TRACKING_DATA
  LED_STRIP_CONFIG: LED_STRIP_CONFIG
  LED_STRIP_STATE: LED_STRIP_STATE
  AUTOPILOT_STATE_FOR_GIMBAL_DEVICE_EXT: AUTOPILOT_STATE_FOR_GIMBAL_DEVICE_EXT
  STORM32_GIMBAL_MANAGER_INFORMATION: STORM32_GIMBAL_MANAGER_INFORMATION
  STORM32_GIMBAL_MANAGER_STATUS: STORM32_GIMBAL_MANAGER_STATUS
  STORM32_GIMBAL_MANAGER_CONTROL: STORM32_GIMBAL_MANAGER_CONTROL
  STORM32_GIMBAL_MANAGER_CONTROL_PITCHYAW: STORM32_GIMBAL_MANAGER_CONTROL_PITCHYAW
  STORM32_GIMBAL_MANAGER_CORRECT_ROLL: STORM32_GIMBAL_MANAGER_CORRECT_ROLL
  QSHOT_STATUS: QSHOT_STATUS
  FRSKY_PASSTHROUGH_ARRAY: FRSKY_PASSTHROUGH_ARRAY
  PARAM_VALUE_ARRAY: PARAM_VALUE_ARRAY
  MLRS_RADIO_LINK_STATS: MLRS_RADIO_LINK_STATS
  MLRS_RADIO_LINK_INFORMATION: MLRS_RADIO_LINK_INFORMATION
  MLRS_RADIO_LINK_FLOW_CONTROL: MLRS_RADIO_LINK_FLOW_CONTROL
  AVSS_PRS_SYS_STATUS: AVSS_PRS_SYS_STATUS
  AVSS_DRONE_POSITION: AVSS_DRONE_POSITION
  AVSS_DRONE_IMU: AVSS_DRONE_IMU
  AVSS_DRONE_OPERATION_MODE: AVSS_DRONE_OPERATION_MODE
}
export type MessageName = keyof MessageMap
export const MSG_ID = {
  HEARTBEAT: 0,
  SYS_STATUS: 1,
  SYSTEM_TIME: 2,
  PING: 4,
  CHANGE_OPERATOR_CONTROL: 5,
  CHANGE_OPERATOR_CONTROL_ACK: 6,
  AUTH_KEY: 7,
  LINK_NODE_STATUS: 8,
  SET_MODE: 11,
  PARAM_REQUEST_READ: 20,
  PARAM_REQUEST_LIST: 21,
  PARAM_VALUE: 22,
  PARAM_SET: 23,
  GPS_RAW_INT: 24,
  GPS_STATUS: 25,
  SCALED_IMU: 26,
  RAW_IMU: 27,
  RAW_PRESSURE: 28,
  SCALED_PRESSURE: 29,
  ATTITUDE: 30,
  ATTITUDE_QUATERNION: 31,
  LOCAL_POSITION_NED: 32,
  GLOBAL_POSITION_INT: 33,
  RC_CHANNELS_SCALED: 34,
  RC_CHANNELS_RAW: 35,
  SERVO_OUTPUT_RAW: 36,
  MISSION_REQUEST_PARTIAL_LIST: 37,
  MISSION_WRITE_PARTIAL_LIST: 38,
  MISSION_ITEM: 39,
  MISSION_REQUEST: 40,
  MISSION_SET_CURRENT: 41,
  MISSION_CURRENT: 42,
  MISSION_REQUEST_LIST: 43,
  MISSION_COUNT: 44,
  MISSION_CLEAR_ALL: 45,
  MISSION_ITEM_REACHED: 46,
  MISSION_ACK: 47,
  SET_GPS_GLOBAL_ORIGIN: 48,
  GPS_GLOBAL_ORIGIN: 49,
  PARAM_MAP_RC: 50,
  MISSION_REQUEST_INT: 51,
  SAFETY_SET_ALLOWED_AREA: 54,
  SAFETY_ALLOWED_AREA: 55,
  ATTITUDE_QUATERNION_COV: 61,
  NAV_CONTROLLER_OUTPUT: 62,
  GLOBAL_POSITION_INT_COV: 63,
  LOCAL_POSITION_NED_COV: 64,
  RC_CHANNELS: 65,
  REQUEST_DATA_STREAM: 66,
  DATA_STREAM: 67,
  MANUAL_CONTROL: 69,
  RC_CHANNELS_OVERRIDE: 70,
  MISSION_ITEM_INT: 73,
  VFR_HUD: 74,
  COMMAND_INT: 75,
  COMMAND_LONG: 76,
  COMMAND_ACK: 77,
  COMMAND_CANCEL: 80,
  MANUAL_SETPOINT: 81,
  SET_ATTITUDE_TARGET: 82,
  ATTITUDE_TARGET: 83,
  SET_POSITION_TARGET_LOCAL_NED: 84,
  POSITION_TARGET_LOCAL_NED: 85,
  SET_POSITION_TARGET_GLOBAL_INT: 86,
  POSITION_TARGET_GLOBAL_INT: 87,
  LOCAL_POSITION_NED_SYSTEM_GLOBAL_OFFSET: 89,
  HIL_STATE: 90,
  HIL_CONTROLS: 91,
  HIL_RC_INPUTS_RAW: 92,
  HIL_ACTUATOR_CONTROLS: 93,
  OPTICAL_FLOW: 100,
  GLOBAL_VISION_POSITION_ESTIMATE: 101,
  VISION_POSITION_ESTIMATE: 102,
  VISION_SPEED_ESTIMATE: 103,
  VICON_POSITION_ESTIMATE: 104,
  HIGHRES_IMU: 105,
  OPTICAL_FLOW_RAD: 106,
  HIL_SENSOR: 107,
  SIM_STATE: 108,
  RADIO_STATUS: 109,
  FILE_TRANSFER_PROTOCOL: 110,
  TIMESYNC: 111,
  CAMERA_TRIGGER: 112,
  HIL_GPS: 113,
  HIL_OPTICAL_FLOW: 114,
  HIL_STATE_QUATERNION: 115,
  SCALED_IMU2: 116,
  LOG_REQUEST_LIST: 117,
  LOG_ENTRY: 118,
  LOG_REQUEST_DATA: 119,
  LOG_DATA: 120,
  LOG_ERASE: 121,
  LOG_REQUEST_END: 122,
  GPS_INJECT_DATA: 123,
  GPS2_RAW: 124,
  POWER_STATUS: 125,
  SERIAL_CONTROL: 126,
  GPS_RTK: 127,
  GPS2_RTK: 128,
  SCALED_IMU3: 129,
  DATA_TRANSMISSION_HANDSHAKE: 130,
  ENCAPSULATED_DATA: 131,
  DISTANCE_SENSOR: 132,
  TERRAIN_REQUEST: 133,
  TERRAIN_DATA: 134,
  TERRAIN_CHECK: 135,
  TERRAIN_REPORT: 136,
  SCALED_PRESSURE2: 137,
  ATT_POS_MOCAP: 138,
  SET_ACTUATOR_CONTROL_TARGET: 139,
  ACTUATOR_CONTROL_TARGET: 140,
  ALTITUDE: 141,
  RESOURCE_REQUEST: 142,
  SCALED_PRESSURE3: 143,
  FOLLOW_TARGET: 144,
  CONTROL_SYSTEM_STATE: 146,
  BATTERY_STATUS: 147,
  AUTOPILOT_VERSION: 148,
  LANDING_TARGET: 149,
  SENSOR_OFFSETS: 150,
  SET_MAG_OFFSETS: 151,
  MEMINFO: 152,
  AP_ADC: 153,
  DIGICAM_CONFIGURE: 154,
  DIGICAM_CONTROL: 155,
  MOUNT_CONFIGURE: 156,
  MOUNT_CONTROL: 157,
  MOUNT_STATUS: 158,
  FENCE_POINT: 160,
  FENCE_FETCH_POINT: 161,
  FENCE_STATUS: 162,
  AHRS: 163,
  SIMSTATE: 164,
  HWSTATUS: 165,
  RADIO: 166,
  LIMITS_STATUS: 167,
  WIND: 168,
  DATA16: 169,
  DATA32: 170,
  DATA64: 171,
  DATA96: 172,
  RANGEFINDER: 173,
  AIRSPEED_AUTOCAL: 174,
  RALLY_POINT: 175,
  RALLY_FETCH_POINT: 176,
  COMPASSMOT_STATUS: 177,
  AHRS2: 178,
  CAMERA_STATUS: 179,
  CAMERA_FEEDBACK: 180,
  BATTERY2: 181,
  AHRS3: 182,
  AUTOPILOT_VERSION_REQUEST: 183,
  REMOTE_LOG_DATA_BLOCK: 184,
  REMOTE_LOG_BLOCK_STATUS: 185,
  LED_CONTROL: 186,
  MAG_CAL_PROGRESS: 191,
  MAG_CAL_REPORT: 192,
  EKF_STATUS_REPORT: 193,
  PID_TUNING: 194,
  DEEPSTALL: 195,
  GIMBAL_REPORT: 200,
  GIMBAL_CONTROL: 201,
  GIMBAL_TORQUE_CMD_REPORT: 214,
  GOPRO_HEARTBEAT: 215,
  GOPRO_GET_REQUEST: 216,
  GOPRO_GET_RESPONSE: 217,
  GOPRO_SET_REQUEST: 218,
  GOPRO_SET_RESPONSE: 219,
  COMMAND_INT_STAMPED: 223,
  COMMAND_LONG_STAMPED: 224,
  EFI_STATUS: 225,
  RPM: 226,
  ESTIMATOR_STATUS: 230,
  WIND_COV: 231,
  GPS_INPUT: 232,
  GPS_RTCM_DATA: 233,
  HIGH_LATENCY: 234,
  HIGH_LATENCY2: 235,
  VIBRATION: 241,
  HOME_POSITION: 242,
  SET_HOME_POSITION: 243,
  MESSAGE_INTERVAL: 244,
  EXTENDED_SYS_STATE: 245,
  ADSB_VEHICLE: 246,
  COLLISION: 247,
  V2_EXTENSION: 248,
  MEMORY_VECT: 249,
  DEBUG_VECT: 250,
  NAMED_VALUE_FLOAT: 251,
  NAMED_VALUE_INT: 252,
  STATUSTEXT: 253,
  DEBUG: 254,
  SETUP_SIGNING: 256,
  BUTTON_CHANGE: 257,
  PLAY_TUNE: 258,
  CAMERA_INFORMATION: 259,
  CAMERA_SETTINGS: 260,
  STORAGE_INFORMATION: 261,
  CAMERA_CAPTURE_STATUS: 262,
  CAMERA_IMAGE_CAPTURED: 263,
  FLIGHT_INFORMATION: 264,
  MOUNT_ORIENTATION: 265,
  LOGGING_DATA: 266,
  LOGGING_DATA_ACKED: 267,
  LOGGING_ACK: 268,
  VIDEO_STREAM_INFORMATION: 269,
  VIDEO_STREAM_STATUS: 270,
  CAMERA_FOV_STATUS: 271,
  CAMERA_TRACKING_IMAGE_STATUS: 275,
  CAMERA_TRACKING_GEO_STATUS: 276,
  CAMERA_THERMAL_RANGE: 277,
  GIMBAL_MANAGER_INFORMATION: 280,
  GIMBAL_MANAGER_STATUS: 281,
  GIMBAL_MANAGER_SET_ATTITUDE: 282,
  GIMBAL_DEVICE_INFORMATION: 283,
  GIMBAL_DEVICE_SET_ATTITUDE: 284,
  GIMBAL_DEVICE_ATTITUDE_STATUS: 285,
  AUTOPILOT_STATE_FOR_GIMBAL_DEVICE: 286,
  GIMBAL_MANAGER_SET_PITCHYAW: 287,
  GIMBAL_MANAGER_SET_MANUAL_CONTROL: 288,
  ESC_INFO: 290,
  ESC_STATUS: 291,
  ESC_EEPROM: 292,
  AIRSPEED: 295,
  GLOBAL_POSITION_SENSOR: 296,
  WIFI_CONFIG_AP: 299,
  PROTOCOL_VERSION: 300,
  AIS_VESSEL: 301,
  UAVCAN_NODE_STATUS: 310,
  UAVCAN_NODE_INFO: 311,
  PARAM_EXT_REQUEST_READ: 320,
  PARAM_EXT_REQUEST_LIST: 321,
  PARAM_EXT_VALUE: 322,
  PARAM_EXT_SET: 323,
  PARAM_EXT_ACK: 324,
  OBSTACLE_DISTANCE: 330,
  ODOMETRY: 331,
  TRAJECTORY_REPRESENTATION_WAYPOINTS: 332,
  TRAJECTORY_REPRESENTATION_BEZIER: 333,
  CELLULAR_STATUS: 334,
  ISBD_LINK_STATUS: 335,
  CELLULAR_CONFIG: 336,
  RAW_RPM: 339,
  UTM_GLOBAL_POSITION: 340,
  PARAM_ERROR: 345,
  DEBUG_FLOAT_ARRAY: 350,
  SET_VELOCITY_LIMITS: 354,
  VELOCITY_LIMITS: 355,
  ORBIT_EXECUTION_STATUS: 360,
  FIGURE_EIGHT_EXECUTION_STATUS: 361,
  BATTERY_STATUS_V2: 369,
  SMART_BATTERY_INFO: 370,
  FUEL_STATUS: 371,
  BATTERY_INFO: 372,
  GENERATOR_STATUS: 373,
  ACTUATOR_OUTPUT_STATUS: 375,
  RELAY_STATUS: 376,
  TIME_ESTIMATE_TO_TARGET: 380,
  TUNNEL: 385,
  CAN_FRAME: 386,
  CANFD_FRAME: 387,
  CAN_FILTER_MODIFY: 388,
  ONBOARD_COMPUTER_STATUS: 390,
  COMPONENT_INFORMATION: 395,
  COMPONENT_INFORMATION_BASIC: 396,
  COMPONENT_METADATA: 397,
  PLAY_TUNE_V2: 400,
  SUPPORTED_TUNES: 401,
  EVENT: 410,
  CURRENT_EVENT_SEQUENCE: 411,
  REQUEST_EVENT: 412,
  RESPONSE_EVENT_ERROR: 413,
  GROUP_START: 414,
  GROUP_END: 415,
  RADIO_RC_CHANNELS: 420,
  RC_CHANNELS_OVERRIDE_V2: 421,
  AVAILABLE_MODES: 435,
  CURRENT_MODE: 436,
  AVAILABLE_MODES_MONITOR: 437,
  ILLUMINATOR_STATUS: 440,
  GNSS_INTEGRITY: 441,
  EFI_PERFORMANCE: 442,
  TARGET_ABSOLUTE: 510,
  TARGET_RELATIVE: 511,
  CONTROL_STATUS: 512,
  RANGING_BEACON: 513,
  ESTIMATOR_SENSOR_FUSION_STATUS: 514,
  MANUAL_INPUT_STATUS: 515,
  DISTANCE_SENSOR_INFO: 516,
  DISTANCE_SENSOR_V2: 517,
  SENS_POWER: 8002,
  SENS_MPPT: 8003,
  ASLCTRL_DATA: 8004,
  ASLCTRL_DEBUG: 8005,
  ASLUAV_STATUS: 8006,
  EKF_EXT: 8007,
  ASL_OBCTRL: 8008,
  SENS_ATMOS: 8009,
  SENS_BATMON: 8010,
  FW_SOARING_DATA: 8011,
  SENSORPOD_STATUS: 8012,
  SENS_POWER_BOARD: 8013,
  GSM_LINK_STATUS: 8014,
  SATCOM_LINK_STATUS: 8015,
  SENSOR_AIRFLOW_ANGLES: 8016,
  WHEEL_DISTANCE: 9000,
  WINCH_STATUS: 9005,
  UAVIONIX_ADSB_OUT_CFG: 10001,
  UAVIONIX_ADSB_OUT_DYNAMIC: 10002,
  UAVIONIX_ADSB_TRANSCEIVER_HEALTH_REPORT: 10003,
  UAVIONIX_ADSB_OUT_CFG_REGISTRATION: 10004,
  UAVIONIX_ADSB_OUT_CFG_FLIGHTID: 10005,
  UAVIONIX_ADSB_GET: 10006,
  UAVIONIX_ADSB_OUT_CONTROL: 10007,
  UAVIONIX_ADSB_OUT_STATUS: 10008,
  LOWEHEISER_GOV_EFI: 10151,
  DEVICE_OP_READ: 11000,
  DEVICE_OP_READ_REPLY: 11001,
  DEVICE_OP_WRITE: 11002,
  DEVICE_OP_WRITE_REPLY: 11003,
  SECURE_COMMAND: 11004,
  SECURE_COMMAND_REPLY: 11005,
  ADAP_TUNING: 11010,
  VISION_POSITION_DELTA: 11011,
  AOA_SSA: 11020,
  ESC_TELEMETRY_1_TO_4: 11030,
  ESC_TELEMETRY_5_TO_8: 11031,
  ESC_TELEMETRY_9_TO_12: 11032,
  OSD_PARAM_CONFIG: 11033,
  OSD_PARAM_CONFIG_REPLY: 11034,
  OSD_PARAM_SHOW_CONFIG: 11035,
  OSD_PARAM_SHOW_CONFIG_REPLY: 11036,
  OBSTACLE_DISTANCE_3D: 11037,
  WATER_DEPTH: 11038,
  MCU_STATUS: 11039,
  ESC_TELEMETRY_13_TO_16: 11040,
  ESC_TELEMETRY_17_TO_20: 11041,
  ESC_TELEMETRY_21_TO_24: 11042,
  ESC_TELEMETRY_25_TO_28: 11043,
  ESC_TELEMETRY_29_TO_32: 11044,
  NAMED_VALUE_STRING: 11060,
  OPEN_DRONE_ID_BASIC_ID: 12900,
  OPEN_DRONE_ID_LOCATION: 12901,
  OPEN_DRONE_ID_AUTHENTICATION: 12902,
  OPEN_DRONE_ID_SELF_ID: 12903,
  OPEN_DRONE_ID_SYSTEM: 12904,
  OPEN_DRONE_ID_OPERATOR_ID: 12905,
  OPEN_DRONE_ID_MESSAGE_PACK: 12915,
  OPEN_DRONE_ID_ARM_STATUS: 12918,
  OPEN_DRONE_ID_SYSTEM_UPDATE: 12919,
  HYGROMETER_SENSOR: 12920,
  ICAROUS_HEARTBEAT: 42000,
  ICAROUS_KINEMATIC_BANDS: 42001,
  CUBEPILOT_RAW_RC: 50001,
  HERELINK_VIDEO_STREAM_INFORMATION: 50002,
  HERELINK_TELEM: 50003,
  CUBEPILOT_FIRMWARE_UPDATE_START: 50004,
  CUBEPILOT_FIRMWARE_UPDATE_RESP: 50005,
  AIRLINK_AUTH: 52000,
  AIRLINK_AUTH_RESPONSE: 52001,
  CONTROL_LOADING_AXIS: 52501,
  MOTION_PLATFORM_STATE: 52502,
  REXROTH_MOTION_PLATFORM: 52503,
  MOTION_CUE_EXTRA: 52504,
  EYE_TRACKING_DATA: 52505,
  LED_STRIP_CONFIG: 52600,
  LED_STRIP_STATE: 52601,
  AUTOPILOT_STATE_FOR_GIMBAL_DEVICE_EXT: 60000,
  STORM32_GIMBAL_MANAGER_INFORMATION: 60010,
  STORM32_GIMBAL_MANAGER_STATUS: 60011,
  STORM32_GIMBAL_MANAGER_CONTROL: 60012,
  STORM32_GIMBAL_MANAGER_CONTROL_PITCHYAW: 60013,
  STORM32_GIMBAL_MANAGER_CORRECT_ROLL: 60014,
  QSHOT_STATUS: 60020,
  FRSKY_PASSTHROUGH_ARRAY: 60040,
  PARAM_VALUE_ARRAY: 60041,
  MLRS_RADIO_LINK_STATS: 60045,
  MLRS_RADIO_LINK_INFORMATION: 60046,
  MLRS_RADIO_LINK_FLOW_CONTROL: 60047,
  AVSS_PRS_SYS_STATUS: 60050,
  AVSS_DRONE_POSITION: 60051,
  AVSS_DRONE_IMU: 60052,
  AVSS_DRONE_OPERATION_MODE: 60053,
} as const
