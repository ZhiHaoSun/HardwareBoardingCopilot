import type { PinCapability } from './esp32Pinout';
import { getDefaultPinsForBoard, isValidPinForBoard, type BoardId } from './boardProfiles';

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export interface ComponentAlternative {
  id: string;
  name: string;
  shortName: string;
  sku: string;
  protocol: string;
  requiredCapability: PinCapability;
  primaryPin: string;
  secondaryPin?: string;
  powerRail: '3V3' | '5V';
  i2cAddress?: string;
  unitPriceUsd: number;
  stockCount: number;
  note: string;
  driverHint: string;
}

export interface ComponentItem {
  id: string;
  name: string;
  shortName: string;
  sku: string;
  protocol: string;
  defaultPin: string; // Human-readable label e.g. 'GPIO 21 / 22'
  primaryPin: string; // Pin ID in ESP32_PIN_MAP e.g. 'GPIO21'
  secondaryPin?: string; // Optional 2nd pin ID e.g. 'GPIO22'
  requiredCapability: PinCapability;
  powerRail: '3V3' | '5V';
  i2cAddress?: string;
  wireColor: string;
  unitPriceUsd: number;
  stockCount: number;
  stockStatus: StockStatus;
  simEffect: string;
  slotPosition3D: [number, number, number];
  alternative?: ComponentAlternative;
}

export const BASE_BOARD_COST_USD = 22.5; // Genuine ESP32 DevKit V1 + USB-C & Jumper Harness

