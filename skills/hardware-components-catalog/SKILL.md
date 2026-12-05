---
name: hardware-components-catalog
description: Complete electrical characteristics, protocols, power draw (mA), retail BOM pricing, Gemini swap alternatives, and reactive 3D behaviors for all 10 supported studio components.
license: Apache-2.0
metadata:
  scope: components
  priority: "90"
  tags: components,catalog,sensors,actuators,power,behaviors,bom,alternatives
---

# Hardware Components Catalog & Reactive Behavior Rules

## Component Electrical & Protocol Matrix

| `baseId` | Component Name | Protocol | Capability | Power Rail | Typical Current | Retail USD | Gemini Alternative (`id` / USD) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `oled-ssd1306` | 0.96" OLED Display (128×64) | I2C (`0x3C`) | `I2C_SDA` | 3.3V | 20 mA | $9.95 | `oled-sh1106` (1.3" SH1106, $8.95) |
| `buzzer-passive` | Passive Piezo Ring Bell | PWM | `PWM` | 3.3V | 15 mA | $3.50 | `buzzer-active` (Active 3.3V Buzzer, $2.75) |
| `led-bulb` | High-Bright Light Bulb (PWM) | PWM | `PWM` | 3.3V | 20 mA | $2.95 | `led-ws2812-single` (RGB NeoPixel LED, $3.95) |
| `button-tactile` | Tactile Push Button | GPIO | `GPIO_IN` | 3.3V | 1 mA | $2.50 | `button-ttp223` (TTP223 Touch, Active-HIGH, $3.45) |
| `neopixel-ring` | WS2812B 8-LED RGB Ring | ONE_WIRE | `ONE_WIRE` | **5V** | **160 mA** | $8.95 | `sk6812-ring` (SK6812 RGBW Ring, $7.95) |
| `servo-sg90` | SG90 Micro Servo (180°) | PWM (50Hz) | `PWM` | **5V** | **220 mA** (peak) | $6.50 | `servo-mg90s` (MG90S Metal Gear, $9.50) |
| `dht22` | DHT22 Temp & Humidity | ONE_WIRE | `ONE_WIRE` | 3.3V | 2.5 mA | $9.95 | `bme280-i2c` (BME280 I2C, saves 1 GPIO, $8.50) |
| `ultrasonic-hcsr04` | HC-SR04 Ultrasonic Distance | GPIO (2 pins) | `GPIO_OUT` | **5V** | 15 mA | $4.95 | `vl53l0x-tof` (VL53L0X I2C Laser ToF, saves 2 GPIOs, $11.95) |
| `rotary-encoder` | KY-040 Rotary Encoder | GPIO (2 pins) | `GPIO_IN` | 3.3V | 5 mA | $4.95 | `pot-10k` (10kΩ Potentiometer ADC1, $2.95) |
| `ldr-sensor` | LDR Ambient Light Sensor | ADC | `ADC1` | 3.3V | 2 mA | $3.25 | `bh1750-lux` (BH1750 I2C Digital Lux, $5.50) |

## Electrical Design & Power Best Practices
- **High-Current 5V Actuators:** `servo-sg90` (~220 mA) + `neopixel-ring` (~160 mA) together draw ~380 mA on the 5V rail. Combined with MCU current, warn users if approaching the 500 mA USB limit.
- **Pin-Saving I2C Swaps:** When GPIOs are scarce (especially on Arduino Uno R3), swapping `dht22` → `bme280-i2c`, `ultrasonic-hcsr04` → `vl53l0x-tof`, or `ldr-sensor` → `bh1750-lux` moves them onto the shared I2C bus without consuming extra digital pins.
- **Multi-Instance Components:** Users can add multiple `led-bulb` instances (e.g. traffic lights, Color Light Show, Christmas Jingle Bells) via `action: "add_instance"` with unique safe PWM pins, distinct `label`, and hex `color` (`#f87171` red, `#fef08a` yellow/gold, `#4ade80` green, `#38bdf8` blue/cyan, `#c084fc` purple).

## Supported Reactive Behavior Enums (`behavior`)
- **Dino Arcade:** `on_jump`, `on_game_over` (lit ONLY on barrier hit), `when_not_game_over`, `blink_on_game_over`, `on_milestone` (every 100 pts).
- **Button Control:** `when_button_pressed`, `when_button_not_pressed` (inverted — on when released, off while held). Always ensure `button-tactile` is attached when using button behaviors.
- **Sensors:** `when_night` (dark ambient light), `when_near` (ultrasonic < 15 cm).
- **Lighting & Shows:** `always_on`, `always_off`, `blink`, `flash_wave_1`, `flash_wave_2`, `flash_wave_3`, `flash_wave_4`, `shimmer`.
- **Color Light Show Patterns (`lightShowPattern`):** `CHASE`, `SPARKLE`, `STROBE`, `BREATHE`.
