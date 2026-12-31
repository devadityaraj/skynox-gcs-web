// ArduPilot device-ID decoding (bus type / bus / address / devtype), used by identity and authenticity checks.
// Devtype tables are best-effort from public ArduPilot sources; unknown types are shown as hex.
export const BUS = ['unknown', 'I2C', 'SPI', 'DroneCAN', 'SITL', 'MSP', 'Serial', 'QSPI'] as const

const IMU: Record<number, string> = {
  0x09: 'BMI160', 0x10: 'L3G4200D', 0x11: 'LSM303D', 0x12: 'BMA180', 0x13: 'MPU6000', 0x16: 'MPU9250', 0x17: 'IIS328DQ', 0x18: 'LSM9DS1',
  0x21: 'MPU6000', 0x22: 'L3GD20', 0x24: 'MPU9250', 0x25: 'I3G4250D', 0x26: 'LSM9DS1', 0x27: 'ICM20789', 0x28: 'ICM20689', 0x29: 'BMI055',
  0x2a: 'SITL', 0x2b: 'BMI088', 0x2c: 'ICM20948', 0x2d: 'ICM20648', 0x2e: 'ICM20649', 0x2f: 'ICM20602', 0x30: 'ICM20601', 0x31: 'ADIS1647x',
  0x32: 'Serial IMU', 0x33: 'ICM40609', 0x34: 'ICM42688', 0x35: 'ICM42605', 0x36: 'ICM40605', 0x37: 'IIM42652', 0x38: 'BMI270', 0x39: 'BMI085',
  0x3a: 'ICM42670', 0x3b: 'ICM45686', 0x3c: 'SCHA63T', 0x3d: 'IIM42653',
}
const MAG: Record<number, string> = {
  0x01: 'HMC5883 (old)', 0x02: 'LSM303D', 0x04: 'AK8963', 0x05: 'BMM150', 0x06: 'LSM9DS1', 0x07: 'HMC5883', 0x08: 'LIS3MDL', 0x09: 'AK09916',
  0x0a: 'IST8310', 0x0b: 'ICM20948', 0x0c: 'MMC3416', 0x0d: 'QMC5883L', 0x0e: 'MAG3110', 0x0f: 'SITL', 0x10: 'IST8308', 0x11: 'RM3100',
  0x12: 'RM3100', 0x13: 'MMC5883', 0x14: 'AK09918', 0x15: 'AK09915', 0x16: 'QMC5883P', 0x17: 'BMM350', 0x18: 'IIS2MDC',
}
const BARO: Record<number, string> = {
  0x01: 'BMP085', 0x02: 'BMP280', 0x03: 'BMP388', 0x04: 'DPS280', 0x05: 'DPS310', 0x06: 'FBM320', 0x07: 'ICM20789', 0x08: 'Keller LD',
  0x09: 'LPS2xH', 0x0a: 'MS5611', 0x0b: 'SPL06', 0x0c: 'DroneCAN', 0x0d: 'MSP', 0x0e: 'ICP101xx', 0x0f: 'ICP201xx', 0x10: 'MS5607',
  0x11: 'MS5837', 0x12: 'MS5637', 0x13: 'BMP390', 0x14: 'BMP581',
}

export interface DevId { raw: number; bus: string; busNum: number; address: number; devtype: number; name: string }
export function decodeDevId(id: number, kind: 'imu' | 'mag' | 'baro'): DevId | null {
  if (!id) return null
  const busType = id & 0x7, busNum = (id >> 3) & 0x1f, address = (id >> 8) & 0xff, devtype = (id >> 16) & 0xff
  const table = kind === 'imu' ? IMU : kind === 'mag' ? MAG : BARO
  return { raw: id, bus: BUS[busType] ?? `bus${busType}`, busNum, address, devtype, name: table[devtype] ?? `devtype 0x${devtype.toString(16)}` }
}