export const GALLERY_COMPONENTS: ComponentItem[] = [
  {
    id: 'oled-ssd1306',
    name: '0.96" OLED Display (SSD1306)',
    shortName: 'OLED Screen',
    sku: 'OLED-096-SSD1306',
    protocol: 'I2C',
    defaultPin: 'GPIO 21 / 22',
    primaryPin: 'GPIO21',
    secondaryPin: 'GPIO22',
    requiredCapability: 'I2C_SDA',
    powerRail: '3V3',
    i2cAddress: '0x3C',
    wireColor: '#38bdf8',
    unitPriceUsd: 9.95,
    stockCount: 42,
    stockStatus: 'in_stock',
    simEffect: 'Shows live 128×64 Chrome Dino jumping demo',
    slotPosition3D: [3.6, 0.25, -1.65],
    alternative: {
      id: 'oled-sh1106',
      name: '1.3" OLED Display (SH1106)',
      shortName: '1.3" SH1106 OLED',
      sku: 'OLED-130-SH1106',
      protocol: 'I2C',
      requiredCapability: 'I2C_SDA',
      primaryPin: 'GPIO21',
      secondaryPin: 'GPIO22',
      powerRail: '3V3',
      i2cAddress: '0x3C',
      unitPriceUsd: 8.95,
      stockCount: 85,
      note: 'Same I2C bus (0x3C), larger 1.3" display, -$1.00 savings',
      driverHint: 'sh1106.SH1106_I2C(128, 64, i2c, addr=0x3C)',
    },
  },
  {
    id: 'buzzer-passive',
    name: 'Ring Bell (Passive Piezo Buzzer)',
    shortName: 'Ring Bell',
    sku: 'BZ-PIEZO-PASSIVE',
    protocol: 'PWM',
    defaultPin: 'GPIO 18',
    primaryPin: 'GPIO18',
    requiredCapability: 'PWM',
    powerRail: '3V3',
    wireColor: '#facc15',
    unitPriceUsd: 3.5,
    stockCount: 120,
    stockStatus: 'in_stock',
    simEffect: 'Retro Web Audio chirp + 3D acoustic rings on Dino jump',
    slotPosition3D: [3.4, 0.22, 0.45],
    alternative: {
      id: 'buzzer-active',
      name: 'Active 3.3V Piezo Buzzer',
      shortName: 'Active Buzzer',
      sku: 'BZ-ACT-3V3',
      protocol: 'GPIO OUT',
      requiredCapability: 'GPIO_OUT',
      primaryPin: 'GPIO18',
      powerRail: '3V3',
      unitPriceUsd: 2.75,
      stockCount: 210,
      note: 'Direct digital GPIO HIGH/LOW drive (no PWM timer needed), -$0.75 savings',
      driverHint: 'Pin(18, Pin.OUT) pulse for 90ms',
    },
  },
  {
    id: 'led-bulb',
    name: 'Light Bulb (High-Bright LED)',
    shortName: 'Light Bulb',
    sku: 'LED-BULB-WW',
    protocol: 'GPIO / PWM',
    defaultPin: 'GPIO 19',
    primaryPin: 'GPIO19',
    requiredCapability: 'PWM',
    powerRail: '3V3',
    wireColor: '#fb923c',
    unitPriceUsd: 2.95,
    stockCount: 250,
    stockStatus: 'in_stock',
    simEffect: 'Emissive glow + dynamic 3D PointLight on every Dino jump',
    slotPosition3D: [3.45, 0.28, 1.85],
    alternative: {
      id: 'led-ws2812-single',
      name: 'WS2812B Single NeoPixel LED',
      shortName: 'Single NeoPixel',
      sku: 'LED-WS2812B-1X',
      protocol: '1-Wire',
      requiredCapability: 'ONE_WIRE',
      primaryPin: 'GPIO19',
      powerRail: '5V',
      unitPriceUsd: 3.95,
      stockCount: 180,
      note: 'Full RGB color feedback via neopixel driver (+$1.00)',
      driverHint: 'neopixel.NeoPixel(Pin(19), 1)',
    },
  },
  {
    id: 'button-tactile',
    name: 'Tactile Push Button',
    shortName: 'Push Button',
    sku: 'BTN-TACT-12MM',
    protocol: 'GPIO IN',
    defaultPin: 'GPIO 4',
    primaryPin: 'GPIO4',
    requiredCapability: 'GPIO_IN',
    powerRail: '3V3',
    wireColor: '#34d399',
    unitPriceUsd: 2.5,
    stockCount: 300,
    stockStatus: 'in_stock',
    simEffect: 'Click in 3D (or Spacebar) to trigger manual Dino jump',
    slotPosition3D: [1.75, 0.16, 3.75],
    alternative: {
      id: 'button-ttp223',
      name: 'TTP223 Capacitive Touch Sensor',
      shortName: 'Touch Pad',
      sku: 'BTN-TTP223-CAP',
      protocol: 'GPIO IN',
      requiredCapability: 'GPIO_IN',
      primaryPin: 'GPIO4',
      powerRail: '3V3',
      unitPriceUsd: 3.45,
      stockCount: 145,
      note: 'Zero-bounce capacitive touch drop-in (+$0.95)',
      driverHint: 'Pin(4, Pin.IN) active HIGH touch trigger',
    },
  },
  {
    id: 'neopixel-ring',
    name: 'WS2812B 8-LED RGB Ring',
    shortName: 'NeoPixel Ring',
    sku: 'LED-WS2812B-R8',
    protocol: '1-Wire',
    defaultPin: 'GPIO 23',
    primaryPin: 'GPIO23',
    requiredCapability: 'ONE_WIRE',
    powerRail: '5V',
    wireColor: '#c084fc',
    unitPriceUsd: 8.95,
    stockCount: 0,
    stockStatus: 'out_of_stock',
    simEffect: 'Starts off; lights up & rings only when triggered by firmware code',
    slotPosition3D: [3.5, 0.14, -3.3],
    alternative: {
      id: 'sk6812-ring',
      name: 'SK6812 8-LED RGBW Ring',
      shortName: 'SK6812 RGBW Ring',
      sku: 'LED-SK6812-R8W',
      protocol: '1-Wire',
      requiredCapability: 'ONE_WIRE',
      primaryPin: 'GPIO23',
      powerRail: '5V',
      unitPriceUsd: 7.95,
      stockCount: 94,
      note: 'Pin-compatible drop-in, adds dedicated Warm White LED, -$1.00 savings',
      driverHint: 'neopixel.NeoPixel(Pin(23), 8, bpp=4)',
    },
  },
  {
    id: 'servo-sg90',
    name: 'SG90 Micro Servo Motor',
    shortName: 'SG90 Servo',
    sku: 'MOT-SG90-9G',
    protocol: 'PWM',
    defaultPin: 'GPIO 25',
    primaryPin: 'GPIO25',
    requiredCapability: 'PWM',
    powerRail: '5V',
    wireColor: '#f472b6',
    unitPriceUsd: 6.5,
    stockCount: 3,
    stockStatus: 'low_stock',
    simEffect: '3D rotating horn waving on high score milestones',
    slotPosition3D: [-3.55, 0.28, -0.3],
    alternative: {
      id: 'servo-mg90s',
      name: 'MG90S Metal Gear Micro Servo',
      shortName: 'MG90S Servo',
      sku: 'MOT-MG90S-METAL',
      protocol: 'PWM',
      requiredCapability: 'PWM',
      primaryPin: 'GPIO25',
      powerRail: '5V',
      unitPriceUsd: 9.5,
      stockCount: 64,
      note: 'Higher-torque metal gear drop-in (50 Hz PWM, +$3.00)',
      driverHint: 'PWM(Pin(25), freq=50) identical 500–2400us pulse',
    },
  },
  {
    id: 'dht22',
    name: 'DHT22 Temp & Humidity Sensor',
    shortName: 'DHT22 Sensor',
    sku: 'SENS-DHT22',
    protocol: '1-Wire',
    defaultPin: 'GPIO 26',
    primaryPin: 'GPIO26',
    requiredCapability: 'ONE_WIRE',
    powerRail: '3V3',
    wireColor: '#2dd4bf',
    unitPriceUsd: 9.95,
    stockCount: 0,
    stockStatus: 'out_of_stock',
    simEffect: 'Interactive simulated temp/humidity telemetry readout',
    slotPosition3D: [-3.55, 0.25, 1.15],
    alternative: {
      id: 'bme280-i2c',
      name: 'BME280 Temp/Hum/Pressure (I2C)',
      shortName: 'BME280 I2C',
      sku: 'SENS-BME280-I2C',
      protocol: 'I2C',
      requiredCapability: 'I2C_SDA',
      primaryPin: 'GPIO21',
      secondaryPin: 'GPIO22',
      powerRail: '3V3',
      i2cAddress: '0x76',
      unitPriceUsd: 8.5,
      stockCount: 78,
      note: 'Shares I2C bus with OLED (0x76), faster readout + barometric pressure, -$1.45 cheaper',
      driverHint: 'bme280.BME280(i2c=i2c, address=0x76)',
    },
  },
  {
    id: 'ultrasonic-hcsr04',
    name: 'HC-SR04 Ultrasonic Distance',
    shortName: 'Ultrasonic',
    sku: 'SENS-HCSR04P',
    protocol: '2× GPIO',
    defaultPin: 'GPIO 27 / 14',
    primaryPin: 'GPIO27',
    secondaryPin: 'GPIO14',
    requiredCapability: 'GPIO_OUT',
    powerRail: '5V',
    wireColor: '#60a5fa',
    unitPriceUsd: 4.95,
    stockCount: 65,
    stockStatus: 'in_stock',
    simEffect: 'Proximity slider (< 15 cm) triggers hands-free Dino jump',
    slotPosition3D: [-3.55, 0.28, 2.55],
    alternative: {
      id: 'vl53l0x-tof',
      name: 'VL53L0X Laser ToF Distance (I2C)',
      shortName: 'VL53L0X ToF',
      sku: 'SENS-VL53L0X-I2C',
      protocol: 'I2C',
      requiredCapability: 'I2C_SDA',
      primaryPin: 'GPIO21',
      secondaryPin: 'GPIO22',
      powerRail: '3V3',
      i2cAddress: '0x29',
      unitPriceUsd: 11.95,
      stockCount: 52,
      note: 'Native 3.3V I2C laser ranging (0x29), frees 2 GPIOs & needs no 5V divider (+$7.00)',
      driverHint: 'vl53l0x.VL53L0X(i2c) on 0x29',
    },
  },
  {
    id: 'rotary-encoder',
    name: 'KY-040 Rotary Encoder Knob',
    shortName: 'Rotary Knob',
    sku: 'ENC-KY040',
    protocol: '2× GPIO',
    defaultPin: 'GPIO 16 / 17',
    primaryPin: 'GPIO16',
    secondaryPin: 'GPIO17',
    requiredCapability: 'GPIO_IN',
    powerRail: '3V3',
    wireColor: '#a78bfa',
    unitPriceUsd: 4.95,
    stockCount: 50,
    stockStatus: 'in_stock',
    simEffect: 'Rotatable 3D knob tuning Dino speed & LED brightness',
    slotPosition3D: [-1.75, 0.24, 3.75],
    alternative: {
      id: 'pot-10k',
      name: '10kΩ Linear Potentiometer',
      shortName: '10kΩ Pot',
      sku: 'POT-10K-LIN',
      protocol: 'ADC1',
      requiredCapability: 'ADC1',
      primaryPin: 'GPIO33',
      powerRail: '3V3',
      unitPriceUsd: 2.95,
      stockCount: 190,
      note: 'Single analog pin, saves 1 I/O pin & -$2.00 cheaper',
      driverHint: 'ADC(Pin(33), atten=ADC.ATTN_11DB)',
    },
  },
  {
    id: 'ldr-sensor',
    name: 'Photoresistor (LDR) Light Sensor',
    shortName: 'Light Sensor',
    sku: 'SENS-LDR-ADC',
    protocol: 'ADC1',
    defaultPin: 'GPIO 32',
    primaryPin: 'GPIO32',
    requiredCapability: 'ADC1',
    powerRail: '3V3',
    wireColor: '#fbbf24',
    unitPriceUsd: 3.25,
    stockCount: 88,
    stockStatus: 'in_stock',
    simEffect: 'Ambient light slider toggles Dino OLED Day/Night mode',
    slotPosition3D: [-3.55, 0.2, -1.85],
    alternative: {
      id: 'bh1750-lux',
      name: 'BH1750 Digital Lux Sensor (I2C)',
      shortName: 'BH1750 Lux',
      sku: 'SENS-BH1750-I2C',
      protocol: 'I2C',
      requiredCapability: 'I2C_SDA',
      primaryPin: 'GPIO21',
      secondaryPin: 'GPIO22',
      powerRail: '3V3',
      i2cAddress: '0x23',
      unitPriceUsd: 5.5,
      stockCount: 73,
      note: 'Calibrated digital lux over shared I2C bus (0x23), +$2.25',
      driverHint: 'bh1750.BH1750(i2c, addr=0x23)',
    },
  },
];

