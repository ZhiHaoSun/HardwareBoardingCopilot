export type PinCapability =
  | 'GPIO_OUT'
  | 'GPIO_IN'
  | 'PWM'
  | 'ADC1'
  | 'I2C_SDA'
  | 'I2C_SCL'
  | 'ONE_WIRE'
  | 'POWER_3V3'
  | 'POWER_5V'
  | 'GND'
  | 'RESET'
  | 'UART0';

export interface Esp32PinSpec {
  id: string; // e.g. 'GPIO21', 'GND_L', '3V3', 'VIN'
  label: string; // Silkscreen label
  gpio: number | null;
  side: 'left' | 'right';
  index: number; // 0 (top, near antenna) .. 14 (bottom, near USB)
  position3D: [number, number, number];
  capabilities: PinCapability[];
  inputOnly: boolean;
  strapping: boolean;
  strappingNote?: string;
  uartReserved?: boolean;
  voltage: string;
  description: string;
}

export interface OnboardComponentSpec {
  id: string;
  name: string;
  partNumber: string;
  category: string;
  voltage: string;
  specs: string[];
  description: string;
}

// Physical board geometry constants (1 unit ≈ 10mm)
// ESP32 DevKit V1 30-pin is ~28mm wide x 55mm long
export const BOARD_WIDTH = 2.8;
export const BOARD_LENGTH = 5.5;
export const BOARD_THICKNESS = 0.16;
export const PIN_HEADER_X = 1.18;
export const PIN_PITCH = 0.254; // 2.54mm standard header pitch
export const PIN_START_Z = -1.78;

function pinPos(side: 'left' | 'right', index: number): [number, number, number] {
  const x = side === 'left' ? -PIN_HEADER_X : PIN_HEADER_X;
  const z = PIN_START_Z + index * PIN_PITCH;
  return [x, BOARD_THICKNESS / 2 + 0.18, z];
}

