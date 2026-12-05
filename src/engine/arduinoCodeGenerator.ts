import type { ActiveComponentView, ComponentBehavior } from '../data/catalog';
import type { BoardCaseId } from '../data/boardCases';
import { DEFAULT_JINGLE_SONG, type MelodyConfig } from './audioEngine';

function arduinoPinExpr(pinId?: string, fallback = '5'): string {
  if (!pinId) return fallback;
  if (/^A[0-5]$/.test(pinId)) return pinId;
  const match = /^D(\d+)$/.exec(pinId);
  if (match) return match[1];
  const digits = pinId.replace(/\D/g, '');
  return digits || fallback;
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
 * Auto-generates complete, compile-ready Arduino C++ (`sketch.ino`) firmware for
 * Arduino Uno R3 (ATmega328P @ 16 MHz), synchronized in real time with all wired
 * peripherals, custom pins, Gemini swaps, active demo case, and reactive behaviors.
 */
export function generateArduinoCode(
  attached: ActiveComponentView[],
  activeCaseId: BoardCaseId = 'dino-arcade',
  songConfig: MelodyConfig = DEFAULT_JINGLE_SONG,
): string {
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
  const usesNeoPixel = Boolean(
    neopixel || leds.some((l) => l.effectiveId === 'led-ws2812-single'),
  );

  const lines: string[] = [
    '// ============================================================================',
    `// Arduino Studio: Auto-Synced C++ Sketch (${
      activeCaseId === 'bulb-lightshow'
        ? 'Color Light Show'
        : activeCaseId === 'jingle-bells'
          ? 'Christmas Jingle Bells'
          : 'Dino Arcade'
    })`,
    '// Target Board: Arduino Uno R3 (ATmega328P @ 16 MHz, 5V Logic)',
    '// Download sketch.ino for Arduino IDE / arduino-cli or monitor via WebSerial',
    '// ============================================================================',
    '#include <Arduino.h>',
    '#include <math.h>',
  ];

  if (usesI2C) lines.push('#include <Wire.h>');
  if (oled) {
    lines.push('#include <Adafruit_GFX.h>');
    if (oled.effectiveId === 'oled-sh1106') {
      lines.push('#include <Adafruit_SH110X.h>  // Swapped 1.3" SH1106 OLED');
    } else {
      lines.push('#include <Adafruit_SSD1306.h>  // 0.96" SSD1306 OLED');
    }
  }
  if (usesNeoPixel) lines.push('#include <Adafruit_NeoPixel.h>');
  if (servo) lines.push('#include <Servo.h>');
  if (tempSensor) {
    if (tempSensor.effectiveId === 'bme280-i2c') {
      lines.push('#include <Adafruit_BME280.h>  // Swapped BME280 I2C');
    } else {
      lines.push('#include <DHT.h>');
    }
  }
  if (distance && distance.effectiveId === 'vl53l0x-tof') {
    lines.push('#include <Adafruit_VL53L0X.h>  // Swapped VL53L0X Laser ToF');
  }
  if (light && light.effectiveId === 'bh1750-lux') {
    lines.push('#include <BH1750.h>  // Swapped BH1750 Digital Lux');
  }

  lines.push('');
  lines.push('// --- Wired Hardware Pin Map (Auto-Synced from 3D Arduino Uno R3) ---');
  if (attached.length === 0) {
    lines.push('// (No peripherals attached yet; click or drag parts onto the Arduino PCB)');
  } else {
    for (const c of attached) {
      const pinText = c.secondaryPin ? `${c.primaryPin} / ${c.secondaryPin}` : c.primaryPin;
      const swapTag = c.isSwapped ? ' [Gemini Alternative]' : '';
      const behTag = c.behavior !== 'default' ? ` | Mode: ${behaviorLabel(c.behavior)}` : '';
      lines.push(`// - ${c.shortName}${swapTag} -> ${pinText} (${c.protocol}, ${c.powerRail})${behTag}`);
    }
  }

  lines.push('');
  if (oled) {
    if (oled.effectiveId === 'oled-sh1106') {
      lines.push('Adafruit_SH1106G display(128, 64, &Wire, -1);');
    } else {
      lines.push('Adafruit_SSD1306 display(128, 64, &Wire, -1);');
    }
  }
  if (buzzer) {
    lines.push(`const int PIN_BUZZER = ${arduinoPinExpr(buzzer.primaryPin, '9')};`);
  }
  leds.forEach((led, idx) => {
    const varSuffix = leds.length === 1 ? 'LAMP' : `LAMP_${idx + 1}`;
    const pinExpr = arduinoPinExpr(led.primaryPin, '5');
    lines.push(
      `const int PIN_${varSuffix} = ${pinExpr};  // ${led.shortName} (${behaviorLabel(led.behavior)})`,
    );
    if (led.effectiveId === 'led-ws2812-single') {
      const objName = leds.length === 1 ? 'lampPixel' : `lampPixel_${idx + 1}`;
      lines.push(`Adafruit_NeoPixel ${objName}(1, PIN_${varSuffix}, NEO_GRB + NEO_KHZ800);`);
    }
  });
  if (button) {
    lines.push(`const int PIN_BTN = ${arduinoPinExpr(button.primaryPin, '2')};`);
  }
  if (neopixel) {
    const pinExpr = arduinoPinExpr(neopixel.primaryPin, '6');
    const pixelType =
      neopixel.effectiveId === 'sk6812-ring'
        ? 'NEO_GRBW + NEO_KHZ800'
        : 'NEO_GRB + NEO_KHZ800';
    lines.push(`const int PIN_RING = ${pinExpr};`);
    lines.push(`Adafruit_NeoPixel ring(8, PIN_RING, ${pixelType});`);
  }
  if (servo) {
    lines.push(`const int PIN_SERVO = ${arduinoPinExpr(servo.primaryPin, '10')};`);
    lines.push('Servo trophyServo;');
  }
  if (tempSensor) {
    if (tempSensor.effectiveId === 'bme280-i2c') {
      lines.push('Adafruit_BME280 envSensor;');
    } else {
      lines.push(`const int PIN_DHT = ${arduinoPinExpr(tempSensor.primaryPin, '4')};`);
      lines.push('DHT dht(PIN_DHT, DHT22);');
    }
  }
  if (distance) {
    if (distance.effectiveId === 'vl53l0x-tof') {
      lines.push('Adafruit_VL53L0X tof;');
    } else {
      lines.push(`const int PIN_US_TRIG = ${arduinoPinExpr(distance.primaryPin, '7')};`);
      lines.push(`const int PIN_US_ECHO = ${arduinoPinExpr(distance.secondaryPin, '8')};`);
    }
  }
  if (rotary) {
    if (rotary.effectiveId === 'pot-10k') {
      lines.push(`const int PIN_POT = ${arduinoPinExpr(rotary.primaryPin, 'A1')};`);
    } else {
      lines.push(`const int PIN_ENC_CLK = ${arduinoPinExpr(rotary.primaryPin, '12')};`);
      lines.push(`const int PIN_ENC_DT = ${arduinoPinExpr(rotary.secondaryPin, '13')};`);
    }
  }
  if (light) {
    if (light.effectiveId === 'bh1750-lux') {
      lines.push('BH1750 luxSensor;');
    } else {
      lines.push(`const int PIN_LDR = ${arduinoPinExpr(light.primaryPin, 'A0')};`);
    }
  }

  lines.push('');
  lines.push('// --- Hardware Helper Functions ---');
  lines.push('bool isButtonPressed() {');
  if (button) {
    if (button.effectiveId === 'button-ttp223') {
      lines.push('  return digitalRead(PIN_BTN) == HIGH;  // TTP223 Active HIGH');
    } else {
      lines.push('  return digitalRead(PIN_BTN) == LOW;  // Tactile INPUT_PULLUP');
    }
  } else {
    lines.push('  return false;');
  }
  lines.push('}');

  lines.push('');
  lines.push('void ringJumpChirp() {');
  if (buzzer) {
    if (buzzer.effectiveId === 'buzzer-active') {
      lines.push('  digitalWrite(PIN_BUZZER, HIGH);');
      lines.push('  delay(85);');
      lines.push('  digitalWrite(PIN_BUZZER, LOW);');
    } else {
      lines.push('  tone(PIN_BUZZER, 660, 45);');
      lines.push('  delay(45);');
      lines.push('  tone(PIN_BUZZER, 880, 45);');
    }
  } else {
    lines.push('  // Attach Ring Bell buzzer to enable audio chirp');
  }
  lines.push('}');

  if (distance) {
    lines.push('');
    lines.push('float readDistanceCm() {');
    if (distance.effectiveId === 'vl53l0x-tof') {
      lines.push('  VL53L0X_RangingMeasurementData_t m;');
      lines.push('  tof.rangingTest(&m, false);');
      lines.push('  return (m.RangeStatus != 4) ? (m.RangeMilliMeter / 10.0f) : 999.0f;');
    } else {
      lines.push('  digitalWrite(PIN_US_TRIG, LOW);');
      lines.push('  delayMicroseconds(2);');
      lines.push('  digitalWrite(PIN_US_TRIG, HIGH);');
      lines.push('  delayMicroseconds(10);');
      lines.push('  digitalWrite(PIN_US_TRIG, LOW);');
      lines.push('  long dur = pulseIn(PIN_US_ECHO, HIGH, 20000);');
      lines.push('  return (dur > 0) ? (dur / 58.0f) : 999.0f;');
    }
    lines.push('}');
  }

  lines.push('');
  lines.push(
    'void updateLamps(bool dinoJumping, bool btnPressed, bool gameOver, bool nightMode, float distCm, unsigned int score, unsigned long tickMs) {',
  );
  if (leds.length === 0) {
    lines.push('  // Attach a Light Bulb LED to enable lighting effects');
  } else {
    leds.forEach((led, idx) => {
      const varSuffix = leds.length === 1 ? 'LAMP' : `LAMP_${idx + 1}`;
      let expr = 'dinoJumping';
      if (led.behavior === 'on_game_over') expr = 'gameOver';
      else if (led.behavior === 'when_not_game_over') expr = '!gameOver';
      else if (led.behavior === 'blink_on_game_over') expr = 'gameOver && (((tickMs / 120) % 2) == 0)';
      else if (led.behavior === 'on_milestone') expr = 'score > 0 && (score % 100) < 15';
      else if (led.behavior === 'when_night') expr = 'nightMode';
      else if (led.behavior === 'when_near') expr = 'distCm < 15.0f';
      else if (led.behavior === 'when_button_not_pressed') expr = '!btnPressed';
      else if (led.behavior === 'when_button_pressed') expr = 'btnPressed';
      else if (led.behavior === 'always_on') expr = 'true';
      else if (led.behavior === 'always_off') expr = 'false';
      else if (led.behavior === 'blink') expr = '((tickMs / 250) % 2) == 0';
      else if (led.behavior === 'flash_wave_1') expr = '((tickMs / 220) % 4) == 0';
      else if (led.behavior === 'flash_wave_2') expr = '((tickMs / 220) % 4) == 1';
      else if (led.behavior === 'flash_wave_3') expr = '((tickMs / 220) % 4) == 2';
      else if (led.behavior === 'flash_wave_4') expr = '((tickMs / 220) % 4) == 3';
      else if (led.behavior === 'shimmer') expr = 'sin(tickMs / 140.0f) > 0.1f';

      if (led.effectiveId === 'led-ws2812-single') {
        const objName = leds.length === 1 ? 'lampPixel' : `lampPixel_${idx + 1}`;
        lines.push(`  ${objName}.setPixelColor(0, (${expr}) ? ${objName}.Color(255, 190, 60) : 0);`);
        lines.push(`  ${objName}.show();`);
      } else {
        lines.push(`  analogWrite(PIN_${varSuffix}, (${expr}) ? 230 : 0);`);
      }
    });
  }
  lines.push('}');

  if (neopixel) {
    lines.push('');
    lines.push('void clearRing() {');
    lines.push('  ring.clear();');
    lines.push('  ring.show();');
    lines.push('}');
    lines.push('');
    lines.push('void pulseRing(unsigned int step) {');
    lines.push('  for (int i = 0; i < 8; i++) {');
    lines.push('    uint32_t c = ((i + step) % 2 == 0) ? ring.Color(0, 160, 255) : ring.Color(180, 40, 255);');
    lines.push('    ring.setPixelColor(i, c);');
    lines.push('  }');
    lines.push('  ring.show();');
    lines.push('}');
    let ringExpr = '(score > 0 && (score % 100) < 15)';
    if (neopixel.behavior === 'on_game_over') ringExpr = 'isGameOver';
    else if (neopixel.behavior === 'when_not_game_over') ringExpr = '!isGameOver';
    else if (neopixel.behavior === 'blink_on_game_over') ringExpr = '(isGameOver && ((nowMs / 140) % 2 == 0))';
    else if (neopixel.behavior === 'on_jump') ringExpr = 'isJumping';
    else if (neopixel.behavior === 'on_milestone') ringExpr = '(score > 0 && (score % 100) < 15)';
    else if (neopixel.behavior === 'when_night') ringExpr = 'isNight';
    else if (neopixel.behavior === 'when_near') ringExpr = '(distCm < 15.0f)';
    else if (neopixel.behavior === 'when_button_pressed') ringExpr = 'isBtnPressed';
    else if (neopixel.behavior === 'when_button_not_pressed') ringExpr = '!isBtnPressed';
    else if (neopixel.behavior === 'always_on') ringExpr = 'true';
    else if (neopixel.behavior === 'always_off') ringExpr = 'false';
    else if (neopixel.behavior === 'blink') ringExpr = '((nowMs / 350) % 2 == 0)';
    else if (
      neopixel.behavior === 'shimmer' ||
      neopixel.behavior === 'flash_wave_1' ||
      neopixel.behavior === 'flash_wave_2' ||
      neopixel.behavior === 'flash_wave_3' ||
      neopixel.behavior === 'flash_wave_4'
    ) {
      ringExpr = '(sin(nowMs / 140.0f) > 0.0f)';
    }
    lines.push('');
    lines.push('void updateRing(bool isJumping, bool isBtnPressed, bool isGameOver, bool isNight, float distCm, unsigned int score, unsigned long nowMs) {');
    lines.push(`  if (${ringExpr}) {`);
    lines.push('    pulseRing(nowMs / 120);');
    lines.push('  } else {');
    lines.push('    clearRing();');
    lines.push('  }');
    lines.push('}');
  }

  if (servo) {
    lines.push('');
    lines.push('void waveServo() {');
    lines.push('  trophyServo.write(35);');
    lines.push('  delay(120);');
    lines.push('  trophyServo.write(140);');
    lines.push('  delay(120);');
    lines.push('  trophyServo.write(90);');
    lines.push('}');
  }

  // Setup block
  lines.push('');
  lines.push('void setup() {');
  lines.push('  Serial.begin(115200);');
  if (usesI2C) lines.push('  Wire.begin();');
  if (oled) {
    if (oled.effectiveId === 'oled-sh1106') {
      lines.push('  display.begin(0x3C, true);');
    } else {
      lines.push('  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);');
    }
    lines.push('  display.clearDisplay();');
    lines.push('  display.setTextSize(1);');
    lines.push('  display.setTextColor(SSD1306_WHITE);');
  }
  if (buzzer) lines.push('  pinMode(PIN_BUZZER, OUTPUT);');
  leds.forEach((led, idx) => {
    const varSuffix = leds.length === 1 ? 'LAMP' : `LAMP_${idx + 1}`;
    if (led.effectiveId === 'led-ws2812-single') {
      const objName = leds.length === 1 ? 'lampPixel' : `lampPixel_${idx + 1}`;
      lines.push(`  ${objName}.begin();`);
      lines.push(`  ${objName}.show();`);
    } else {
      lines.push(`  pinMode(PIN_${varSuffix}, OUTPUT);`);
    }
  });
  if (button) {
    lines.push(
      button.effectiveId === 'button-ttp223'
        ? '  pinMode(PIN_BTN, INPUT);'
        : '  pinMode(PIN_BTN, INPUT_PULLUP);',
    );
  }
  if (neopixel) {
    lines.push('  ring.begin();');
    lines.push('  ring.clear();');
    lines.push('  ring.show(); // Start OFF until code triggers ring');
  }
  if (servo) {
    lines.push('  trophyServo.attach(PIN_SERVO);');
    lines.push('  trophyServo.write(90);');
  }
  if (tempSensor) {
    lines.push(
      tempSensor.effectiveId === 'bme280-i2c' ? '  envSensor.begin(0x76);' : '  dht.begin();',
    );
  }
  if (distance) {
    if (distance.effectiveId === 'vl53l0x-tof') {
      lines.push('  tof.begin();');
    } else {
      lines.push('  pinMode(PIN_US_TRIG, OUTPUT);');
      lines.push('  pinMode(PIN_US_ECHO, INPUT);');
    }
  }
  if (rotary && rotary.effectiveId !== 'pot-10k') {
    lines.push('  pinMode(PIN_ENC_CLK, INPUT_PULLUP);');
    lines.push('  pinMode(PIN_ENC_DT, INPUT_PULLUP);');
  }
  if (light && light.effectiveId === 'bh1750-lux') {
    lines.push('  luxSensor.begin();');
  }
  lines.push(
    `  Serial.println("[Arduino Uno R3] Booting ${
      activeCaseId === 'bulb-lightshow'
        ? 'Color Light Show'
        : activeCaseId === 'jingle-bells'
          ? 'Christmas Jingle Bells'
          : 'Dino Arcade'
    }...");`,
  );
  lines.push('}');

  if (activeCaseId === 'bulb-lightshow') {
    const bulbPinNames = leds.map((_, idx) =>
      leds.length === 1 ? 'PIN_LAMP' : `PIN_LAMP_${idx + 1}`,
    );
    lines.push('');
    lines.push('// --- Main Multi-Color Flash Light Show Loop ---');
    lines.push('const char* PATTERNS[4] = {"CHASE", "SPARKLE", "STROBE", "BREATHE"};');
    lines.push(`const int LAMP_PINS[] = {${bulbPinNames.join(', ')}};`);
    lines.push(`const int LAMP_COUNT = ${bulbPinNames.length};`);
    lines.push('int modeIdx = 0;');
    lines.push('bool prevBtn = false;');
    lines.push('');
    lines.push('float patternLevel(int ch, float tSec, int mode) {');
    lines.push('  if (mode == 0) { // CHASE');
    lines.push('    float phase = fmod(tSec * 2.2f, 4.0f);');
    lines.push('    float diff = fabs(phase - ch);');
    lines.push('    float dist = min(diff, 4.0f - diff);');
    lines.push('    float raw = max(0.0f, 1.0f - dist * 1.15f);');
    lines.push('    return pow(raw, 1.4f);');
    lines.push('  }');
    lines.push('  if (mode == 1) { // SPARKLE');
    lines.push('    float v = (sin(tSec * (5.2f + ch * 1.7f) + ch * 2.1f) + 1.0f) * 0.5f;');
    lines.push('    return v > 0.42f ? min(1.0f, (v - 0.42f) * 1.9f) : 0.0f;');
    lines.push('  }');
    lines.push('  if (mode == 2) { // STROBE');
    lines.push('    return ((ch % 2) == (((int)(tSec * 4.5f)) % 2)) ? 1.0f : 0.0f;');
    lines.push('  }');
    lines.push('  return pow(0.5f + 0.5f * sin(tSec * 3.1f - ch * 0.45f), 1.6f); // BREATHE');
    lines.push('}');
    lines.push('');
    lines.push('void loop() {');
    lines.push('  float tSec = millis() / 1000.0f;');
    lines.push('  bool btnPressed = isButtonPressed();');
    lines.push('  if (btnPressed && !prevBtn) {');
    lines.push('    modeIdx = (modeIdx + 1) % 4;');
    lines.push('    Serial.print("[LightShow] Pattern -> ");');
    lines.push('    Serial.println(PATTERNS[modeIdx]);');
    lines.push('  }');
    lines.push('  prevBtn = btnPressed;');
    lines.push('');
    lines.push('  float levels[4];');
    lines.push('  for (int i = 0; i < 4; i++) levels[i] = patternLevel(i, tSec, modeIdx);');
    lines.push('  for (int i = 0; i < LAMP_COUNT; i++) {');
    lines.push('    analogWrite(LAMP_PINS[i], (int)(levels[i % 4] * 255));');
    lines.push('  }');
    if (neopixel && neopixel.behavior !== 'default' && neopixel.behavior !== 'always_off') {
      lines.push('  updateRing(false, btnPressed, false, false, 999.0f, 0, millis());');
    } else if (neopixel) {
      lines.push('  // NeoPixel ring stays OFF until code or behavior explicitly triggers it');
    }
    if (oled) {
      lines.push('  display.clearDisplay();');
      lines.push('  display.setCursor(0, 0);');
      lines.push('  display.print("SHOW ");');
      lines.push('  display.print(PATTERNS[modeIdx]);');
      lines.push('  display.drawFastHLine(0, 12, 128, SSD1306_WHITE);');
      lines.push('  for (int i = 0; i < 4; i++) {');
      lines.push('    int x = 10 + i * 29;');
      lines.push('    int h = max(2, (int)(levels[i] * 30));');
      lines.push('    display.drawRect(x, 17, 18, 32, SSD1306_WHITE);');
      lines.push('    display.fillRect(x + 2, 19 + (30 - h), 14, h, SSD1306_WHITE);');
      lines.push('    display.setCursor(x + 2, 54);');
      lines.push('    display.print("B");');
      lines.push('    display.print(i + 1);');
      lines.push('  }');
      lines.push('  display.display();');
    }
    lines.push('  delay(30);');
    lines.push('}');
    return lines.join('\n');
  }

  if (activeCaseId === 'jingle-bells') {
    const bulbPinNames = leds.map((_, idx) =>
      leds.length === 1 ? 'PIN_LAMP' : `PIN_LAMP_${idx + 1}`,
    );
    const song = songConfig?.notes?.length ? songConfig : DEFAULT_JINGLE_SONG;
    const nCount = song.notes.length;
    const halfIdx = Math.ceil(nCount / 2);
    const safeTitle = song.title.replace(/"/g, "'");
    const safeLyricA = song.lyricA.replace(/"/g, "'");
    const safeLyricB = song.lyricB.replace(/"/g, "'");
    lines.push('');
    lines.push(`// --- "${safeTitle}" Piezo Melody & Animated OLED (${song.theme}) ---`);
    lines.push(`const int MELODY_LEN = ${nCount};`);
    lines.push(`const int MELODY_FREQ[${nCount}] = {${song.notes.map((n) => n.freq).join(', ')}};`);
    lines.push(`const int MELODY_DUR[${nCount}]  = {${song.notes.map((n) => n.durMs).join(', ')}};`);
    lines.push(`const int MELODY_GAP[${nCount}]  = {${song.notes.map((n) => n.gapMs).join(', ')}};`);
    lines.push(`const int LAMP_PINS[] = {${bulbPinNames.join(', ')}};`);
    lines.push(`const int LAMP_COUNT = ${bulbPinNames.length};`);
    lines.push('bool playedIntro = false;');
    lines.push('');
    lines.push('void playMelody() {');
    lines.push('  for (int idx = 0; idx < MELODY_LEN; idx++) {');
    lines.push('    for (int i = 0; i < LAMP_COUNT; i++) {');
    lines.push('      bool lit = (idx % max(1, LAMP_COUNT) == i) || (idx == MELODY_LEN - 1);');
    lines.push('      analogWrite(LAMP_PINS[i], lit ? 245 : 22);');
    lines.push('    }');
    if (neopixel && neopixel.behavior !== 'always_off') {
      lines.push('    pulseRing(idx);');
    }
    if (oled) {
      lines.push('    display.clearDisplay();');
      lines.push('    display.setCursor(2, 0);');
      lines.push(`    display.print(idx < ${halfIdx} ? "${safeLyricA}" : "${safeLyricB}");`);
      lines.push('    display.drawFastHLine(0, 11, 128, SSD1306_WHITE);');
      if (song.theme === 'birthday') {
        lines.push('    display.fillRect(12, 44, 34, 12, SSD1306_WHITE); // Cake bottom tier');
        lines.push('    display.fillRect(17, 33, 24, 11, SSD1306_WHITE); // Cake top tier');
        lines.push('    display.fillRect(21, 24, 2, 9, SSD1306_WHITE);');
        lines.push('    display.fillRect(28, 24, 2, 9, SSD1306_WHITE);');
        lines.push('    display.fillRect(35, 24, 2, 9, SSD1306_WHITE);');
        lines.push('    int fy = (idx % 2 == 0) ? 19 : 20;');
        lines.push('    display.fillRect(21, fy, 2, 4, SSD1306_WHITE);');
        lines.push('    display.fillRect(28, fy, 2, 4, SSD1306_WHITE);');
        lines.push('    display.fillRect(35, fy, 2, 4, SSD1306_WHITE);');
      } else {
        lines.push('    display.fillRect(26, 52, 6, 8, SSD1306_WHITE);');
        lines.push('    display.fillTriangle(29, 20, 14, 52, 44, 52, SSD1306_WHITE);');
        lines.push('    if (idx % 2 == 0) display.fillRect(27, 15, 4, 4, SSD1306_WHITE);');
      }
      lines.push('    display.display();');
    }
    if (buzzer) {
      if (buzzer.effectiveId === 'buzzer-active') {
        lines.push('    digitalWrite(PIN_BUZZER, HIGH);');
        lines.push('    delay(MELODY_DUR[idx]);');
        lines.push('    digitalWrite(PIN_BUZZER, LOW);');
      } else {
        lines.push('    tone(PIN_BUZZER, MELODY_FREQ[idx], MELODY_DUR[idx]);');
        lines.push('    delay(MELODY_DUR[idx]);');
      }
    } else {
      lines.push('    delay(MELODY_DUR[idx]);');
    }
    lines.push('    delay(MELODY_GAP[idx]);');
    lines.push('  }');
    if (neopixel) {
      lines.push('  clearRing(); // Turn ring OFF once melody finishes');
    }
    lines.push('}');
    lines.push('');
    lines.push('void loop() {');
    lines.push('  if (!playedIntro || isButtonPressed()) {');
    lines.push('    playedIntro = true;');
    lines.push('    playMelody();');
    lines.push('  }');
    lines.push('  delay(40);');
    lines.push('}');
    return lines.join('\n');
  }

  // Dino Arcade Runtime Loop
  lines.push('');
  lines.push('// --- Main Arduino Dino Arcade Loop ---');
  lines.push('float dinoY = 0.0f;');
  lines.push('float dinoVy = 0.0f;');
  lines.push('int cactusX = 120;');
  lines.push('unsigned int score = 0;');
  lines.push('const int GROUND_Y = 54;');
  lines.push('bool gameOver = false;');
  lines.push('');
  lines.push('void loop() {');
  lines.push('  unsigned long nowMs = millis();');
  lines.push('  bool btnPressed = isButtonPressed();');
  lines.push(`  float distCm = ${distance ? 'readDistanceCm()' : '999.0f'};`);
  lines.push(
    `  bool nightMode = ${
      light
        ? light.effectiveId === 'bh1750-lux'
          ? 'luxSensor.readLightLevel() < 120.0f'
          : 'analogRead(PIN_LDR) < 380'
        : 'false'
    };`,
  );
  lines.push('  bool jumpReq = btnPressed || (distCm < 15.0f);');
  lines.push('');
  lines.push('  if (gameOver) {');
  lines.push('    if (jumpReq) {');
  lines.push('      gameOver = false;');
  lines.push('      dinoY = 0.0f;');
  lines.push('      dinoVy = 0.0f;');
  lines.push('      cactusX = 120;');
  lines.push('      score = 0;');
  lines.push('    }');
  lines.push('    updateLamps(false, btnPressed, true, nightMode, distCm, score, nowMs);');
  if (neopixel) {
    lines.push('    updateRing(false, btnPressed, true, nightMode, distCm, score, nowMs);');
  }
  lines.push('    delay(33);');
  lines.push('    return;');
  lines.push('  }');
  lines.push('');
  lines.push('  if (jumpReq && dinoY <= 0.01f) {');
  lines.push('    dinoVy = 7.5f;');
  lines.push('    ringJumpChirp();');
  lines.push('  }');
  lines.push('');
  lines.push('  if (dinoY > 0.0f || dinoVy != 0.0f) {');
  lines.push('    dinoY += dinoVy;');
  lines.push('    dinoVy -= 1.2f;');
  lines.push('    if (dinoY <= 0.0f) {');
  lines.push('      dinoY = 0.0f;');
  lines.push('      dinoVy = 0.0f;');
  lines.push('    }');
  lines.push('  }');
  lines.push('');
  lines.push('  cactusX -= 4;');
  lines.push('  if (cactusX < -6) cactusX = 128 + random(0, 16);');
  lines.push('  if (cactusX > 12 && cactusX < 24 && dinoY < 8.0f) gameOver = true;');
  lines.push('');
  lines.push('  updateLamps(dinoY > 0.0f, btnPressed, gameOver, nightMode, distCm, score, nowMs);');
  lines.push('  score++;');
  if (neopixel) {
    lines.push('  updateRing(dinoY > 0.0f, btnPressed, gameOver, nightMode, distCm, score, nowMs);');
  }
  if (servo) {
    lines.push('  if (score % 100 == 0) waveServo();');
  }
  if (oled) {
    if (light) lines.push('  display.invertDisplay(nightMode);');
    lines.push('  display.clearDisplay();');
    lines.push('  display.setCursor(0, 0);');
    lines.push('  display.print("UNO DINO");');
    lines.push('  display.setCursor(92, 0);');
    lines.push('  display.print(score);');
    lines.push('  display.drawFastHLine(0, GROUND_Y, 128, SSD1306_WHITE);');
    lines.push('  display.fillRect(14, (int)(GROUND_Y - 12 - dinoY), 10, 12, SSD1306_WHITE);');
    lines.push('  display.fillRect(cactusX, GROUND_Y - 10, 6, 10, SSD1306_WHITE);');
    lines.push('  display.display();');
  } else {
    lines.push('  if (score % 25 == 0) {');
    lines.push('    Serial.print("[Uno] score=");');
    lines.push('    Serial.println(score);');
    lines.push('  }');
  }
  lines.push('  delay(33);');
  lines.push('}');

  return lines.join('\n');
}