export interface EcommerceLinks {
  amazonUrl: string;
  taobaoUrl: string;
}

const ECOMMERCE_QUERIES: Record<string, { amazon: string; taobao: string }> = {
  esp32: {
    amazon: 'ESP32 DevKit V1 WROOM-32 development board',
    taobao: 'ESP32 DevKit V1 开发板',
  },
  'arduino-uno': {
    amazon: 'Arduino Uno R3 ATmega328P board',
    taobao: 'Arduino Uno R3 开发板',
  },
  'esp32-s3-box': {
    amazon: 'Espressif ESP32-S3-BOX',
    taobao: '乐鑫 ESP32-S3-BOX',
  },
  'oled-ssd1306': {
    amazon: '0.96 inch SSD1306 I2C OLED display',
    taobao: '0.96寸 SSD1306 OLED I2C',
  },
  'oled-sh1106': {
    amazon: '1.3 inch SH1106 I2C OLED display',
    taobao: '1.3寸 SH1106 OLED I2C',
  },
  'buzzer-passive': {
    amazon: 'passive piezo buzzer module 3.3V',
    taobao: '无源蜂鸣器模块',
  },
  'buzzer-active': {
    amazon: 'active piezo buzzer module 3.3V',
    taobao: '有源蜂鸣器模块 3.3V',
  },
  'led-bulb': {
    amazon: 'high bright LED module Arduino ESP32',
    taobao: '高亮LED灯模块',
  },
  'led-ws2812-single': {
    amazon: 'WS2812B single RGB LED breakout module',
    taobao: 'WS2812B 单颗 RGB LED 模块',
  },
  'button-tactile': {
    amazon: 'tactile push button module 12mm',
    taobao: '轻触按键模块 12mm',
  },
  'button-ttp223': {
    amazon: 'TTP223 capacitive touch sensor module',
    taobao: 'TTP223 电容触摸开关模块',
  },
  'neopixel-ring': {
    amazon: 'WS2812B 8 LED RGB ring',
    taobao: 'WS2812B 8位 RGB 灯环',
  },
  'sk6812-ring': {
    amazon: 'SK6812 8 LED RGBW ring',
    taobao: 'SK6812 8位 RGBW 灯环',
  },
  'servo-sg90': {
    amazon: 'SG90 9g micro servo motor',
    taobao: 'SG90 9g 舵机',
  },
  'servo-mg90s': {
    amazon: 'MG90S metal gear micro servo',
    taobao: 'MG90S 金属齿轮舵机',
  },
  dht22: {
    amazon: 'DHT22 AM2302 temperature humidity sensor module',
    taobao: 'DHT22 温湿度传感器模块',
  },
  'bme280-i2c': {
    amazon: 'BME280 I2C temperature humidity pressure sensor',
    taobao: 'BME280 I2C 传感器模块',
  },
  'ultrasonic-hcsr04': {
    amazon: 'HC-SR04P ultrasonic distance sensor 3.3V',
    taobao: 'HC-SR04P 超声波测距模块',
  },
  'vl53l0x-tof': {
    amazon: 'VL53L0X laser time of flight distance sensor',
    taobao: 'VL53L0X 激光测距传感器',
  },
  'rotary-encoder': {
    amazon: 'KY-040 rotary encoder module',
    taobao: 'KY-040 旋转编码器模块',
  },
  'pot-10k': {
    amazon: '10k linear potentiometer module',
    taobao: '10K 线性电位器模块',
  },
  'ldr-sensor': {
    amazon: 'LDR photoresistor light sensor module',
    taobao: '光敏电阻传感器模块',
  },
  'bh1750-lux': {
    amazon: 'BH1750 GY-302 digital light intensity I2C module',
    taobao: 'BH1750 光照强度传感器 I2C',
  },
};