export const ESP32_PINS: Esp32PinSpec[] = [
  // ================= LEFT HEADER (Top to Bottom, 15 pins) =================
  {
    id: 'EN',
    label: 'EN',
    gpio: null,
    side: 'left',
    index: 0,
    position3D: pinPos('left', 0),
    capabilities: ['RESET'],
    inputOnly: true,
    strapping: false,
    voltage: '3.3V',
    description: 'Chip Enable / Active-low hardware reset line.',
  },
  {
    id: 'GPIO36',
    label: 'VP (36)',
    gpio: 36,
    side: 'left',
    index: 1,
    position3D: pinPos('left', 1),
    capabilities: ['GPIO_IN', 'ADC1'],
    inputOnly: true,
    strapping: false,
    voltage: '0–3.3V (Input Only)',
    description: 'ADC1_CH0 (Sensor VP). Input-only; no output driver or internal pull-up.',
  },
  {
    id: 'GPIO39',
    label: 'VN (39)',
    gpio: 39,
    side: 'left',
    index: 2,
    position3D: pinPos('left', 2),
    capabilities: ['GPIO_IN', 'ADC1'],
    inputOnly: true,
    strapping: false,
    voltage: '0–3.3V (Input Only)',
    description: 'ADC1_CH3 (Sensor VN). Input-only; no output driver or internal pull-up.',
  },
  {
    id: 'GPIO34',
    label: 'D34',
    gpio: 34,
    side: 'left',
    index: 3,
    position3D: pinPos('left', 3),
    capabilities: ['GPIO_IN', 'ADC1'],
    inputOnly: true,
    strapping: false,
    voltage: '0–3.3V (Input Only)',
    description: 'ADC1_CH6. Input-only pin; cannot drive LEDs, PWM buzzers, or I2C.',
  },
  {
    id: 'GPIO35',
    label: 'D35',
    gpio: 35,
    side: 'left',
    index: 4,
    position3D: pinPos('left', 4),
    capabilities: ['GPIO_IN', 'ADC1'],
    inputOnly: true,
    strapping: false,
    voltage: '0–3.3V (Input Only)',
    description: 'ADC1_CH7. Input-only pin with no output buffer or internal pull resistors.',
  },
  {
    id: 'GPIO32',
    label: 'D32',
    gpio: 32,
    side: 'left',
    index: 5,
    position3D: pinPos('left', 5),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ADC1', 'ONE_WIRE'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Safe General I/O + Wi-Fi-safe ADC1_CH4 (12-bit 0–4095) + Touch9.',
  },
  {
    id: 'GPIO33',
    label: 'D33',
    gpio: 33,
    side: 'left',
    index: 6,
    position3D: pinPos('left', 6),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ADC1', 'ONE_WIRE'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Safe General I/O + Wi-Fi-safe ADC1_CH5 (12-bit 0–4095) + Touch8.',
  },
  {
    id: 'GPIO25',
    label: 'D25',
    gpio: 25,
    side: 'left',
    index: 7,
    position3D: pinPos('left', 7),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Safe General I/O + PWM + DAC1 (8-bit analog output). Ideal for servos.',
  },
  {
    id: 'GPIO26',
    label: 'D26',
    gpio: 26,
    side: 'left',
    index: 8,
    position3D: pinPos('left', 8),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Safe General I/O + PWM + DAC2. Great for 1-Wire sensors (DHT22).',
  },
  {
    id: 'GPIO27',
    label: 'D27',
    gpio: 27,
    side: 'left',
    index: 9,
    position3D: pinPos('left', 9),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Safe General I/O + PWM + Touch7. Ideal for ultrasonic TRIG.',
  },
  {
    id: 'GPIO14',
    label: 'D14',
    gpio: 14,
    side: 'left',
    index: 10,
    position3D: pinPos('left', 10),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Safe General I/O + HSPI CLK + PWM (outputs brief PWM pulse on boot).',
  },
  {
    id: 'GPIO12',
    label: 'D12',
    gpio: 12,
    side: 'left',
    index: 11,
    position3D: pinPos('left', 11),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: true,
    strappingNote: 'Strapping pin (MTDI): Pulling HIGH at boot sets Flash voltage to 1.8V and causes boot failure.',
    voltage: '3.3V',
    description: 'Strapping pin! Keep LOW at boot to avoid 1.8V flash brownout.',
  },
  {
    id: 'GND_L',
    label: 'GND',
    gpio: null,
    side: 'left',
    index: 12,
    position3D: pinPos('left', 12),
    capabilities: ['GND'],
    inputOnly: false,
    strapping: false,
    voltage: '0V',
    description: 'Common Ground reference (left rail).',
  },
  {
    id: 'GPIO13',
    label: 'D13',
    gpio: 13,
    side: 'left',
    index: 13,
    position3D: pinPos('left', 13),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Safe General I/O + HSPI MOSI + PWM + Touch4.',
  },
  {
    id: 'VIN',
    label: 'VIN (5V)',
    gpio: null,
    side: 'left',
    index: 14,
    position3D: pinPos('left', 14),
    capabilities: ['POWER_5V'],
    inputOnly: false,
    strapping: false,
    voltage: '5.0V USB',
    description: 'Direct 5V power rail from USB (use for SG90 Servo, WS2812B Ring, HC-SR04).',
  },

  // ================= RIGHT HEADER (Top to Bottom, 15 pins) =================
  {
    id: 'GPIO23',
    label: 'D23',
    gpio: 23,
    side: 'right',
    index: 0,
    position3D: pinPos('right', 0),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Safe General I/O + VSPI MOSI + PWM. Default NeoPixel/SK6812 data pin.',
  },
  {
    id: 'GPIO22',
    label: 'D22',
    gpio: 22,
    side: 'right',
    index: 1,
    position3D: pinPos('right', 1),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'I2C_SCL'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Default Hardware I2C SCL (shared clock bus for OLED, BME280, VL53L0X).',
  },
  {
    id: 'GPIO1',
    label: 'TX0',
    gpio: 1,
    side: 'right',
    index: 2,
    position3D: pinPos('right', 2),
    capabilities: ['UART0', 'GPIO_OUT'],
    inputOnly: false,
    strapping: false,
    uartReserved: true,
    voltage: '3.3V',
    description: 'UART0 TX connected to CP2102 USB bridge for WebSerial REPL.',
  },
  {
    id: 'GPIO3',
    label: 'RX0',
    gpio: 3,
    side: 'right',
    index: 3,
    position3D: pinPos('right', 3),
    capabilities: ['UART0', 'GPIO_IN'],
    inputOnly: false,
    strapping: false,
    uartReserved: true,
    voltage: '3.3V',
    description: 'UART0 RX connected to CP2102 USB bridge for WebSerial REPL.',
  },
  {
    id: 'GPIO21',
    label: 'D21',
    gpio: 21,
    side: 'right',
    index: 4,
    position3D: pinPos('right', 4),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'I2C_SDA'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Default Hardware I2C SDA (shared data bus for OLED, BME280, VL53L0X).',
  },
  {
    id: 'GPIO19',
    label: 'D19',
    gpio: 19,
    side: 'right',
    index: 5,
    position3D: pinPos('right', 5),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Safe General I/O + VSPI MISO + PWM. Default High-Bright LED pin.',
  },
  {
    id: 'GPIO18',
    label: 'D18',
    gpio: 18,
    side: 'right',
    index: 6,
    position3D: pinPos('right', 6),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Safe General I/O + VSPI SCK + PWM. Default Ring Bell piezo buzzer pin.',
  },
  {
    id: 'GPIO5',
    label: 'D5',
    gpio: 5,
    side: 'right',
    index: 7,
    position3D: pinPos('right', 7),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: true,
    strappingNote: 'Strapping pin (VSPI CS0): Outputs PWM signal at boot; controls SDIO slave timing.',
    voltage: '3.3V',
    description: 'Strapping pin + VSPI CS0. Usable with caution (boot glitch).',
  },
  {
    id: 'GPIO17',
    label: 'TX2 (17)',
    gpio: 17,
    side: 'right',
    index: 8,
    position3D: pinPos('right', 8),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Safe General I/O + UART2 TX + PWM. Great for rotary encoder DT.',
  },
  {
    id: 'GPIO16',
    label: 'RX2 (16)',
    gpio: 16,
    side: 'right',
    index: 9,
    position3D: pinPos('right', 9),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Safe General I/O + UART2 RX + PWM. Great for rotary encoder CLK.',
  },
  {
    id: 'GPIO4',
    label: 'D4',
    gpio: 4,
    side: 'right',
    index: 10,
    position3D: pinPos('right', 10),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V',
    description: 'Safe General I/O + PWM + Touch0. Default Tactile Push Button pin.',
  },
  {
    id: 'GPIO2',
    label: 'D2',
    gpio: 2,
    side: 'right',
    index: 11,
    position3D: pinPos('right', 11),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: true,
    strappingNote: 'Strapping pin + Onboard Blue LED: Must be LOW/floating to enter serial flashing mode.',
    voltage: '3.3V',
    description: 'Strapping pin connected to onboard Blue LED. Avoid pulling HIGH at boot.',
  },
  {
    id: 'GPIO15',
    label: 'D15',
    gpio: 15,
    side: 'right',
    index: 12,
    position3D: pinPos('right', 12),
    capabilities: ['GPIO_OUT', 'GPIO_IN', 'PWM', 'ONE_WIRE'],
    inputOnly: false,
    strapping: true,
    strappingNote: 'Strapping pin (MTDO): Outputs PWM at boot; pulling LOW silences ROM boot logs.',
    voltage: '3.3V',
    description: 'Strapping pin + HSPI CS0. Outputs brief PWM signal on reset.',
  },
  {
    id: 'GND_R',
    label: 'GND',
    gpio: null,
    side: 'right',
    index: 13,
    position3D: pinPos('right', 13),
    capabilities: ['GND'],
    inputOnly: false,
    strapping: false,
    voltage: '0V',
    description: 'Common Ground reference (right rail).',
  },
  {
    id: '3V3',
    label: '3V3',
    gpio: null,
    side: 'right',
    index: 14,
    position3D: pinPos('right', 14),
    capabilities: ['POWER_3V3'],
    inputOnly: false,
    strapping: false,
    voltage: '3.3V (800 mA max)',
    description: 'Regulated 3.3V output from AMS1117-3.3 LDO (safe for OLED, sensors, logic).',
  },
];

