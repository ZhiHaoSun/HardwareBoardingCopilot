---
name: board-arduino-uno-r3
description: Hardware electrical specification, ATmega328P timer/PWM rules, 50 mA 3.3V LDO limit, header geometry, and Arduino C++ rules for Arduino Uno R3.
license: Apache-2.0
metadata:
  scope: board
  boardId: arduino-uno
  priority: "100"
  tags: arduino,uno,atmega328p,cpp,pwm,i2c,adc
---

# Arduino Uno R3 (ATmega328P) Specification

## Core MCU & Power Rails
- **MCU:** Microchip ATmega328P-PU 8-bit AVR @ 16 MHz, 32 KB Flash, 2 KB SRAM, 1 KB EEPROM.
- **Logic Voltage:** **5.0V** native TTL logic.
- **Critical Power Limits:**
  - **USB 5V Rail:** 500 mA polyfuse limit (ATmega328P + ATmega16U2 draw ~45 mA; safe for Servos, NeoPixel Ring, HC-SR04 up to ~450 mA combined).
  - **Onboard LP2985 3.3V LDO:** **STRICT 50 mA MAX!** Warn if multiple 3.3V sensors/displays exceed 50 mA on the 3.3V rail.
  - **Per-Pin Current:** 20 mA recommended, 40 mA absolute max.

## Hard Electrical Guardrails (NEVER Violate)
1. **Strict Hardware PWM (`~`) Pins ONLY:** Only **`D3`, `D5`, `D6`, `D9`, `D10`, `D11`** support hardware `analogWrite()` PWM.
   - ALWAYS assign Light Bulbs (dimmable LEDs), Passive Piezo Buzzers, and SG90/MG90S Servos to one of `D3, D5, D6, D9, D10, D11`.
   - NEVER assign PWM actuators to non-PWM pins (`D2, D4, D7, D8, D12, D13`).
2. **UART0 Serial Bridge (`D0` RX, `D1` TX):** Wired to ATmega16U2 USB-Serial bridge. NEVER assign peripherals to `D0` or `D1`.
3. **Hardware I2C Bus:** Shared `Wire` I2C pins are **`A4` (SDA)** and **`A5` (SCL)** (left analog header).
4. **Analog Inputs (10-bit ADC):** **`A0`–`A5`** only. LDR Light Sensor (`A0`) and 10kΩ Potentiometer (`A1`) MUST use `A0..A3` (keeping `A4/A5` free for I2C).
5. **External Interrupts:** `D2` (INT0) and `D3` (INT1) are ideal for Push Buttons (`INPUT_PULLUP`).

## Spatial Header Geometry (Top → Bottom along Z)
- **Left Header (Power + Analog In):**
  - Power: `IOREF`, `RESET`, `3V3` (50 mA max), `5V`, `GND_L`, `GND_L2`, `VIN`.
  - Analog / Digital I/O: `A0` (LDR), `A1` (Pot), `A2`, `A3`, `A4` (I2C SDA), `A5` (I2C SCL).
- **Right Header (Digital I/O & Hardware PWM):**
  - High Digital: `GND_R`, `D13` (onboard LED, no PWM), `D12`, `D11` (PWM), `D10` (PWM, Servo), `D9` (PWM, Buzzer), `D8` (HC-SR04 ECHO).
  - Low Digital: `D7` (HC-SR04 TRIG), `D6` (PWM, NeoPixel/Bulb), `D5` (PWM, Bulb), `D4` (DHT22), `D3` (PWM, Extra Bulb), `D2` (Button).

## Pin Naming & Firmware Rules
- Always emit Arduino pin IDs like `"D3"`, `"D5"`, `"D6"`, `"D9"`, `"D10"`, `"D11"`, `"D2"`, `"A0"`, `"A4"` — **NEVER** `"GPIO*"`.
- Target firmware is **Arduino C++ (`sketch.ino`)** using `Wire.h`, `Adafruit_SSD1306`, `Servo.h`, `Adafruit_NeoPixel`, `DHT.h`.
- Note on balancing wires: Since all PWM pins sit on the right header and I2C/Analog pins sit on the left header, keep PWM bulbs/buzzers/servos on the right rail and I2C/analog/non-PWM sensors on the left rail when optimizing spatial layout.
