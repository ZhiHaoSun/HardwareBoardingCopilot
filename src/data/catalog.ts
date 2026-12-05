export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export interface ComponentItem {
  id: string;
  name: string;
  shortName: string;
  sku: string;
  protocol: string;
  defaultPin: string;
  unitPriceUsd: number;
  stockCount: number;
  stockStatus: StockStatus;
  simEffect: string;
  alternative?: {
    name: string;
    sku: string;
    unitPriceUsd: number;
    stockCount: number;
    note: string;
  };
}

export const BASE_BOARD_COST_USD = 7.5; // ESP32 DevKit V1 ($5.50) + Carrier/Jumpers ($2.00)

export const GALLERY_COMPONENTS: ComponentItem[] = [
  {
    id: 'oled-ssd1306',
    name: '0.96" OLED Display (SSD1306)',
    shortName: 'OLED Screen',
    sku: 'OLED-096-SSD1306',
    protocol: 'I2C',
    defaultPin: 'GPIO 21 / 22',
    unitPriceUsd: 4.5,
    stockCount: 42,
    stockStatus: 'in_stock',
    simEffect: 'Shows live 128×64 Chrome Dino jumping demo',
    alternative: {
      name: '1.3" OLED Display (SH1106)',
      sku: 'OLED-130-SH1106',
      unitPriceUsd: 3.8,
      stockCount: 85,
      note: 'Same I2C bus (0x3C), larger display, -$0.70 savings',
    },
  },
  {
    id: 'buzzer-passive',
    name: 'Ring Bell (Passive Piezo Buzzer)',
    shortName: 'Ring Bell',
    sku: 'BZ-PIEZO-PASSIVE',
    protocol: 'PWM',
    defaultPin: 'GPIO 18',
    unitPriceUsd: 1.2,
    stockCount: 120,
    stockStatus: 'in_stock',
    simEffect: 'Rings when Chrome Dino jumps',
    alternative: {
      name: 'Active 3.3V Piezo Buzzer',
      sku: 'BZ-ACT-3V3',
      unitPriceUsd: 0.85,
      stockCount: 210,
      note: 'Digital GPIO high/low drive, -$0.35 savings',
    },
  },
  {
    id: 'led-bulb',
    name: 'Light Bulb (High-Bright LED)',
    shortName: 'Light Bulb',
    sku: 'LED-BULB-WW',
    protocol: 'GPIO / PWM',
    defaultPin: 'GPIO 19',
    unitPriceUsd: 0.8,
    stockCount: 250,
    stockStatus: 'in_stock',
    simEffect: 'Lights up in 3D when Dino jumps',
  },
  {
    id: 'button-tactile',
    name: 'Tactile Push Button',
    shortName: 'Push Button',
    sku: 'BTN-TACT-12MM',
    protocol: 'GPIO IN',
    defaultPin: 'GPIO 4',
    unitPriceUsd: 0.5,
    stockCount: 300,
    stockStatus: 'in_stock',
    simEffect: 'Triggers manual Dino jump',
  },
  {
    id: 'neopixel-ring',
    name: 'WS2812B 8-LED RGB Ring',
    shortName: 'NeoPixel Ring',
    sku: 'LED-WS2812B-R8',
    protocol: '1-Wire',
    defaultPin: 'GPIO 23',
    unitPriceUsd: 3.2,
    stockCount: 0,
    stockStatus: 'out_of_stock',
    simEffect: 'Rainbow pulse on score milestones',
    alternative: {
      name: 'SK6812 8-LED RGBW Ring',
      sku: 'LED-SK6812-R8W',
      unitPriceUsd: 2.9,
      stockCount: 94,
      note: 'Pin-compatible on GPIO 23, adds warm white LED, -$0.30 savings',
    },
  },
  {
    id: 'servo-sg90',
    name: 'SG90 Micro Servo Motor',
    shortName: 'SG90 Servo',
    sku: 'MOT-SG90-9G',
    protocol: 'PWM',
    defaultPin: 'GPIO 25',
    unitPriceUsd: 3.5,
    stockCount: 3,
    stockStatus: 'low_stock',
    simEffect: 'Waves servo arm on high score',
  },
  {
    id: 'dht22',
    name: 'DHT22 Temp & Humidity Sensor',
    shortName: 'DHT22 Sensor',
    sku: 'SENS-DHT22',
    protocol: '1-Wire',
    defaultPin: 'GPIO 26',
    unitPriceUsd: 5.2,
    stockCount: 0,
    stockStatus: 'out_of_stock',
    simEffect: 'Streams ambient temp & humidity',
    alternative: {
      name: 'BME280 Temp/Hum/Pressure (I2C)',
      sku: 'SENS-BME280-I2C',
      unitPriceUsd: 4.1,
      stockCount: 78,
      note: 'Shares I2C bus with OLED (0x76), faster & -$1.10 cheaper',
    },
  },
  {
    id: 'ultrasonic-hcsr04',
    name: 'HC-SR04 Ultrasonic Distance',
    shortName: 'Ultrasonic',
    sku: 'SENS-HCSR04',
    protocol: '2× GPIO',
    defaultPin: 'GPIO 27 / 14',
    unitPriceUsd: 1.8,
    stockCount: 65,
    stockStatus: 'in_stock',
    simEffect: 'Wave hand to make Dino jump',
  },
  {
    id: 'rotary-encoder',
    name: 'KY-040 Rotary Encoder Knob',
    shortName: 'Rotary Knob',
    sku: 'ENC-KY040',
    protocol: '2× GPIO',
    defaultPin: 'GPIO 16 / 17',
    unitPriceUsd: 1.9,
    stockCount: 50,
    stockStatus: 'in_stock',
    simEffect: 'Tunes Dino game speed & LED dimming',
  },
  {
    id: 'ldr-sensor',
    name: 'Photoresistor (LDR) Light Sensor',
    shortName: 'Light Sensor',
    sku: 'SENS-LDR-ADC',
    protocol: 'ADC1',
    defaultPin: 'GPIO 32',
    unitPriceUsd: 1.1,
    stockCount: 88,
    stockStatus: 'in_stock',
    simEffect: 'Switches Dino OLED Day/Night mode',
  },
];

export const INITIAL_ATTACHED_IDS = [
  'oled-ssd1306',
  'buzzer-passive',
  'led-bulb',
  'button-tactile',
];