export const ESP32_PIN_MAP: Record<string, Esp32PinSpec> = Object.fromEntries(
  ESP32_PINS.map((pin) => [pin.id, pin]),
);

export const SAFE_GENERAL_GPIOS = [
  'GPIO4',
  'GPIO13',
  'GPIO14',
  'GPIO16',
  'GPIO17',
  'GPIO18',
  'GPIO19',
  'GPIO23',
  'GPIO25',
  'GPIO26',
  'GPIO27',
  'GPIO32',
  'GPIO33',
];

export const ADC1_WIFI_SAFE_GPIOS = [
  'GPIO32',
  'GPIO33',
  'GPIO34',
  'GPIO35',
  'GPIO36',
  'GPIO39',
];

export const ESP32_ONBOARD_PARTS: Record<string, OnboardComponentSpec> = {
  wroom: {
    id: 'wroom',
    name: 'ESP32-WROOM-32 RF Module',
    partNumber: 'ESP32-D0WDQ6',
    category: 'Dual-Core MCU + Wireless',
    voltage: '3.3V Logic',
    specs: [
      'Dual-Core Xtensa LX6 @ 240 MHz',
      '520 KB SRAM · 4 MB SPI Flash',
      '2.4 GHz Wi-Fi 802.11 b/g/n + BLE 4.2',
      'MicroPython v1.23+ Ready',
    ],
    description: 'Main Espressif system-on-module with integrated PCB meander antenna and RF shield.',
  },
  cp2102: {
    id: 'cp2102',
    name: 'CP2102 USB-to-UART Bridge',
    partNumber: 'SiLabs CP2102-GMR',
    category: 'Serial Bridge',
    voltage: '3.3V / 5V USB',
    specs: [
      'USB 2.0 Full-Speed ↔ UART0 (GPIO 1/3)',
      'Up to 1 Mbps baud (115200 default REPL)',
      'Auto-reset DTR/RTS circuit for WebSerial flashing',
    ],
    description: 'Translates Chrome WebSerial USB frames directly into ESP32 MicroPython Raw REPL.',
  },
  ams1117: {
    id: 'ams1117',
    name: 'AMS1117-3.3 Voltage Regulator',
    partNumber: 'AMS1117-3.3 SOT-223',
    category: 'Power LDO',
    voltage: '5V In → 3.3V Out',
    specs: [
      'Max Output Current: 800 mA',
      'Dropout Voltage: ~1.1V',
      'Powers ESP32-WROOM-32 & 3V3 header rail',
    ],
    description: 'Linear regulator stepping USB 5V down to clean 3.3V logic power.',
  },
  usb: {
    id: 'usb',
    name: 'USB-C / Micro-USB Port',
    partNumber: '5V Power + WebSerial Data',
    category: 'Host Interface',
    voltage: '5.0V (500 mA+)',
    specs: [
      'Supplies VIN (5V) rail & AMS1117 input',
      'WebSerial 115200 8N1 over Cloud Run HTTPS',
      'Glows green when live physical ESP32 is attached',
    ],
    description: 'Connects the physical ESP32 DevKit V1 directly to Chrome WebSerial API.',
  },
  en_btn: {
    id: 'en_btn',
    name: 'EN (Hardware Reset) Button',
    partNumber: 'Tactile Reset Switch',
    category: 'Board Control',
    voltage: 'Active LOW',
    specs: ['Pulls EN pin LOW to reboot ESP32', 'Re-runs main.py on release'],
    description: 'Resets the ESP32 microcontroller and restarts the flashed MicroPython script.',
  },
  boot_btn: {
    id: 'boot_btn',
    name: 'BOOT (GPIO 0) Button',
    partNumber: 'Tactile Bootloader Switch',
    category: 'Board Control',
    voltage: 'Active LOW (GPIO 0)',
    specs: ['Hold during reset to enter ROM download mode', 'Usable as user button after boot'],
    description: 'Straps GPIO 0 LOW for serial firmware flashing or custom runtime input.',
  },
};
