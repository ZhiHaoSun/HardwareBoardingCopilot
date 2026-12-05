---
name: spatial-wiring-and-layout
description: Planar 3D workbench wire-routing rules, 2D crossing elimination, left/right pin-header balancing, and spatial layout optimization for Gemini 4 Neon.
license: Apache-2.0
metadata:
  scope: spatial
  priority: "85"
  tags: wiring,layout,crossings,untangle,spatial,routing,organize,tidy
---

# Spatial Wire Layout & Anti-Crossing Optimization Rules

## Telemetry Signals Provided in Context
- **`wireAnalysis`**:
  - `signalCrossings`: Exact count of interior 2D `(x, z)` intersections between signal wires belonging to different components.
  - `crossBoardCount`: Number of components placed on the opposite X side of the PCB from their assigned pin header (draping wires straight across the MCU).
  - `crossingPairs`: Specific pairs of components whose signal wires intersect (`[{ aName, aPin, bName, bPin }]`).
  - `totalSignalLength`: Combined Euclidean length of all active signal wires.
- **`boardPinGeometry`**: Safe usable pins sorted top-to-bottom by Z on `leftSafePins` and `rightSafePins`.

## Planar Zero-Crossing Guarantees
1. **Same-Side Placement:** Every peripheral MUST sit on the same X side (`x < 0` left, `x > 0` right) as its assigned pin header (`pinSide`) to eliminate cross-PCB wires.
2. **Monotonic Z Ordering:** On each side (`left` and `right`), sorting components in strictly ascending order of their pin Z coordinates guarantees **0 signal wire intersections**.
3. **Left / Right Header Balancing:** When one side has ≥ 2 more components than the other and eligible safe pins exist on the lighter side (respecting PWM/ADC/I2C constraints), re-assign movable single-pin parts to balance both sides symmetrically.
4. **Parallel Multi-Wire Buses:** Paired wires (`I2C SDA/SCL`, `HC-SR04 TRIG/ECHO`, `Rotary CLK/DT`) align terminal Z offsets to pin Z order so paired cables run strictly parallel without twisting.

## When to Emit Spatial Operations
- **`optimize_wiring`** (`baseId: "layout"`, `behavior: "default"`, `allowPinReassign: true | false`):
  - Emit whenever the user asks to *optimize wires, untangle, remove crossings, organize/tidy/clean up the layout*, OR at the end of a multi-part addition if `signalCrossings > 0` or `crossBoardCount > 0`.
  - Set `allowPinReassign: false` ONLY if the user explicitly says *"without changing pins"* or *"keep the same pins"*.
  - Always cite the detected `signalCrossings`, `crossBoardCount`, and `crossingPairs` in your thinking and reply.
- **`move_component`** (`instanceId`, `baseId`, `positionX`, `positionZ`, optional `pin`):
  - Emit when the user asks to place a specific part at a specific side/spot (e.g., *"move the buzzer to the left side"* -> `positionX: -4.0`, and assign a safe left-header pin so the wire doesn't cross the PCB!).
- **Adding New Parts (`add_instance` / `attach_catalog`):**
  - Prefer selecting a free safe pin on the less-crowded header side (`leftSafePins` vs `rightSafePins`) so the board stays naturally balanced and crossing-free.