export function getEcommerceLinks(itemId: string, fallbackName?: string): EcommerceLinks {
  const q = ECOMMERCE_QUERIES[itemId] ?? {
    amazon: fallbackName || itemId,
    taobao: fallbackName || itemId,
  };
  return {
    amazonUrl: `https://www.amazon.com/s?k=${encodeURIComponent(q.amazon)}`,
    taobaoUrl: `https://s.taobao.com/search?q=${encodeURIComponent(q.taobao)}`,
  };
}

export const INITIAL_ATTACHED_IDS = [
  'oled-ssd1306',
  'buzzer-passive',
  'led-bulb',
  'button-tactile',
];

export type ComponentBehavior =
  | 'default'
  | 'on_jump'
  | 'on_game_over'
  | 'when_not_game_over'
  | 'blink_on_game_over'
  | 'on_milestone'
  | 'when_night'
  | 'when_near'
  | 'always_on'
  | 'always_off'
  | 'when_button_pressed'
  | 'when_button_not_pressed'
  | 'blink'
  | 'flash_wave_1'
  | 'flash_wave_2'
  | 'flash_wave_3'
  | 'flash_wave_4'
  | 'shimmer';

export interface ExtraComponentInstance {
  instanceId: string;
  baseId: string;
  customName?: string;
  primaryPin: string;
  secondaryPin?: string;
  behavior: ComponentBehavior;
  customColor?: string;
  slotPosition3D: [number, number, number];
}

