import { getEcommerceLinks, type ActiveComponentView } from '../data/catalog';
import { getBoardProfile, type BoardId } from '../data/boardProfiles';
import type { BoardCasePreset } from '../data/boardCases';
import type { PowerBudgetReport } from './powerBudget';

interface ZipFileEntry {
  name: string;
  content: string;
}

// Standard CRC-32 table for RFC-compliant STORE ZIP archives (zero external deps)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipBlob(entries: ZipFileEntry[]): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes = encoder.encode(entry.content);
    const crc = crc32(dataBytes);

    // Local file header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local header signature
    lv.setUint16(4, 20, true); // Version needed
    lv.setUint16(6, 0, true); // Flags
    lv.setUint16(8, 0, true); // Compression: STORE (0)
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0, true); // Mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central directory header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((acc, part) => acc + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const allParts = [...localParts, ...centralParts, eocd];
  const totalLen = allParts.reduce((acc, part) => acc + part.length, 0);
  const out = new Uint8Array(new ArrayBuffer(totalLen));
  let cursor = 0;
  for (const part of allParts) {
    out.set(part, cursor);
    cursor += part.length;
  }

  return new Blob([out], {
    type: 'application/zip',
  });
}

function csvEscape(value: string | number): string {
  const s = String(value);
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export interface ExportBuildPackParams {
  boardId: BoardId;
  activeCase: BoardCasePreset;
  attached: ActiveComponentView[];
  code: string;
  totalCostUsd: number;
  powerBudget: PowerBudgetReport;
}

/**
 * Generates and triggers a 1-click download of a complete hardware Build Pack ZIP:
 *  - Firmware (`main.py` or `sketch.ino`)
 *  - `BOM.csv` (spreadsheet-ready parts list + current draw + cost)
 *  - `WIRING_GUIDE.md` (pin-by-pin wiring table + electrical safety audit + flash steps)
 *  - `project.json` (structured hardware snapshot)
 */
export function downloadBuildPack({
  boardId,
  activeCase,
  attached,
  code,
  totalCostUsd,
  powerBudget,
}: ExportBuildPackParams): string {
  const profile = getBoardProfile(boardId);
  const powerByInstance = new Map(
    powerBudget.breakdown.map((item) => [item.instanceId, item]),
  );

  // 1. BOM.csv
  const boardLinks = getEcommerceLinks(profile.id, profile.name);
  const bomRows: string[] = [
    [
      'Item',
      'SKU',
      'Category',
      'Protocol',
      'Pins',
      'Power Rail',
      'Typical mA',
      'Unit Price (USD)',
      'Amazon Link',
      'Taobao Link',
    ].join(','),
    [
      csvEscape(`${profile.name} (Base PCB + Harness)`),
      csvEscape(profile.chipLabel),
      'Base Board',
      profile.firmwareLabel,
      csvEscape(profile.pinCountLabel),
      profile.logicVoltage,
      powerBudget.boardBaseMa,
      profile.baseCostUsd.toFixed(2),
      csvEscape(boardLinks.amazonUrl),
      csvEscape(boardLinks.taobaoUrl),
    ].join(','),
  ];

  for (const comp of attached) {
    const pins = comp.secondaryPin
      ? `${comp.primaryPin} / ${comp.secondaryPin}`
      : comp.primaryPin;
    const draw = powerByInstance.get(comp.instanceId)?.typicalMa ?? 15;
    const compLinks = getEcommerceLinks(comp.effectiveId, comp.name);
    bomRows.push(
      [
        csvEscape(comp.name),
        csvEscape(comp.sku),
        comp.isSwapped ? 'Gemini Swap' : comp.isExtraInstance ? 'Added Instance' : 'Peripheral',
        csvEscape(comp.protocol),
        csvEscape(pins),
        comp.powerRail,
        draw,
        comp.unitPriceUsd.toFixed(2),
        csvEscape(compLinks.amazonUrl),
        csvEscape(compLinks.taobaoUrl),
      ].join(','),
    );
  }
  bomRows.push(
    [
      'TOTAL ESTIMATED COST',
      '',
      '',
      '',
      '',
      '',
      `${powerBudget.totalUsbMa} mA`,
      totalCostUsd.toFixed(2),
      '',
      '',
    ].join(','),
  );

  // 2. WIRING_GUIDE.md
  const wiringLines: string[] = [
    `# ${profile.name} — ${activeCase.label} Build Pack`,
    '',
    `- **Target Board:** ${profile.name} (${profile.chipLabel}, ${profile.logicVoltage} logic)`,
    `- **Firmware File:** \`${profile.firmwareFilename}\` (${profile.firmwareLabel})`,
    `- **Estimated BOM Cost:** $${totalCostUsd.toFixed(2)} USD`,
    `- **Power Budget Status:** ${powerBudget.status.toUpperCase()} (${powerBudget.totalUsbMa} mA total USB / ${powerBudget.usbTotalLimitMa} mA limit)`,
    '',
    '## Pin-by-Pin Wiring Table',
    '',
    '| Component | Signal Pin(s) | Power Pin | Ground Pin | Protocol | Behavior |',
    '| :--- | :--- | :--- | :--- | :--- | :--- |',
  ];

  for (const comp of attached) {
    const sigPins = comp.secondaryPin
      ? `\`${comp.primaryPin}\`, \`${comp.secondaryPin}\``
      : `\`${comp.primaryPin}\``;
    const pwrPin = comp.powerRail === '5V' ? profile.power5vPin : profile.power3v3Pin;
    const pinSpec = profile.pinMap[comp.primaryPin];
    const gndPin = pinSpec?.side === 'left' ? profile.gndLeftPin : profile.gndRightPin;
    wiringLines.push(
      `| ${comp.name} | ${sigPins} | \`${pwrPin}\` (${comp.powerRail}) | \`${gndPin}\` | ${comp.protocol} | \`${comp.behavior}\` |`,
    );
  }

  wiringLines.push(
    '',
    '## Power Budget & Electrical Safety Audit',
    '',
    `- **Board Baseline:** ${powerBudget.boardBaseMa} mA`,
    `- **3.3V Rail:** ${powerBudget.rail3v3Ma} mA / ${powerBudget.rail3v3LimitMa} mA (${powerBudget.rail3v3Pct}%)`,
    `- **5V Rail:** ${powerBudget.rail5vMa} mA / ${powerBudget.rail5vLimitMa} mA (${powerBudget.rail5vPct}%)`,
    `- **Total USB Load:** ${powerBudget.totalUsbMa} mA / ${powerBudget.usbTotalLimitMa} mA (${powerBudget.totalUsbPct}%)`,
  );

  if (powerBudget.warnings.length > 0) {
    wiringLines.push('', '### Electrical Advisories');
    for (const w of powerBudget.warnings) {
      wiringLines.push(`- **Warning:** ${w}`);
    }
  } else {
    wiringLines.push('', '- All power rails and pin assignments are within safe operating limits.');
  }

  wiringLines.push(
    '',
    '## Quick Flash Instructions',
    '',
    boardId === 'arduino-uno'
      ? '1. Open `sketch.ino` in Arduino IDE 2.x (or run `arduino-cli compile --fqbn arduino:avr:uno`).\n2. Select **Arduino Uno** and your USB port, then click **Upload**.\n3. Open Serial Monitor at **115200 baud** to view live telemetry.'
      : boardId === 'esp32-s3-box'
        ? '1. Ensure MicroPython for ESP32-S3 is flashed onto your ESP32-S3-BOX.\n2. Connect via USB-C and flash `main.py` using Chrome WebSerial in the studio (or `mpremote cp main.py :main.py && mpremote reset`).\n3. Built-in 2.4" ILI9342C SPI LCD (`GPIO 4/5/6/7/45/48`) boots automatically.'
        : '1. Connect ESP32 DevKit V1 over USB (115200 baud) with MicroPython installed.\n2. Flash `main.py` directly via Chrome WebSerial in the studio (or `mpremote cp main.py :main.py && mpremote reset`).',
  );

  // 3. project.json
  const projectSnapshot = JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      board: {
        id: profile.id,
        name: profile.name,
        chip: profile.chipLabel,
        firmwareFilename: profile.firmwareFilename,
        firmwareLabel: profile.firmwareLabel,
      },
      case: {
        id: activeCase.id,
        label: activeCase.label,
        description: activeCase.description,
      },
      totalCostUsd: Number(totalCostUsd.toFixed(2)),
      powerBudget,
      components: attached.map((c) => ({
        instanceId: c.instanceId,
        baseId: c.baseId,
        effectiveId: c.effectiveId,
        name: c.name,
        sku: c.sku,
        primaryPin: c.primaryPin,
        secondaryPin: c.secondaryPin ?? null,
        powerRail: c.powerRail,
        protocol: c.protocol,
        behavior: c.behavior,
        customColor: c.customColor ?? null,
      })),
    },
    null,
    2,
  );

  const zipBlob = createZipBlob([
    { name: profile.firmwareFilename, content: code },
    { name: 'BOM.csv', content: bomRows.join('\n') },
    { name: 'WIRING_GUIDE.md', content: wiringLines.join('\n') },
    { name: 'project.json', content: projectSnapshot },
  ]);

  const filename = `${profile.id}-${activeCase.id}-build-pack.zip`;
  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return filename;
}
