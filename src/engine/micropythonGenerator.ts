import type { ActiveComponentView, ComponentBehavior } from '../data/catalog';
import type { BoardCaseId } from '../data/boardCases';
import { getBoardProfile, type BoardId } from '../data/boardProfiles';
import { DEFAULT_JINGLE_SONG, type MelodyConfig } from './audioEngine';

function gpioNum(pinId: string | undefined, boardId: BoardId, fallback = 18): number {
  if (!pinId) return fallback;
  const spec = getBoardProfile(boardId).pinMap[pinId];
  return spec?.gpio ?? fallback;
}

function behaviorLabel(behavior: ComponentBehavior): string {
  switch (behavior) {
    case 'on_game_over':
      return 'lights up only when Dino hits a barrier (Game Over)';
    case 'when_not_game_over':
      return 'lights up while running, turns off on barrier hit';
    case 'blink_on_game_over':
      return 'blinks rapidly when Dino hits a barrier';
    case 'on_milestone':
      return 'flashes on every 100-point milestone';
    case 'when_night':
      return 'lights up in dark / night mode';
    case 'when_near':
      return 'lights up when ultrasonic distance < 15 cm';
    case 'when_button_not_pressed':
      return 'lights up when button NOT pressed, turns off when pressed';
    case 'when_button_pressed':
      return 'lights up while button is pressed';
    case 'always_on':
      return 'always on';
    case 'always_off':
      return 'always off';
    case 'blink':
      return 'blinks continuously (~2 Hz)';
    case 'flash_wave_1':
      return 'multi-color flash shine channel 1';
    case 'flash_wave_2':
      return 'multi-color flash shine channel 2';
    case 'flash_wave_3':
      return 'multi-color flash shine channel 3';
    case 'flash_wave_4':
      return 'multi-color flash shine channel 4';
    case 'shimmer':
      return 'sparkling shimmer flash effect';
    case 'on_jump':
    case 'default':
    default:
      return 'syncs with Dino jump';
  }
}

/**
 * Auto-generates complete, runnable MicroPython (`main.py`) firmware for ESP32 DevKit V1
 * synchronized in real time with all wired peripherals (including multiple instances),
 * custom GPIO pins, Gemini-recommended swaps, active board case, and custom reactive behaviors.
 */