export interface ActiveComponentView {
  instanceId: string;
  baseId: string;
  effectiveId: string;
  isSwapped: boolean;
  isExtraInstance?: boolean;
  name: string;
  shortName: string;
  sku: string;
  protocol: string;
  requiredCapability: PinCapability;
  primaryPin: string;
  secondaryPin?: string;
  powerRail: '3V3' | '5V';
  i2cAddress?: string;
  wireColor: string;
  unitPriceUsd: number;
  stockCount: number;
  stockStatus: StockStatus;
  simEffect: string;
  slotPosition3D: [number, number, number];
  behavior: ComponentBehavior;
  customColor?: string;
  driverHint?: string;
}

export function resolveComponentView(
  item: ComponentItem,
  swappedMap: Record<string, ComponentAlternative>,
  pinOverrides: Record<string, { primaryPin: string; secondaryPin?: string }>,
  positionOverrides: Record<string, [number, number, number]> = {},
  behaviorOverrides: Record<string, { behavior: ComponentBehavior; customColor?: string }> = {},
  boardId: BoardId = 'esp32',
): ActiveComponentView {
  const alt = swappedMap[item.id];
  const rawOverride = pinOverrides[item.id];
  const override =
    rawOverride && isValidPinForBoard(rawOverride.primaryPin, boardId)
      ? rawOverride
      : undefined;
  const position3D = positionOverrides[item.id] ?? item.slotPosition3D;
  const behaviorCfg = behaviorOverrides[item.id];
  const behavior: ComponentBehavior = behaviorCfg?.behavior ?? 'default';

  if (alt) {
    const boardDefault = getDefaultPinsForBoard(alt.id, boardId, alt.primaryPin, alt.secondaryPin);
    return {
      instanceId: item.id,
      baseId: item.id,
      effectiveId: alt.id,
      isSwapped: true,
      name: alt.name,
      shortName: alt.shortName,
      sku: alt.sku,
      protocol: alt.protocol,
      requiredCapability: alt.requiredCapability,
      primaryPin: override?.primaryPin ?? boardDefault.primaryPin,
      secondaryPin:
        override && override.secondaryPin && isValidPinForBoard(override.secondaryPin, boardId)
          ? override.secondaryPin
          : boardDefault.secondaryPin,
      powerRail: alt.powerRail,
      i2cAddress: alt.i2cAddress,
      wireColor: item.wireColor,
      unitPriceUsd: alt.unitPriceUsd,
      stockCount: alt.stockCount,
      stockStatus: alt.stockCount > 10 ? 'in_stock' : alt.stockCount > 0 ? 'low_stock' : 'out_of_stock',
      simEffect: item.simEffect,
      slotPosition3D: position3D,
      behavior,
      customColor: behaviorCfg?.customColor,
      driverHint: alt.driverHint,
    };
  }

  const boardDefault = getDefaultPinsForBoard(item.id, boardId, item.primaryPin, item.secondaryPin);
  return {
    instanceId: item.id,
    baseId: item.id,
    effectiveId: item.id,
    isSwapped: false,
    name: item.name,
    shortName: item.shortName,
    sku: item.sku,
    protocol: item.protocol,
    requiredCapability: item.requiredCapability,
    primaryPin: override?.primaryPin ?? boardDefault.primaryPin,
    secondaryPin:
      override && override.secondaryPin && isValidPinForBoard(override.secondaryPin, boardId)
        ? override.secondaryPin
        : boardDefault.secondaryPin,
    powerRail: item.powerRail,
    i2cAddress: item.i2cAddress,
    wireColor: item.wireColor,
    unitPriceUsd: item.unitPriceUsd,
    stockCount: item.stockCount,
    stockStatus: item.stockStatus,
    simEffect: item.simEffect,
    slotPosition3D: position3D,
    behavior,
    customColor: behaviorCfg?.customColor,
  };
}