/** Expected sensor families for popular boards (subset; used as evidence, never as proof). */
export const EXPECTED_SENSORS: Record<string, { imu: string[]; mag?: string[]; baro: string[]; mcu?: string; flashKiB?: number }> = {
  CubeOrange: { imu: ['ICM20602', 'ICM20948', 'ICM20649', 'ICM42688', 'ICM45686'], mag: ['ICM20948', 'AK09916', 'RM3100'], baro: ['MS5611'], mcu: 'STM32H743', flashKiB: 2048 },
  CubeOrangePlus: { imu: ['ICM42688', 'ICM20948', 'ICM20649', 'ICM45686'], mag: ['ICM20948', 'AK09916', 'RM3100'], baro: ['MS5611'], mcu: 'STM32H757', flashKiB: 2048 },
  CubeBlack: { imu: ['MPU9250', 'ICM20602', 'ICM20948', 'LSM303D', 'L3GD20', 'MPU6000'], mag: ['LSM303D', 'AK8963', 'ICM20948', 'AK09916'], baro: ['MS5611'], mcu: 'STM32F427', flashKiB: 2048 },
  Pixhawk6X: { imu: ['ICM42688', 'ICM20649', 'BMI088', 'ICM45686', 'IIM42652'], mag: ['BMM150', 'IST8310', 'RM3100'], baro: ['ICP201xx', 'BMP388', 'MS5611'], mcu: 'STM32H753', flashKiB: 2048 },
  Pixhawk6C: { imu: ['ICM42688', 'BMI055', 'ICM45686'], mag: ['IST8310'], baro: ['MS5611'], mcu: 'STM32H743', flashKiB: 2048 },
  Pixhawk4: { imu: ['ICM20689', 'BMI055'], mag: ['IST8310'], baro: ['MS5611'], mcu: 'STM32F765', flashKiB: 2048 },
  Durandal: { imu: ['ICM20689', 'BMI088'], mag: ['IST8310'], baro: ['MS5611'], mcu: 'STM32H743', flashKiB: 2048 },
  MatekH743: { imu: ['MPU6000', 'ICM20602', 'ICM42605', 'ICM42688'], baro: ['DPS310', 'BMP280', 'SPL06'], mcu: 'STM32H743', flashKiB: 2048 },
  KakuteH7: { imu: ['ICM42688', 'MPU6000', 'BMI270'], baro: ['BMP280', 'DPS310'], mcu: 'STM32H743', flashKiB: 2048 },
  'SpeedyBeeF405WING': { imu: ['ICM42688', 'BMI270'], baro: ['DPS310', 'SPL06'], mcu: 'STM32F405', flashKiB: 1024 },
  'fmuv3': { imu: ['MPU6000', 'MPU9250', 'L3GD20', 'LSM303D', 'ICM20608'], mag: ['HMC5883', 'LSM303D', 'IST8310'], baro: ['MS5611'], mcu: 'STM32F427', flashKiB: 2048 },
}

/** Known counterfeit / clone signatures (local database, updatable by the company). */
export interface ClonePattern { id: string; boardMatch?: RegExp; usb?: string; flashKiB?: number; description: string; weight: number }
export const CLONE_PATTERNS: ClonePattern[] = [
  { id: 'fmuv2-1mb', boardMatch: /^(fmuv2|Pixhawk1)/i, flashKiB: 1024, description: 'Pixhawk-1 class board limited to 1 MB flash (early STM32F427 silicon) — common in low-cost clones.', weight: 0.4 },
  { id: 'cube-generic-vid', boardMatch: /^Cube/i, usb: '0483:5740', description: 'A Cube-branded board enumerating with the generic STM32 VID/PID instead of CubePilot\'s 0x2DAE.', weight: 0.6 },
  { id: 'holybro-generic-vid', boardMatch: /^(Pixhawk[456]|Durandal|Kakute)/i, usb: '0483:5740', description: 'A Holybro-branded board enumerating with the generic STM32 VID/PID.', weight: 0.4 },
]
