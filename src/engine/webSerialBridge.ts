/**
 * Chrome WebSerial Bridge (115200 baud) supporting:
 *  - ESP32 DevKit V1: MicroPython Raw REPL flashing (main.py) + Virtual ESP32
 *  - Arduino Uno R3: Live Serial Monitor over USB (ATmega16U2 / CH340) + Virtual Arduino Uno R3
 */

import type { BoardId } from '../data/boardProfiles';

export type SerialConnectionMode = 'disconnected' | 'webserial' | 'simulated';

interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}

interface NavigatorWithSerial extends Navigator {
  serial?: {
    requestPort(): Promise<SerialPortLike>;
  };
}

export class WebSerialBridge {
  private port: SerialPortLike | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private readLoopActive = false;
  private rxRaw = '';
  private mode: SerialConnectionMode = 'disconnected';
  private boardId: BoardId = 'esp32';
  private onLog: (line: string) => void;
  private onStateChange: (mode: SerialConnectionMode) => void;

  constructor(
    onLog: (line: string) => void,
    onStateChange: (mode: SerialConnectionMode) => void,
  ) {
    this.onLog = onLog;
    this.onStateChange = onStateChange;
  }

  public static isSupported(): boolean {
    if (typeof navigator === 'undefined') return false;
    return Boolean((navigator as NavigatorWithSerial).serial);
  }

  public static isSecureContext(): boolean {
    if (typeof window === 'undefined') return false;
    return window.isSecureContext;
  }

  public getMode(): SerialConnectionMode {
    return this.mode;
  }

  public setBoard(boardId: BoardId) {
    this.boardId = boardId;
  }

  public async connectHardware(boardId: BoardId = this.boardId): Promise<boolean> {
    this.boardId = boardId;
    const isArduino = boardId === 'arduino-uno';
    const isS3Box = boardId === 'esp32-s3-box';
    const nav = navigator as NavigatorWithSerial;
    if (!nav.serial) {
      this.onLog(
        `[warn] Chrome/Edge WebSerial API unavailable in this browser. Use Virtual ${
          isArduino ? 'Arduino Uno' : isS3Box ? 'S3-BOX' : 'ESP32'
        } mode.`,
      );
      return false;
    }

    try {
      this.onLog(
        isArduino
          ? '[serial] Requesting Arduino Uno R3 USB port (ATmega16U2 / CH340 @ 115200 baud)...'
          : isS3Box
            ? '[serial] Requesting ESP32-S3-BOX USB-C Serial/JTAG port @ 115200 baud (requires MicroPython ESP32-S3 firmware)...'
            : '[serial] Requesting USB UART port (CP2102 / CH340 @ 115200 baud)...',
      );
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 115200 });
      this.port = port;

