---
name: board-esp32-s3-box
description: Hardware electrical specification, built-in 2.4-inch ILI9342C/ST7789 SPI LCD reserved pins, BOX vs BOX-3 backlight/reset differences, Pmod1/Pmod2 pinout, and MicroPython rules for ESP32-S3-BOX.
license: Apache-2.0
metadata:
  scope: board
  boardId: esp32-s3-box
  priority: "100"
  tags: esp32-s3-box,esp32-s3,ili9342c,pmod,lcd,micropython
---

# ESP32-S3-BOX / ESP32-S3-BOX-3 Specification

## Core MCU & Built-in Peripherals
- **Module:** ESP32-S3-WROOM-1-N16R8 (Dual-core Xtensa LX7 @ 240 MHz, 16 MB Flash, 8 MB Octal PSRAM, AI Vector instructions, Native USB-C Serial/JTAG).
- **Logic Voltage:** **3.3V** on all Pmod1/Pmod2 GPIO headers.
- **Built-in 2.4" 320×240 SPI LCD (ILI9342C / ST7789):**
  - `MOSI = GPIO6`, `SCLK = GPIO7`, `CS = GPIO5`, `DC = GPIO4`, `RST = GPIO48`, `TOUCH_INT = GPIO3`.
  - **Hardware Revision Difference:**
    - Original **ESP32-S3-BOX**: Backlight `GPIO45`, `RST` (`GPIO48`) Active-LOW, TT21100 Touch (`0x24`).
    - **ESP32-S3-BOX-3**: Backlight `GPIO47`, `RST` (`GPIO48`) Active-HIGH (inverting MOSFET), GT911 Touch (`0x5D` / `0x14`).
  - Built-in **CONFIG / BOOT Button** on `GPIO0` (Active-LOW) and **MUTE Button** on `GPIO1`.
- **Power Limits:**
  - **5V VBUS (USB-C):** 500 mA USB standard budget (S3-BOX core + 2.4" LCD backlight draws ~220 mA active).
  - **3.3V Pmod Rail:** 500 mA regulated supply.

## Hard Electrical Guardrails (NEVER Violate)
1. **Internal LCD & Audio Pins Are RESERVED:** NEVER assign external peripherals to `GPIO4, GPIO5, GPIO6, GPIO7, GPIO45, GPIO46, GPIO47, GPIO48` or `GPIO2, GPIO3, GPIO15, GPIO16, GPIO17`.
2. **`GPIO22` Does NOT Exist on ESP32-S3:** NEVER emit `GPIO22` for ESP32-S3-BOX!
3. **UART0 Pins (`GPIO43` TX, `GPIO44` RX):** Reserved for serial logging; avoid assigning external components.
4. **Shared Internal + External I2C Bus:** **`GPIO8` (SDA)** and **`GPIO18` (SCL)** (shared with onboard touch controller, ICM-42670 IMU, ES8311 audio codec, and external I2C modules).
5. **Wi-Fi-Safe ADC1 Pins on Pmod1:** Use **`GPIO9`** (LDR) and **`GPIO10`** (Potentiometer).

## Spatial Pmod Header Geometry (Top → Bottom along Z)
- **Left Expansion Rail — Pmod1:**
  - `3V3`, `GPIO9` (ADC1/PWM, LDR), `GPIO10` (ADC1/PWM, Pot), `GPIO11` (PWM, Buzzer), `GPIO12` (PWM, Light Bulb), `GPIO13` (PWM/1-Wire, DHT22/Extra Bulb), `GPIO14` (Pull-up, Push Button), `GPIO8` (I2C SDA), `GPIO18` (I2C SCL), `GND_L`.
- **Right Expansion Rail — Pmod2:**
  - `5V`, `GPIO38` (PWM/RMT, NeoPixel Ring / Extra Bulb), `GPIO39` (PWM, SG90 Servo / Extra Bulb), `GPIO40` (Ultrasonic TRIG), `GPIO41` (Ultrasonic ECHO), `GPIO42` (Rotary CLK), `GPIO21` (Rotary DT), `GPIO0` (BOOT strapping — avoid outputs), `GPIO43` (UART0 TX), `GPIO44` (UART0 RX), `GND_R`.

## Pin Naming & Firmware Rules
- Always use valid Pmod pin IDs: **`GPIO9, GPIO10, GPIO11, GPIO12, GPIO13, GPIO14, GPIO21, GPIO38, GPIO39, GPIO40, GPIO41, GPIO42`** (plus `GPIO8/GPIO18` for I2C).
- Target firmware is **MicroPython (`main.py`)** with built-in pure-MicroPython `BoxLCD` driver (auto-detecting BOX vs BOX-3) and graceful `try/except` around optional external I2C drivers.