export function generateMicroPythonCode(
  attached: ActiveComponentView[],
  activeCaseId: BoardCaseId = 'dino-arcade',
  boardId: BoardId = 'esp32',
  songConfig: MelodyConfig = DEFAULT_JINGLE_SONG,
): string {
  const isS3Box = boardId === 'esp32-s3-box';
  const byBase = new Map<string, ActiveComponentView[]>();
  for (const item of attached) {
    const list = byBase.get(item.baseId) ?? [];
    list.push(item);
    byBase.set(item.baseId, list);
  }

  const oled = byBase.get('oled-ssd1306')?.[0];
  const buzzer = byBase.get('buzzer-passive')?.[0];
  const leds = byBase.get('led-bulb') ?? [];
  const button = byBase.get('button-tactile')?.[0];
  const neopixel = byBase.get('neopixel-ring')?.[0];
  const servo = byBase.get('servo-sg90')?.[0];
  const tempSensor = byBase.get('dht22')?.[0];
  const distance = byBase.get('ultrasonic-hcsr04')?.[0];
  const rotary = byBase.get('rotary-encoder')?.[0];
  const light = byBase.get('ldr-sensor')?.[0];

  const usesI2C = attached.some((c) => c.protocol === 'I2C');
  const usesPWM = Boolean(
    (buzzer && buzzer.effectiveId === 'buzzer-passive') ||
      leds.some((l) => l.effectiveId === 'led-bulb') ||
      servo,
  );
  const usesADC = Boolean(
    (light && light.effectiveId === 'ldr-sensor') ||
      (rotary && rotary.effectiveId === 'pot-10k'),
  );
  const usesNeoPixel = Boolean(
    neopixel || leds.some((l) => l.effectiveId === 'led-ws2812-single'),
  );
  const usesDht = Boolean(tempSensor && tempSensor.effectiveId === 'dht22');

  const machineImports = ['Pin'];
  if (isS3Box) machineImports.push('SPI');
  if (usesPWM) machineImports.push('PWM');
  if (usesI2C || isS3Box) machineImports.push('SoftI2C');
  if (usesADC) machineImports.push('ADC');
  if (distance && distance.effectiveId === 'ultrasonic-hcsr04') machineImports.push('time_pulse_us');

  const lines: string[] = [
    '# ============================================================================',
    `# ${isS3Box ? 'ESP32-S3-BOX' : 'ESP32'} Studio: Auto-Synced MicroPython Firmware (${
      activeCaseId === 'bulb-lightshow'
        ? 'Color Light Show'
        : activeCaseId === 'jingle-bells'
          ? 'Christmas Jingle Bells'
          : 'Dino Arcade'
    })`,
    isS3Box
      ? '# Target Board: ESP32-S3-BOX / ESP32-S3-BOX-3 (Auto-detects BL IO45/IO47 & RST polarity)'
      : '# Target Board: ESP32 DevKit V1 (30-Pin ESP32-WROOM-32) @ 240 MHz',
    isS3Box
      ? '# Flash via Chrome WebSerial Raw REPL (requires MicroPython ESP32-S3 firmware)'
      : '# Flash via Chrome WebSerial Raw REPL (115200 baud) over Cloud Run HTTPS',
    '# ============================================================================',
    `from machine import ${machineImports.join(', ')}`,
    'import time',
    'import math',
    'import random',
  ];
  if (isS3Box) lines.push('import struct');

  if (usesNeoPixel) lines.push('import neopixel');
  if (usesDht) lines.push('import dht');

  if (oled) {
    const mod = oled.effectiveId === 'oled-sh1106' ? 'sh1106' : 'ssd1306';
    lines.push(`try:\n    import ${mod}\nexcept ImportError:\n    ${mod} = None  # External OLED module optional when using built-in LCD`);
  }
  if (tempSensor && tempSensor.effectiveId === 'bme280-i2c') {
    lines.push('try:\n    import bme280\nexcept ImportError:\n    bme280 = None');
  }
  if (distance && distance.effectiveId === 'vl53l0x-tof') {
    lines.push('try:\n    import vl53l0x\nexcept ImportError:\n    vl53l0x = None');
  }
  if (light && light.effectiveId === 'bh1750-lux') {
    lines.push('try:\n    import bh1750\nexcept ImportError:\n    bh1750 = None');
  }

  lines.push('');
  lines.push('# --- Wired Hardware Pin Map (Auto-Synced from 3D Board) ---');
  if (attached.length === 0) {
    lines.push('# (No peripherals attached yet; click or drag parts onto the ESP32 PCB)');
  } else {
    for (const c of attached) {
      const pinText = c.secondaryPin ? `${c.primaryPin} / ${c.secondaryPin}` : c.primaryPin;
      const swapTag = c.isSwapped ? ' [Gemini Alternative]' : '';
      const behTag = c.behavior !== 'default' ? ` | Mode: ${behaviorLabel(c.behavior)}` : '';
      lines.push(`# • ${c.shortName}${swapTag} -> ${pinText} (${c.protocol}, ${c.powerRail})${behTag}`);
    }
  }

  lines.push('');
  if (isS3Box) {
    lines.push('# --- Built-in ESP32-S3-BOX / BOX-3 2.4" 320x240 SPI LCD + Touch Driver ---');
    lines.push('class BoxLCD:');
    lines.push('    def __init__(self, i2c_bus):');
    lines.push('        self.i2c = i2c_bus');
    lines.push('        self.spi = SPI(2, baudrate=20_000_000, polarity=0, phase=0, sck=Pin(7), mosi=Pin(6))');
    lines.push('        self.cs = Pin(5, Pin.OUT, value=1)');
    lines.push('        self.dc = Pin(4, Pin.OUT, value=1)');
    lines.push('        self.rst = Pin(48, Pin.OUT, value=1)');
    lines.push('        self.touch_int = Pin(3, Pin.IN, Pin.PULL_UP)');
    lines.push('        self.touch_addr = None');
    lines.push('        # Auto-detect ESP32-S3-BOX-3 (RST active-HIGH, BL=IO47) vs Original S3-BOX (RST active-LOW, BL=IO45)');
    lines.push('        self.rst.value(1); time.sleep_ms(30); self.rst.value(0); time.sleep_ms(120)');
    lines.push('        devs_low = set(self.i2c.scan())');
    lines.push('        if (0x5D in devs_low) or (0x14 in devs_low) or (0x24 in devs_low):');
    lines.push('            self.is_box3 = True');
    lines.push('            self.bl = Pin(47, Pin.OUT, value=1)');
    lines.push('            self.touch_addr = 0x5D if 0x5D in devs_low else (0x14 if 0x14 in devs_low else 0x24)');
    lines.push('            print("[S3-BOX] Detected ESP32-S3-BOX-3 (BL=IO47, RST active-HIGH, touch=0x%02X)" % self.touch_addr)');
    lines.push('        else:');
    lines.push('            self.is_box3 = False');
    lines.push('            self.rst.value(0); time.sleep_ms(30); self.rst.value(1); time.sleep_ms(120)');
    lines.push('            devs_high = set(self.i2c.scan())');
    lines.push('            self.bl = Pin(45, Pin.OUT, value=1)');
    lines.push('            if 0x24 in devs_high: self.touch_addr = 0x24');
    lines.push('            print("[S3-BOX] Detected ESP32-S3-BOX (BL=IO45, RST active-LOW, i2c=%s)" % [hex(d) for d in devs_high])');
    lines.push('        # Official Espressif esp-bsp ILI9342C / ST7789 init sequence (MADCTL=0xC8 landscape)');
    lines.push('        if self.touch_addr in (0x5D, 0x14):');
    lines.push('            init_seq = (');
    lines.push('                (0x01, b""), (0xC8, b"\\xFF\\x93\\x42"), (0xC0, b"\\x0E\\x0E"), (0xC5, b"\\xD0"),');
    lines.push('                (0xC1, b"\\x02"), (0xB4, b"\\x02"),');
    lines.push('                (0xE0, b"\\x00\\x03\\x08\\x06\\x13\\x09\\x39\\x39\\x48\\x02\\x0A\\x08\\x17\\x17\\x0F"),');
    lines.push('                (0xE1, b"\\x00\\x28\\x29\\x01\\x0D\\x03\\x3F\\x33\\x52\\x04\\x0F\\x0E\\x37\\x38\\x0F"),');
    lines.push('                (0xB1, b"\\x00\\x1B"), (0x36, b"\\xC8"), (0x3A, b"\\x55"), (0xB7, b"\\x06"),');
    lines.push('                (0x20, b""), (0x11, b""), (0x29, b""),');
    lines.push('            )');
    lines.push('        else:');
    lines.push('            init_seq = ((0x01, b""), (0x11, b""), (0x3A, b"\\x55"), (0x36, b"\\xC8"), (0x20, b""), (0x29, b""))');
    lines.push('        for cmd, data in init_seq:');
    lines.push('            self._cmd(cmd, data)');
    lines.push('            if cmd in (0x01, 0x11, 0x29): time.sleep_ms(120)');
    lines.push('    def _cmd(self, c, data=b""):');
    lines.push('        self.cs.value(0); self.dc.value(0); self.spi.write(bytes([c]))');
    lines.push('        if data: self.dc.value(1); self.spi.write(data)');
    lines.push('        self.cs.value(1)');
    lines.push('    def fill_rect(self, x, y, w, h, rgb565):');
    lines.push('        x = int(x); y = int(y); w = int(w); h = int(h)');
    lines.push('        if w <= 0 or h <= 0 or x >= 320 or y >= 240 or (x + w) <= 0 or (y + h) <= 0: return');
    lines.push('        x1 = max(0, x); y1 = max(0, y)');
    lines.push('        x2 = min(319, x + w - 1); y2 = min(239, y + h - 1)');
    lines.push('        self._cmd(0x2A, struct.pack(">HH", x1, x2))');
    lines.push('        self._cmd(0x2B, struct.pack(">HH", y1, y2))');
    lines.push('        self.cs.value(0); self.dc.value(0); self.spi.write(b"\\x2C")');
    lines.push('        self.dc.value(1)');
    lines.push('        row = struct.pack(">H", rgb565) * (x2 - x1 + 1)');
    lines.push('        for _ in range(y2 - y1 + 1): self.spi.write(row)');
    lines.push('        self.cs.value(1)');
    lines.push('    def is_touched(self):');
    lines.push('        if self.touch_addr is None: return False');
    lines.push('        try:');
    lines.push('            if self.touch_addr in (0x5D, 0x14):  # GT911 (ESP32-S3-BOX-3)');
    lines.push('                st = self.i2c.readfrom_mem(self.touch_addr, 0x814E, 1, addrsize=16)[0]');
    lines.push('                if st & 0x80:');
    lines.push('                    self.i2c.writeto_mem(self.touch_addr, 0x814E, b"\\x00", addrsize=16)');
    lines.push('                    return (st & 0x0F) > 0');
    lines.push('                return False');
    lines.push('            if self.touch_addr == 0x24 and self.touch_int.value() == 0:  # TT21100');
    lines.push('                hdr = self.i2c.readfrom(0x24, 2)');
    lines.push('                n = hdr[0] | (hdr[1] << 8)');
    lines.push('                if 2 < n <= 64: self.i2c.readfrom(0x24, n)');
    lines.push('                return n > 2');
    lines.push('        except Exception:');
    lines.push('            pass');
    lines.push('        return False');
    lines.push('');
  }

  if (usesI2C || isS3Box) {
    const i2cOwner = attached.find((c) => c.protocol === 'I2C');
    const sda = gpioNum(i2cOwner?.primaryPin, boardId, isS3Box ? 8 : 21);
    const scl = gpioNum(i2cOwner?.secondaryPin, boardId, isS3Box ? 18 : 22);
    lines.push(`# Shared I2C Bus (SDA=GPIO ${sda}, SCL=GPIO ${scl})`);
    lines.push(`i2c = SoftI2C(scl=Pin(${scl}), sda=Pin(${sda}), freq=400000)`);
  }

  if (isS3Box) {
    lines.push('box_lcd = BoxLCD(i2c)');
    lines.push('box_boot_btn = Pin(0, Pin.IN, Pin.PULL_UP)  # Built-in S3-BOX BOOT/CONFIG button (Active LOW)');
    lines.push('');
  }

  if (oled) {
    const isSh = oled.effectiveId === 'oled-sh1106';
    const mod = isSh ? 'sh1106' : 'ssd1306';
    const ctor = isSh ? 'sh1106.SH1106_I2C(128, 64, i2c, addr=0x3C)' : 'ssd1306.SSD1306_I2C(128, 64, i2c, addr=0x3C)';
    lines.push('oled = None');
    lines.push(`if ${mod} is not None:`);
    lines.push('    try:');
    lines.push(`        oled = ${ctor}`);
    lines.push('    except Exception as _e:');
    lines.push('        print("[OLED] External I2C OLED not detected on 0x3C (skipping):", _e)');
  }

  if (buzzer) {
    const pin = gpioNum(buzzer.primaryPin, boardId, isS3Box ? 11 : 18);
    if (buzzer.effectiveId === 'buzzer-active') {
      lines.push(`buzzer = Pin(${pin}, Pin.OUT, value=0)  # Active 3.3V Buzzer`);
    } else {
      lines.push(`buzzer = PWM(Pin(${pin}), freq=660, duty=0)  # Passive Piezo Ring Bell`);
    }
  }

  leds.forEach((led, idx) => {
    const pin = gpioNum(led.primaryPin, boardId, isS3Box ? 12 : 19);
    const varName = leds.length === 1 ? 'lamp' : `lamp_${idx + 1}`;
    const initialDuty =
      led.behavior === 'always_on' || led.behavior === 'when_button_not_pressed' ? 900 : 0;
    if (led.effectiveId === 'led-ws2812-single') {
      lines.push(`${varName} = neopixel.NeoPixel(Pin(${pin}), 1)  # ${led.shortName} (${behaviorLabel(led.behavior)})`);
    } else {
      lines.push(`${varName} = PWM(Pin(${pin}), freq=1000, duty=${initialDuty})  # ${led.shortName} (${behaviorLabel(led.behavior)})`);
    }
  });

  if (button) {
    const pin = gpioNum(button.primaryPin, boardId, isS3Box ? 14 : 4);
    if (button.effectiveId === 'button-ttp223') {
      lines.push(`jump_btn = Pin(${pin}, Pin.IN, Pin.PULL_DOWN)  # TTP223 Capacitive Touch (Active HIGH)`);
    } else {
      lines.push(`jump_btn = Pin(${pin}, Pin.IN, Pin.PULL_UP)  # Tactile Push Button (Active LOW)`);
    }
  }

  if (neopixel) {
    const pin = gpioNum(neopixel.primaryPin, boardId, isS3Box ? 38 : 23);
    if (neopixel.effectiveId === 'sk6812-ring') {
      lines.push(`ring = neopixel.NeoPixel(Pin(${pin}), 8, bpp=4)  # SK6812 8-LED RGBW Ring (${behaviorLabel(neopixel.behavior)})`);
      lines.push('ring.fill((0, 0, 0, 0))');
      lines.push('ring.write()  # Start OFF until code triggers ring');
    } else {
      lines.push(`ring = neopixel.NeoPixel(Pin(${pin}), 8)  # WS2812B 8-LED RGB Ring (${behaviorLabel(neopixel.behavior)})`);
      lines.push('ring.fill((0, 0, 0))');
      lines.push('ring.write()  # Start OFF until code triggers ring');
    }
  }

  if (servo) {
    const pin = gpioNum(servo.primaryPin, boardId, isS3Box ? 39 : 25);
    lines.push(`servo = PWM(Pin(${pin}), freq=50)  # ${servo.shortName} (50 Hz PWM)`);
  }

  if (tempSensor) {
    if (tempSensor.effectiveId === 'bme280-i2c') {
      lines.push('env_sensor = None');
      lines.push('if bme280 is not None:');
      lines.push('    try: env_sensor = bme280.BME280(i2c=i2c, address=0x76)');
      lines.push('    except Exception: pass');
    } else {
      const pin = gpioNum(tempSensor.primaryPin, boardId, isS3Box ? 13 : 26);
      lines.push(`env_sensor = dht.DHT22(Pin(${pin}))`);
    }
  }

  if (distance) {
    if (distance.effectiveId === 'vl53l0x-tof') {
      lines.push('tof = None');
      lines.push('if vl53l0x is not None:');
      lines.push('    try: tof = vl53l0x.VL53L0X(i2c)  # Laser ToF on 0x29');
      lines.push('    except Exception: pass');
    } else {
      const trig = gpioNum(distance.primaryPin, boardId, isS3Box ? 40 : 27);
      const echo = gpioNum(distance.secondaryPin, boardId, isS3Box ? 41 : 14);
      lines.push(`us_trig = Pin(${trig}, Pin.OUT, value=0)`);
      lines.push(`us_echo = Pin(${echo}, Pin.IN)`);
    }
  }

  if (rotary) {
    if (rotary.effectiveId === 'pot-10k') {
      const pin = gpioNum(rotary.primaryPin, boardId, isS3Box ? 10 : 33);
      lines.push(`speed_adc = ADC(Pin(${pin}), atten=ADC.ATTN_11DB)`);
    } else {
      const clk = gpioNum(rotary.primaryPin, boardId, isS3Box ? 42 : 16);
      const dt = gpioNum(rotary.secondaryPin, boardId, isS3Box ? 21 : 17);
      lines.push(`enc_clk = Pin(${clk}, Pin.IN, Pin.PULL_UP)`);
      lines.push(`enc_dt = Pin(${dt}, Pin.IN, Pin.PULL_UP)`);
    }
  }

  if (light) {
    if (light.effectiveId === 'bh1750-lux') {
      lines.push('lux_sensor = None');
      lines.push('if bh1750 is not None:');
      lines.push('    try: lux_sensor = bh1750.BH1750(i2c, addr=0x23)');
      lines.push('    except Exception: pass');
    } else {
      const pin = gpioNum(light.primaryPin, boardId, isS3Box ? 9 : 32);
      lines.push(`ldr_adc = ADC(Pin(${pin}), atten=ADC.ATTN_11DB)`);
    }
  }

  lines.push('');
  lines.push('# --- Hardware Effect Helpers ---');
  lines.push('def is_button_pressed():');
  if (button && isS3Box) {
    if (button.effectiveId === 'button-ttp223') {
      lines.push('    return (jump_btn.value() == 1) or (box_boot_btn.value() == 0) or box_lcd.is_touched()');
    } else {
      lines.push('    return (jump_btn.value() == 0) or (box_boot_btn.value() == 0) or box_lcd.is_touched()');
    }
  } else if (button) {
    if (button.effectiveId === 'button-ttp223') {
      lines.push('    return jump_btn.value() == 1');
    } else {
      lines.push('    return jump_btn.value() == 0');
    }
  } else if (isS3Box) {
    lines.push('    return (box_boot_btn.value() == 0) or box_lcd.is_touched()  # BOOT button or Touchscreen');
  } else {
    lines.push('    return False');
  }

  lines.push('');
  lines.push('def ring_jump_chirp():');
  if (buzzer) {
    if (buzzer.effectiveId === 'buzzer-active') {
      lines.push('    buzzer.value(1)');
      lines.push('    time.sleep_ms(90)');
      lines.push('    buzzer.value(0)');
    } else {
      lines.push('    buzzer.freq(660)');
      lines.push('    buzzer.duty(512)');
      lines.push('    time.sleep_ms(45)');
      lines.push('    buzzer.freq(880)');
      lines.push('    time.sleep_ms(45)');
      lines.push('    buzzer.duty(0)');
    }
  } else {
    lines.push('    pass  # Attach Ring Bell buzzer to enable audio chirp');
  }

  lines.push('');
  lines.push('def update_lamps(dino_jumping, btn_pressed, game_over, night_mode, dist_cm, score, tick_ms):');
  if (leds.length === 0) {
    lines.push('    pass  # Attach a Light Bulb LED to enable lighting effects');
  } else {
    leds.forEach((led, idx) => {
      const varName = leds.length === 1 ? 'lamp' : `lamp_${idx + 1}`;
      let expr = 'dino_jumping';
      if (led.behavior === 'on_game_over') {
        expr = 'game_over';
      } else if (led.behavior === 'when_not_game_over') {
        expr = 'not game_over';
      } else if (led.behavior === 'blink_on_game_over') {
        expr = 'game_over and ((tick_ms // 120) % 2 == 0)';
      } else if (led.behavior === 'on_milestone') {
        expr = 'score > 0 and (score % 100) < 15';
      } else if (led.behavior === 'when_night') {
        expr = 'night_mode';
      } else if (led.behavior === 'when_near') {
        expr = 'dist_cm < 15.0';
      } else if (led.behavior === 'when_button_not_pressed') {
        expr = 'not btn_pressed';
      } else if (led.behavior === 'when_button_pressed') {
        expr = 'btn_pressed';
      } else if (led.behavior === 'always_on') {
        expr = 'True';
      } else if (led.behavior === 'always_off') {
        expr = 'False';
      } else if (led.behavior === 'blink') {
        expr = '(tick_ms // 250) % 2 == 0';
      } else if (led.behavior === 'flash_wave_1') {
        expr = '((tick_ms // 220) % 4) == 0';
      } else if (led.behavior === 'flash_wave_2') {
        expr = '((tick_ms // 220) % 4) == 1';
      } else if (led.behavior === 'flash_wave_3') {
        expr = '((tick_ms // 220) % 4) == 2';
      } else if (led.behavior === 'flash_wave_4') {
        expr = '((tick_ms // 220) % 4) == 3';
      } else if (led.behavior === 'shimmer') {
        expr = 'math.sin(tick_ms / 140.0) > 0.1';
      }

      if (led.effectiveId === 'led-ws2812-single') {
        lines.push(`    ${varName}[0] = (255, 190, 60) if (${expr}) else (0, 0, 0)`);
        lines.push(`    ${varName}.write()`);
      } else {
        lines.push(`    ${varName}.duty(900 if (${expr}) else 0)`);
      }
    });
  }

  if (neopixel) {
    const isSk = neopixel.effectiveId === 'sk6812-ring';
    lines.push('');
    lines.push('def clear_ring():');
    lines.push(`    ring.fill(${isSk ? '(0, 0, 0, 0)' : '(0, 0, 0)'})`);
    lines.push('    ring.write()');
    lines.push('');
    lines.push('def pulse_ring(step):');
    if (isSk) {
      lines.push('    for i in range(8):');
      lines.push('        ring[i] = (0, 120, 220, 90) if (i + step) % 2 == 0 else (20, 0, 80, 30)');
      lines.push('    ring.write()');
    } else {
      lines.push('    for i in range(8):');
      lines.push('        ring[i] = (0, 160, 255) if (i + step) % 2 == 0 else (180, 40, 255)');
      lines.push('    ring.write()');
    }
    let ringExpr = 'score > 0 and (score % 100) < 15';
    if (neopixel.behavior === 'on_game_over') ringExpr = 'game_over';
    else if (neopixel.behavior === 'when_not_game_over') ringExpr = 'not game_over';
    else if (neopixel.behavior === 'blink_on_game_over') ringExpr = 'game_over and ((tick_ms // 140) % 2 == 0)';
    else if (neopixel.behavior === 'on_jump') ringExpr = 'is_jumping';
    else if (neopixel.behavior === 'on_milestone') ringExpr = 'score > 0 and (score % 100) < 15';
    else if (neopixel.behavior === 'when_night') ringExpr = 'night_mode';
    else if (neopixel.behavior === 'when_near') ringExpr = 'dist_cm < 15.0';
    else if (neopixel.behavior === 'when_button_pressed') ringExpr = 'btn_pressed';
    else if (neopixel.behavior === 'when_button_not_pressed') ringExpr = 'not btn_pressed';
    else if (neopixel.behavior === 'always_on') ringExpr = 'True';
    else if (neopixel.behavior === 'always_off') ringExpr = 'False';
    else if (neopixel.behavior === 'blink') ringExpr = '(tick_ms // 350) % 2 == 0';
    else if (
      neopixel.behavior === 'shimmer' ||
      neopixel.behavior === 'flash_wave_1' ||
      neopixel.behavior === 'flash_wave_2' ||
      neopixel.behavior === 'flash_wave_3' ||
      neopixel.behavior === 'flash_wave_4'
    ) {
      ringExpr = 'math.sin(tick_ms / 140.0) > 0.0';
    }
    lines.push('');
    lines.push('def update_ring(is_jumping, btn_pressed, game_over, night_mode, dist_cm, score, tick_ms):');
    lines.push(`    if ${ringExpr}:`);
    lines.push('        pulse_ring(tick_ms // 120)');
    lines.push('    else:');
    lines.push('        clear_ring()');
  }

  if (servo) {
    lines.push('');
    lines.push('def wave_servo():');
    lines.push('    for duty in (40, 115, 77):');
    lines.push('        servo.duty(duty)');
    lines.push('        time.sleep_ms(120)');
  }

  if (distance) {
    lines.push('');
    lines.push('def read_distance_cm():');
    if (distance.effectiveId === 'vl53l0x-tof') {
      lines.push('    return (tof.read() / 10.0) if tof else 999.0');
    } else {
      lines.push('    us_trig.value(1)');
      lines.push('    time.sleep_us(10)');
      lines.push('    us_trig.value(0)');
      lines.push('    dur = time_pulse_us(us_echo, 1, 20000)');
      lines.push('    return (dur / 58.0) if dur > 0 else 999.0');
    }
  }

  if (activeCaseId === 'bulb-lightshow') {
    const bulbVars = leds.map((_, idx) => (leds.length === 1 ? 'lamp' : `lamp_${idx + 1}`));
    lines.push('');
    lines.push('# --- Main Multi-Color Flash Light Show Loop ---');
    lines.push('PATTERNS = ("CHASE", "SPARKLE", "STROBE", "BREATHE")');
    lines.push('');
    lines.push('def pattern_level(ch, t_sec, mode):');
    lines.push('    if mode == "CHASE":');
    lines.push('        phase = (t_sec * 2.2) % 4.0');
    lines.push('        dist = min(abs(phase - ch), 4.0 - abs(phase - ch))');
    lines.push('        return max(0.0, 1.0 - dist * 1.15) ** 1.4');
    lines.push('    if mode == "SPARKLE":');
    lines.push('        v = (math.sin(t_sec * (5.2 + ch * 1.7) + ch * 2.1) + 1.0) * 0.5');
    lines.push('        return min(1.0, (v - 0.42) * 1.9) if v > 0.42 else 0.0');
    lines.push('    if mode == "STROBE":');
    lines.push('        return 1.0 if (ch % 2) == (int(t_sec * 4.5) % 2) else 0.0');
    lines.push('    return (0.5 + 0.5 * math.sin(t_sec * 3.1 - ch * 0.45)) ** 1.6');
    lines.push('');
    lines.push('def main():');
    lines.push(`    print("[${isS3Box ? 'S3-BOX' : 'ESP32'} Studio] Booting Color Light Show...")`);
    if (isS3Box) {
      lines.push('    box_lcd.fill_rect(0, 0, 320, 240, 0x0841)');
    }
    lines.push(`    lamps = [${bulbVars.join(', ')}]`);
    lines.push('    mode_idx = 0');
    lines.push('    prev_btn = False');
    lines.push('    start_ms = time.ticks_ms()');
    lines.push('');
    lines.push('    while True:');
    lines.push('        now_ms = time.ticks_ms()');
    lines.push('        t_sec = time.ticks_diff(now_ms, start_ms) / 1000.0');
    lines.push('        btn_pressed = is_button_pressed()');
    lines.push('        if btn_pressed and not prev_btn:');
    lines.push('            mode_idx = (mode_idx + 1) % len(PATTERNS)');
    lines.push('        prev_btn = btn_pressed');
    lines.push('        mode = PATTERNS[mode_idx]');
    lines.push('');
    lines.push('        levels = [pattern_level(i, t_sec, mode) for i in range(max(4, len(lamps)))]');
    lines.push('        for i, bulb in enumerate(lamps):');
    lines.push('            bulb.duty(int(levels[i] * 1023))');
    if (neopixel && neopixel.behavior !== 'default' && neopixel.behavior !== 'always_off') {
      lines.push('        update_ring(False, btn_pressed, False, False, 999.0, 0, now_ms)');
    } else if (neopixel) {
      lines.push('        # NeoPixel ring stays OFF until code or behavior explicitly triggers it');
    }
    if (isS3Box) {
      lines.push('        # Render 4-channel color visualizer on built-in 2.4" ILI9342C LCD');
      lines.push('        BAR_COLORS = (0xFD20, 0x07FF, 0xF810, 0x07E8)  # Amber, Cyan, Rose, Emerald');
      lines.push('        for i in range(4):');
      lines.push('            bx = 28 + i * 72');
      lines.push('            bh = max(6, int(levels[i] * 140))');
      lines.push('            box_lcd.fill_rect(bx, 48, 48, 140 - bh, 0x0841)');
      lines.push('            box_lcd.fill_rect(bx, 188 - bh, 48, bh, BAR_COLORS[i])');
    }
    if (oled) {
      lines.push('        if oled:');
      lines.push('            oled.fill(0)');
      lines.push('            oled.text(f"SHOW {mode}", 0, 0)');
      lines.push('            oled.hline(0, 12, 128, 1)');
      lines.push('            for i in range(4):');
      lines.push('                x = 10 + i * 29');
      lines.push('                h = max(2, int(levels[i] * 30))');
      lines.push('                oled.rect(x, 17, 18, 32, 1)');
      lines.push('                oled.fill_rect(x + 2, 19 + (30 - h), 14, h, 1)');
      lines.push('                oled.text(f"B{i + 1}", x + 2, 54)');
      lines.push('            oled.show()');
    }
    lines.push('        time.sleep_ms(30)');
    lines.push('');
    lines.push('if __name__ == "__main__":');
    lines.push('    main()');
    return lines.join('\n');
  }

  if (activeCaseId === 'jingle-bells') {
    const bulbVars = leds.map((_, idx) => (leds.length === 1 ? 'lamp' : `lamp_${idx + 1}`));
    const song = songConfig?.notes?.length ? songConfig : DEFAULT_JINGLE_SONG;
    const safeTitle = song.title.replace(/"/g, "'");
    const safeLyricA = song.lyricA.replace(/"/g, "'");
    const safeLyricB = song.lyricB.replace(/"/g, "'");
    const halfIdx = Math.ceil(song.notes.length / 2);
    lines.push('');
    lines.push(`# --- "${safeTitle}" Piezo Melody & Animated Display Runtime (${song.theme}) ---`);
    lines.push('MELODY_NOTES = (');
    for (let i = 0; i < song.notes.length; i += 3) {
      const chunk = song.notes
        .slice(i, i + 3)
        .map((n) => `(${n.freq}, ${n.durMs}, ${n.gapMs})`)
        .join(', ');
      lines.push(`    ${chunk},`);
    }
    lines.push(')');
    lines.push('');
    lines.push('def draw_song_frame(beat, lyric):');
    if (isS3Box) {
      if (song.theme === 'birthday') {
        lines.push('    # Built-in 2.4" ILI9342C Color Birthday Cake + Flickering Candles');
        lines.push('    box_lcd.fill_rect(0, 0, 320, 240, 0x0841)');
        lines.push('    box_lcd.fill_rect(76, 152, 168, 48, 0xF810)   # Bottom cake tier');
        lines.push('    box_lcd.fill_rect(104, 112, 112, 40, 0xFD20)  # Top cake tier');
        lines.push('    flame_col = 0xFFE0 if beat % 2 == 0 else 0xF800');
        lines.push('    for cx in (128, 158, 188):');
        lines.push('        box_lcd.fill_rect(cx, 84, 8, 28, 0x07FF)  # Candle');
        lines.push('        box_lcd.fill_rect(cx, 70, 8, 14, flame_col)  # Flame');
      } else {
        lines.push('    # Built-in 2.4" ILI9342C Color Festive Pixel Art');
        lines.push('    box_lcd.fill_rect(0, 0, 320, 240, 0x0841)');
        lines.push('    box_lcd.fill_rect(146, 178, 28, 34, 0xA285)  # Trunk');
        lines.push('    box_lcd.fill_rect(86, 134, 148, 44, 0x07E0)  # Bottom tier');
        lines.push('    box_lcd.fill_rect(108, 92, 104, 42, 0x07E0)  # Mid tier');
        lines.push('    box_lcd.fill_rect(130, 54, 60, 38, 0x07E0)   # Top tier');
        lines.push('    box_lcd.fill_rect(152, 34, 16, 16, 0xFFE0 if beat % 2 == 0 else 0xFD20)  # Star');
        lines.push('    orn_col = (0xF800, 0xFFE0, 0x07FF)[beat % 3]');
        lines.push('    box_lcd.fill_rect(128, 110, 12, 12, orn_col)');
        lines.push('    box_lcd.fill_rect(176, 148, 12, 12, orn_col)');
      }
    }
    if (oled) {
      lines.push('    if oled:');
      lines.push('        oled.fill(0)');
      lines.push('        oled.text(lyric, 2, 0)');
      lines.push('        oled.hline(0, 11, 128, 1)');
      if (song.theme === 'birthday') {
        lines.push('        # Pixel-Art Birthday Cake + 3 Flickering Candles');
        lines.push('        oled.fill_rect(12, 44, 34, 12, 1)  # Bottom tier');
        lines.push('        oled.fill_rect(17, 33, 24, 11, 1)  # Top tier');
        lines.push('        for cx in (21, 28, 35):');
        lines.push('            oled.fill_rect(cx, 24, 2, 9, 1)');
        lines.push('            oled.fill_rect(cx, 19 if beat % 2 == 0 else 20, 2, 4, 1)');
      } else {
        lines.push('        # Simple Pixel Art + Beat Pulse');
        lines.push('        oled.fill_rect(26, 52, 6, 8, 1)');
        lines.push('        oled.fill_rect(14, 42, 30, 10, 1)');
        lines.push('        oled.fill_rect(18, 32, 22, 10, 1)');
        lines.push('        oled.fill_rect(23, 22, 12, 10, 1)');
        lines.push('        if beat % 2 == 0:');
        lines.push('            oled.fill_rect(27, 16, 4, 4, 1)');
      }
      lines.push('        oled.text("B" + str((beat % 3) + 1) + " ON", 66, 32)');
      lines.push('        oled.show()');
    } else if (!isS3Box) {
      lines.push(`    print(f"[${safeTitle}] beat={beat} {lyric}")`);
    }
    lines.push('');
    lines.push('def play_melody(lamps):');
    lines.push('    for idx, (freq, dur, gap) in enumerate(MELODY_NOTES):');
    lines.push(`        lyric = "${safeLyricA}" if idx < ${halfIdx} else "${safeLyricB}"`);
    lines.push('        draw_song_frame(idx, lyric)');
    lines.push('        for i, bulb in enumerate(lamps):');
    lines.push('            lit = (idx % max(1, len(lamps)) == i) or (idx == len(MELODY_NOTES) - 1)');
    lines.push('            bulb.duty(960 if lit else 90)');
    if (neopixel && neopixel.behavior !== 'always_off') {
      lines.push('        pulse_ring(idx)');
    }
    if (buzzer) {
      if (buzzer.effectiveId === 'buzzer-active') {
        lines.push('        buzzer.value(1)');
        lines.push('        time.sleep_ms(dur)');
        lines.push('        buzzer.value(0)');
      } else {
        lines.push('        buzzer.freq(freq)');
        lines.push('        buzzer.duty(512)');
        lines.push('        time.sleep_ms(dur)');
        lines.push('        buzzer.duty(0)');
      }
    } else {
      lines.push('        time.sleep_ms(dur)');
    }
    lines.push('        time.sleep_ms(gap)');
    if (neopixel) {
      lines.push('    clear_ring()  # Turn ring OFF once melody finishes');
    }
    lines.push('');
    lines.push('def main():');
    lines.push(`    print("[${isS3Box ? 'S3-BOX' : 'ESP32'} Studio] Booting ${safeTitle}...")`);
    lines.push(`    lamps = [${bulbVars.join(', ')}]`);
    lines.push('    play_melody(lamps)');
    lines.push('    while True:');
    lines.push('        if is_button_pressed():');
    lines.push('            play_melody(lamps)');
    lines.push('        time.sleep_ms(40)');
    lines.push('');
    lines.push('if __name__ == "__main__":');
    lines.push('    main()');
    return lines.join('\n');
  }

  lines.push('');
  if (isS3Box) {
    lines.push('def draw_s3_dino(x, y, col, bg):');
    lines.push('    box_lcd.fill_rect(x + 8, y, 18, 12, col)       # Head');
    lines.push('    box_lcd.fill_rect(x + 20, y + 3, 3, 3, bg)     # Eye');
    lines.push('    box_lcd.fill_rect(x + 4, y + 12, 16, 12, col)  # Torso');
    lines.push('    box_lcd.fill_rect(x, y + 16, 6, 6, col)        # Tail');
    lines.push('    box_lcd.fill_rect(x + 6, y + 24, 5, 8, col)    # Left leg');
    lines.push('    box_lcd.fill_rect(x + 15, y + 24, 5, 8, col)   # Right leg');
    lines.push('');
    lines.push('def draw_s3_cactus(x, col):');
    lines.push('    box_lcd.fill_rect(x + 6, 164, 8, 32, col)      # Center trunk');
    lines.push('    box_lcd.fill_rect(x, 172, 6, 6, col)           # Left arm');
    lines.push('    box_lcd.fill_rect(x, 168, 4, 10, col)');
    lines.push('    box_lcd.fill_rect(x + 14, 170, 6, 6, col)      # Right arm');
    lines.push('    box_lcd.fill_rect(x + 16, 166, 4, 10, col)');
    lines.push('');
  }
  lines.push(`# --- Main ${isS3Box ? 'ESP32-S3-BOX' : 'ESP32'} Hardware Runtime Loop ---`);
  lines.push('def main():');
  lines.push(`    print("[${isS3Box ? 'S3-BOX' : 'ESP32'} Studio] Booting Dino Arcade Runtime (Tap screen or press BOOT to jump)...")`);
  if (isS3Box) {
    lines.push('    box_lcd.fill_rect(0, 0, 320, 240, 0x0841)      # Clear 2.4" LCD');
    lines.push('    box_lcd.fill_rect(0, 0, 320, 26, 0x10A2)       # Top HUD bar');
    lines.push('    box_lcd.fill_rect(0, 196, 320, 4, 0xE589)      # Gold horizon ground');
  }
  lines.push('    dino_y = 0.0');
  lines.push('    dino_vy = 0.0');
  lines.push('    cactus_x = 120');
  lines.push('    score = 0');
  lines.push('    ground_y = 54');
  lines.push('    game_over = False');
  if (isS3Box) {
    lines.push('    prev_dy = 164');
    lines.push('    prev_cx = 300');
    lines.push('    banner_drawn = False');
  }
  lines.push('');
  lines.push('    while True:');
  lines.push('        btn_pressed = is_button_pressed()');
  lines.push(`        dist_cm = ${distance ? 'read_distance_cm()' : '999.0'}`);
  lines.push(
    `        night_mode = ${
      light
        ? light.effectiveId === 'bh1750-lux'
          ? '(lux_sensor.luminance(bh1750.BH1750.ONCE_HIRES_1) < 120) if lux_sensor else False'
          : 'ldr_adc.read() < 1600'
        : 'False'
    }`,
  );
  lines.push('        jump_req = btn_pressed or (dist_cm < 15.0)');
  lines.push('');
  lines.push('        if game_over:');
  if (isS3Box) {
    lines.push('            if not banner_drawn:');
    lines.push('                box_lcd.fill_rect(70, 76, 180, 42, 0xF800)  # Red GAME OVER alert');
    lines.push('                box_lcd.fill_rect(74, 80, 172, 34, 0x2000)');
    lines.push('                print(f"[S3-BOX] GAME OVER! Final score={score} (Tap screen or BOOT to restart)")');
    lines.push('                banner_drawn = True');
    lines.push('                time.sleep_ms(300)');
  }
  lines.push('            if jump_req:');
  lines.push('                game_over = False');
  lines.push('                dino_y = 0.0');
  lines.push('                dino_vy = 0.0');
  lines.push('                cactus_x = 120');
  lines.push('                score = 0');
  if (isS3Box) {
    lines.push('                banner_drawn = False');
    lines.push('                box_lcd.fill_rect(0, 26, 320, 170, 0x0841)');
    lines.push('                box_lcd.fill_rect(0, 196, 320, 4, 0xE589)');
    lines.push('                prev_dy = 164');
    lines.push('                prev_cx = 300');
  }
  lines.push('            update_lamps(False, btn_pressed, True, night_mode, dist_cm, score, time.ticks_ms())');
  if (neopixel) {
    lines.push('            update_ring(False, btn_pressed, True, night_mode, dist_cm, score, time.ticks_ms())');
  }
  lines.push('            time.sleep_ms(33)');
  lines.push('            continue');
  lines.push('');
  lines.push('        if jump_req and dino_y == 0:');
  lines.push('            dino_vy = 8.2');
  lines.push('            ring_jump_chirp()');
  lines.push('');
  lines.push('        if dino_y > 0 or dino_vy != 0:');
  lines.push('            dino_y += dino_vy');
  lines.push('            dino_vy -= 1.15');
  lines.push('            if dino_y <= 0:');
  lines.push('                dino_y = 0');
  lines.push('                dino_vy = 0');
  lines.push('');
  lines.push('        cactus_x -= 4');
  lines.push('        if cactus_x < -8:');
  lines.push('            cactus_x = 128 + random.getrandbits(4)');
  lines.push('        if 12 < cactus_x < 24 and dino_y < 8:');
  lines.push('            game_over = True');
  lines.push('');
  lines.push('        update_lamps(dino_y > 0, btn_pressed, game_over, night_mode, dist_cm, score, time.ticks_ms())');
  lines.push('        score += 1');
  if (neopixel) {
    lines.push('        update_ring(dino_y > 0, btn_pressed, game_over, night_mode, dist_cm, score, time.ticks_ms())');
  }
  if (servo) {
    lines.push('        if score % 100 == 0:');
    lines.push('            wave_servo()');
  }
  if (light && oled) {
    if (light.effectiveId === 'bh1750-lux') {
      lines.push('        if oled and lux_sensor:');
      lines.push('            oled.invert(lux_sensor.luminance(bh1750.BH1750.ONCE_HIRES_1) < 120)');
    } else {
      lines.push('        if oled:');
      lines.push('            oled.invert(ldr_adc.read() < 1600)');
    }
  }
  if (isS3Box) {
    lines.push('        # Draw T-Rex, Cactus & Score Meter on built-in 2.4" 320x240 LCD');
    lines.push('        bg = 0x0000 if night_mode else 0x0841');
    lines.push('        lcd_dy = int(196 - 32 - dino_y * 3.0)');
    lines.push('        lcd_cx = int(cactus_x * 2.5)');
    lines.push('        box_lcd.fill_rect(42, prev_dy, 28, 32, bg)');
    lines.push('        box_lcd.fill_rect(prev_cx, 164, 22, 32, bg)');
    lines.push('        draw_s3_dino(42, lcd_dy, 0xF800 if game_over else 0x07E8, bg)');
    lines.push('        draw_s3_cactus(lcd_cx, 0xFD20)');
    lines.push('        bar_w = min(300, (score % 300))');
    lines.push('        box_lcd.fill_rect(10, 10, bar_w, 6, 0xE589)');
    lines.push('        if bar_w < 8: box_lcd.fill_rect(10, 10, 300, 6, 0x10A2)');
    lines.push('        prev_dy = lcd_dy');
    lines.push('        prev_cx = lcd_cx');
    lines.push('        if score % 50 == 0:');
    lines.push('            print(f"[S3-BOX DINO] score={score} jump={dino_y > 0}")');
  }
  if (oled) {
    lines.push('        if oled:');
    lines.push('            oled.fill(0)');
    lines.push(`            oled.text("${isS3Box ? 'S3-BOX DINO' : 'ESP32 DINO'}", 0, 0)`);
    lines.push('            oled.text(f"{score:04d}", 92, 0)');
    lines.push('            oled.hline(0, ground_y, 128, 1)');
    lines.push('            oled.fill_rect(14, int(ground_y - 12 - dino_y), 10, 12, 1)');
    lines.push('            oled.fill_rect(int(cactus_x), ground_y - 10, 6, 10, 1)');
    lines.push('            oled.show()');
  } else if (!isS3Box) {
    lines.push('        if score % 25 == 0:');
    lines.push('            print(f"[ESP32] score={score} btn={btn_pressed}")');
  }
  lines.push('        time.sleep_ms(33)');
  lines.push('');
  lines.push('if __name__ == "__main__":');
  lines.push('    main()');

  return lines.join('\n');
}