      if (port.writable) {
        this.writer = port.writable.getWriter();
      }
      this.mode = 'webserial';
      this.onStateChange('webserial');
      this.onLog(
        isArduino
          ? '[ok] Physical Arduino Uno R3 Serial Monitor connected at 115200 baud over WebSerial!'
          : isS3Box
            ? '[ok] Physical ESP32-S3-BOX USB-C connected at 115200 baud over WebSerial!'
            : '[ok] Physical ESP32 DevKit V1 connected at 115200 baud over HTTPS WebSerial!',
      );
      void this.startReadLoop();
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.onLog(`[error] WebSerial connection cancelled or failed: ${message}`);
      return false;
    }
  }

  public connectSimulated(boardId: BoardId = this.boardId) {
    this.boardId = boardId;
    this.mode = 'simulated';
    this.onStateChange('simulated');
    if (boardId === 'arduino-uno') {
      this.onLog('[sim] Connected to Virtual Arduino Uno R3 (ATmega328P @ 16 MHz, 115200 baud).');
      this.onLog('Optiboot v8.0 ready · Wire I2C(A4/A5) · Hardware PWM(~3,~5,~6,~9,~10,~11)');
    } else if (boardId === 'esp32-s3-box') {
      this.onLog('[sim] Connected to Virtual ESP32-S3-BOX (Native USB-C JTAG @ 115200 baud).');
      this.onLog('MicroPython v1.24.0; ESP32-S3-BOX with ESP32S3 (16MB Flash, 8MB Octal PSRAM)');
      this.onLog('Built-in 2.4" ILI9342C SPI LCD (320x240) · Pmod1/Pmod2 Ready');
      this.onLog('>>> ');
    } else {
      this.onLog('[sim] Connected to Virtual ESP32 DevKit V1 (CP2102 @ 115200 baud).');
      this.onLog('MicroPython v1.23.0 on 2026-01-15; Generic ESP32 module with ESP32');
      this.onLog('>>> ');
    }
  }

  public async disconnect() {
    this.readLoopActive = false;
    try {
      if (this.reader) {
        await this.reader.cancel();
        this.reader.releaseLock();
        this.reader = null;
      }
      if (this.writer) {
        this.writer.releaseLock();
        this.writer = null;
      }
      if (this.port) {
        await this.port.close();
        this.port = null;
      }
    } catch {
      // Ignore disconnect errors on already-closed USB handle
    }
    this.mode = 'disconnected';
    this.onStateChange('disconnected');
    this.onLog('[serial] Disconnected.');
  }

  private async startReadLoop() {
    if (!this.port?.readable) return;
    this.readLoopActive = true;
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      this.reader = this.port.readable.getReader();
      while (this.readLoopActive) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) {
          const text = decoder.decode(value, { stream: true });
          this.rxRaw = (this.rxRaw + text).slice(-16384);
          buffer += text;
          const parts = buffer.split(/\r?\n/);
          buffer = parts.pop() ?? '';
          for (const line of parts) {
            if (line.trim().length > 0) {
              this.onLog(line);
            }
          }
        }
      }
    } catch (err) {
      if (this.readLoopActive) {
        const msg = err instanceof Error ? err.message : String(err);
        this.onLog(`[serial] Read stream closed: ${msg}`);
      }
    }
  }

  private async waitForRx(needle: string, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (this.rxRaw.includes(needle)) return true;
      await this.delay(20);
    }
    return this.rxRaw.includes(needle);
  }

  private async writeChunked(text: string) {
    const encoder = new TextEncoder();
    const bytes = encoder.encode(text);
    // Keep USB-CDC writes <= 64 bytes so ESP32-S3 native USB-Serial-JTAG FIFO never overflows
    for (let i = 0; i < bytes.length; i += 64) {
      await this.writeBytes(bytes.subarray(i, i + 64));
      await this.delay(6);
    }
  }

  private async execRawRepl(pythonCmd: string, timeoutMs = 2500): Promise<string | null> {
    this.rxRaw = '';
    await this.writeChunked(pythonCmd);
    await this.writeBytes(new Uint8Array([0x04])); // Ctrl-D execute in Raw REPL
    const ok = await this.waitForRx('\x04>', timeoutMs);
    if (!ok) return null;
    return this.rxRaw;
  }

  private async writeBytes(bytes: Uint8Array) {
    if (this.writer) {
      await this.writer.write(bytes);
    }
  }

  private async writeString(text: string) {
    const encoder = new TextEncoder();
    await this.writeBytes(encoder.encode(text));
  }

  private delay(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Flashes firmware onto the active board:
   *  - ESP32: MicroPython Raw REPL (`main.py`)
   *  - Arduino Uno R3: Simulated `avr-gcc` + `avrdude` STK500 upload in Virtual mode,
   *    or Serial Monitor verification + `.ino` export guidance on physical USB.
   */
  public async flashFirmware(code: string, boardId: BoardId = this.boardId): Promise<boolean> {
    this.boardId = boardId;

    if (boardId === 'arduino-uno') {
      if (this.mode === 'disconnected') {
        this.onLog('[warn] Connect USB Arduino Serial Monitor or enable Virtual Arduino mode first.');
        return false;
      }

      if (this.mode === 'simulated') {
        this.onLog('[avr-gcc] Compiling sketch.ino for arduino:avr:uno (ATmega328P @ 16 MHz)...');
        await this.delay(260);
        const estFlash = Math.min(30720, 4820 + Math.round(code.length * 1.45));
        const pct = Math.round((estFlash / 32256) * 100);
        this.onLog(`[avr-gcc] Sketch uses ${estFlash} bytes (${pct}%) of program storage space (max 32256 bytes).`);
        this.onLog('[avrdude] Syncing STK500v1 Optiboot bootloader @ 115200 baud...');
        await this.delay(320);
        this.onLog('[flash] OK: sketch.ino uploaded & verified on Virtual Arduino Uno R3!');
        await this.delay(180);
        this.onLog('[Arduino Uno R3] Serial.begin(115200) · Wire I2C(A4/A5) initialized · Runtime active.');
        return true;
      }

      // Physical Arduino Uno R3 over WebSerial: monitor is active, AVR C++ requires compilation via Arduino IDE/CLI
      this.onLog('[info] Physical Arduino Uno R3 Serial Monitor is live at 115200 baud.');
      this.onLog('[info] AVR C++ sketches require local avr-gcc compilation: click Download (sketch.ino) and flash via Arduino IDE or `arduino-cli upload --fqbn arduino:avr:uno`.');
      return true;
    }

    // ESP32 DevKit V1 & ESP32-S3-BOX MicroPython Raw REPL
    const boardLabel = boardId === 'esp32-s3-box' ? 'ESP32-S3-BOX' : 'ESP32';
    if (this.mode === 'disconnected') {
      this.onLog(`[warn] Connect physical ${boardLabel} or enable Virtual ${boardLabel} mode before flashing.`);
      return false;
    }

    if (this.mode === 'simulated') {
      this.onLog('[repl] Sending Ctrl-C → Ctrl-A (Entering MicroPython Raw REPL)...');
      await this.delay(220);
      this.onLog('raw REPL; CTRL-B to exit');
      const chunks = Math.max(1, Math.ceil(code.length / 256));
      this.onLog(`[flash] Writing main.py (${code.length} bytes across ${chunks} chunks)...`);
      await this.delay(350);
      this.onLog(`[flash] OK: main.py written to ${boardLabel} SPI Flash.`);
      this.onLog('[repl] Sending Ctrl-B → Ctrl-D (Soft Reboot & Run main.py)...');
      await this.delay(260);
      this.onLog('MPY: soft reboot');
      if (boardId === 'esp32-s3-box') {
        this.onLog('[S3-BOX Studio] Booting ESP32-S3-BOX Hardware Runtime...');
        this.onLog('[S3-BOX Studio] Built-in 2.4" ILI9342C SPI LCD (GPIO 4/5/6/7/45/47/48) active · Pmod peripherals synced.');
      } else {
        this.onLog('[ESP32 Studio] Booting Hardware Runtime...');
        this.onLog('[ESP32 Studio] OLED 128x64 I2C(0x3C) initialized · Buzzer PWM active · LED ready.');
      }
      return true;
    }

    try {
      this.onLog(`[repl] Handshaking with MicroPython REPL on ${boardLabel}...`);
      let enteredRawRepl = false;
      for (let attempt = 0; attempt < 2 && !enteredRawRepl; attempt += 1) {
        this.rxRaw = '';
        await this.writeBytes(new Uint8Array([0x03, 0x03])); // Ctrl-C x2 to interrupt running script
        await this.delay(220);
        await this.writeBytes(new Uint8Array([0x01])); // Ctrl-A to enter Raw REPL
        enteredRawRepl = await this.waitForRx('raw REPL', 1200);
        if (enteredRawRepl) {
          await this.waitForRx('>', 400);
        }
      }

      if (!enteredRawRepl) {
        this.onLog(`[error] No MicroPython REPL detected on ${boardLabel}!`);
        if (boardId === 'esp32-s3-box') {
          this.onLog('[hint] Stock ESP32-S3-BOX ships with Espressif ESP-IDF firmware (not MicroPython). Flash MicroPython ESP32-S3 (.bin) once via https://micropython.org/download/ESP32_GENERIC_S3/ (or esptool), press RESET, then reconnect and click Flash.');
        } else {
          this.onLog('[hint] Ensure MicroPython is installed on the board, close other serial monitors (Arduino IDE / Thonny), press RESET, and try again.');
        }
        return false;
      }

      this.onLog('[repl] Raw REPL verified! Writing main.py in verified chunks...');
      const openResp = await this.execRawRepl('import binascii, os\nf = open("main.py", "wb")\n');
      if (!openResp || !openResp.includes('OK')) {
        this.onLog('[error] Failed to open main.py on board filesystem.');
        await this.writeBytes(new Uint8Array([0x02]));
        return false;
      }

      const utf8Bytes = new TextEncoder().encode(code);
      let binary = '';
      for (let i = 0; i < utf8Bytes.length; i += 1) {
        binary += String.fromCharCode(utf8Bytes[i]);
      }
      const base64 = btoa(binary);
      const chunkSize = 256;
      const totalChunks = Math.ceil(base64.length / chunkSize);

      for (let i = 0, idx = 1; i < base64.length; i += chunkSize, idx += 1) {
        const chunk = base64.slice(i, i + chunkSize);
        const resp = await this.execRawRepl(`f.write(binascii.a2b_base64("${chunk}"))\n`);
        if (!resp || !resp.includes('OK') || resp.includes('Traceback')) {
          this.onLog(`[error] Write failed on chunk ${idx}/${totalChunks}.`);
          await this.writeBytes(new Uint8Array([0x02]));
          return false;
        }
      }

      const closeResp = await this.execRawRepl('f.close()\nprint("FLASH_VERIFIED:", os.stat("main.py")[6])\n');
      const verifiedMatch = closeResp?.match(/FLASH_VERIFIED:\s*(\d+)/);
      if (!verifiedMatch) {
        this.onLog('[error] Could not verify main.py size on SPI flash.');
        await this.writeBytes(new Uint8Array([0x02]));
        return false;
      }

      this.onLog(`[ok] Verified main.py (${verifiedMatch[1]} bytes) written to ${boardLabel} flash!`);
      this.onLog('[repl] Exiting Raw REPL (Ctrl-B) and soft-rebooting (Ctrl-D) to run main.py...');
      await this.writeBytes(new Uint8Array([0x02])); // Ctrl-B normal REPL
      await this.delay(150);
      await this.writeBytes(new Uint8Array([0x04])); // Ctrl-D soft reboot -> executes main.py
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.onLog(`[error] Flash failed: ${msg}`);
      return false;
    }
  }

  public async flashMainPy(code: string): Promise<boolean> {
    return this.flashFirmware(code, this.boardId);
  }

  public async sendSoftReset() {
    if (this.boardId === 'arduino-uno') {
      if (this.mode === 'simulated') {
        this.onLog('[Arduino Uno R3] Hardware RESET pulse → restarting setup() & loop()');
        return;
      }
      if (this.mode === 'webserial') {
        await this.writeString('\n');
        this.onLog('[serial] Sent newline sync to Arduino Serial Monitor.');
      }
      return;
    }

    if (this.mode === 'simulated') {
      this.onLog('MPY: soft reboot');
      this.onLog('[ESP32 Studio] Restarted main.py');
      return;
    }
    if (this.mode === 'webserial') {
      await this.writeBytes(new Uint8Array([0x03, 0x04]));
      this.onLog('[repl] Sent Ctrl-C + Ctrl-D soft reset.');
    }
  }
}