export function resolveExtraInstanceView(
  extra: ExtraComponentInstance,
  swappedMap: Record<string, ComponentAlternative>,
  pinOverrides: Record<string, { primaryPin: string; secondaryPin?: string }>,
  positionOverrides: Record<string, [number, number, number]>,
  behaviorOverrides: Record<string, { behavior: ComponentBehavior; customColor?: string }>,
  boardId: BoardId = 'esp32',
): ActiveComponentView | null {
  const baseItem = GALLERY_COMPONENTS.find((c) => c.id === extra.baseId);
  if (!baseItem) return null;
  const resolvedBase = resolveComponentView(baseItem, swappedMap, {}, {}, {}, boardId);
  const rawPinOvr = pinOverrides[extra.instanceId];
  const pinOvr =
    rawPinOvr && isValidPinForBoard(rawPinOvr.primaryPin, boardId) ? rawPinOvr : undefined;
  const posOvr = positionOverrides[extra.instanceId];
  const behOvr = behaviorOverrides[extra.instanceId];
  const primaryPin =
    pinOvr?.primaryPin ??
    (isValidPinForBoard(extra.primaryPin, boardId) ? extra.primaryPin : resolvedBase.primaryPin);
  const secondaryPin =
    pinOvr?.secondaryPin && isValidPinForBoard(pinOvr.secondaryPin, boardId)
      ? pinOvr.secondaryPin
      : extra.secondaryPin && isValidPinForBoard(extra.secondaryPin, boardId)
        ? extra.secondaryPin
        : resolvedBase.secondaryPin;
  return {
    ...resolvedBase,
    instanceId: extra.instanceId,
    isExtraInstance: true,
    name: extra.customName || `${resolvedBase.name} #2`,
    shortName: extra.customName || `${resolvedBase.shortName} #2`,
    primaryPin,
    secondaryPin,
    slotPosition3D: posOvr ?? extra.slotPosition3D,
    behavior: behOvr?.behavior ?? extra.behavior,
    customColor: behOvr?.customColor ?? extra.customColor,
  };
}
