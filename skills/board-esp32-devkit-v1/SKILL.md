---
name: board-esp32-devkit-v1
description: Hardware electrical specification, 30-pin header geometry, pin safety rules, power limits, and MicroPython runtime rules for ESP32 DevKit V1 (ESP32-WROOM-32).
license: Apache-2.0
metadata:
  scope: board
  boardId: esp32
  priority: "100"
  tags: esp32,micropython,pinout,pwm,i2c,adc1,strapping
---

# ESP32 DevKit V1 (30-Pin ESP32-WROOM-32) Specification

## Core MCU & Power Rails
- **MCU:** Dual-core Xtensa LX6 @ 240 MHz, 4 MB Flash, 520 KB SRAM, Wi-Fi + BLE.
- **Logic Voltage:** **3.3V** (GPIO pins are NOT 5V tolerant).
- **Power Limits:**
  - **USB VBUS / VIN (5V rail):** 500 mA max via USB host port (use 5V for SG90 Servo, WS2812B/SK6812 NeoPixel Ring, HC-SR04 Ultrasonic).
  - **Onboard AMS1117-3.3 LDO (3.3V rail):** 600 mA max (shared with ESP32 core ~160 mA active; keep external 3.3V peripherals below ~440 mA).
  - **Per-GPIO Current:** 12 mA recommended, 40 mA absolute max.

## Hard Electrical Guardrails (NEVER Violate)
1. **Input-Only Pins (`GPIO34`, `GPIO35`, `GPIO36`, `GPIO39`):** No output driver, no internal pull-up/pull-down. NEVER assign LEDs, bulbs, buzzers, servos, NeoPixels, I2C, DHT22, or HC-SR04 TRIG to these pins. Valid ONLY for analog sensors (LDR, Potentiometer) or digital inputs with external pull-ups.
2. **UART0 Serial Bridge (`GPIO1` TX0, `GPIO3` RX0):** Reserved for USB-UART CP2102/CH340 WebSerial Raw REPL. NEVER assign peripherals here.
3. **Boot Strapping Pins (`GPIO0`, `GPIO2`, `GPIO5`, `GPIO12`, `GPIO15`):** Pulling `GPIO12` HIGH at boot changes flash voltage and prevents booting; `GPIO0` LOW enters flash mode. Avoid unless explicitly forced by the user.
4. **ADC2 + Wi-Fi Conflict:** Always prefer **ADC1** (`GPIO32`, `GPIO33`, `GPIO34`, `GPIO35`, `GPIO36`, `GPIO39`) for analog inputs (LDR, 10kΩ Potentiometer) so Wi-Fi never breaks analog readings.
5. **Hardware I2C Bus:** Standard shared bus is **`GPIO21` (SDA)** and **`GPIO22` (SCL)** (right header). Multiple I2C devices (OLED `0x3C`, BME280 `0x76`, VL53L0X `0x29`, BH1750 `0x23`) share this pair cleanly.

## Spatial Header Geometry (Top → Bottom along Z)
- **Left Header Safe General / PWM / ADC1 Pins:**
  - `GPIO32` (ADC1, PWM), `GPIO33` (ADC1, PWM), `GPIO25` (PWM), `GPIO26` (PWM), `GPIO27` (PWM), `GPIO14` (PWM), `GPIO13` (PWM).
  - Power/Ground on Left: `GND_L`, `VIN` (5V).
- **Right Header Safe General / PWM / I2C Pins:**
  - `GPIO23` (PWM), `GPIO22` (I2C SCL), `GPIO21` (I2C SDA), `GPIO19` (PWM), `GPIO18` (PWM), `GPIO17` (PWM), `GPIO16` (PWM), `GPIO4` (PWM).
  - Power/Ground on Right: `GND_R`, `3V3`.

## Pin Naming & Firmware Rules
- Always emit ESP32 pin IDs like `"GPIO13"`, `"GPIO19"`, `"GPIO25"` — **NEVER** `"D5"` or `"A0"`.
- Target firmware is **MicroPython (`main.py`)** flashed via Chrome WebSerial Raw REPL @ 115200 baud.
- Default Dino Arcade wiring: OLED (`GPIO21`/`GPIO22`), Buzzer (`GPIO18`), Light Bulb (`GPIO19`), Push Button (`GPIO4`).
