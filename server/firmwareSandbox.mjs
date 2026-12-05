import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const SANDBOX_TIMEOUT_MS = 3000;
const SANDBOX_MAX_BUFFER = 256 * 1024;
const MAX_CODE_BYTES = 128 * 1024;

// Pure-Python non-executing AST & security auditor executed inside `python3 -I -B`
const PYTHON_AST_AUDIT_SCRIPT = `
import ast, json, re, sys

board_id = sys.argv[1]
source_path = sys.argv[2]
with open(source_path, "r", encoding="utf-8", errors="replace") as f:
    code = f.read()

findings = []
syntax_valid = True

try:
    tree = ast.parse(code, filename="main.py")
except SyntaxError as exc:
    syntax_valid = False
    findings.append({
        "severity": "error",
        "category": "syntax",
        "line": exc.lineno or 1,
        "rule": "micropython-syntax",
        "message": f"SyntaxError: {exc.msg}",
    })
    tree = None

BANNED_CALLS = {"eval", "exec", "compile", "__import__"}
DANGEROUS_MODULES = {"webrepl", "socket", "usocket", "urequests", "requests", "subprocess"}
DANGEROUS_ATTRS = {"remove", "rmdir", "unlink", "format", "system"}

if tree is not None:
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                mod = alias.name.split(".")[0]
                if mod in DANGEROUS_MODULES:
                    findings.append({
                        "severity": "warning",
                        "category": "security",
                        "line": getattr(node, "lineno", 1),
                        "rule": "network-or-shell-import",
                        "message": f"Module '{mod}' can expose network/REPL interfaces; verify before flashing untrusted firmware.",
                    })
        elif isinstance(node, ast.ImportFrom):
            mod = (node.module or "").split(".")[0]
            if mod in DANGEROUS_MODULES:
                findings.append({
                    "severity": "warning",
                    "category": "security",
                    "line": getattr(node, "lineno", 1),
                    "rule": "network-or-shell-import",
                    "message": f"Import from '{mod}' detected; audit network/REPL endpoints before flashing.",
                })
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id in BANNED_CALLS:
                findings.append({
                    "severity": "error",
                    "category": "security",
                    "line": getattr(node, "lineno", 1),
                    "rule": "no-dynamic-exec",
                    "message": f"Blocked unsafe dynamic execution call '{node.func.id}()' in hardware firmware.",
                })
            elif isinstance(node.func, ast.Attribute) and node.func.attr in DANGEROUS_ATTRS:
                if isinstance(node.func.value, ast.Name) and node.func.value.id in {"os", "uos"}:
                    findings.append({
                        "severity": "error",
                        "category": "security",
                        "line": getattr(node, "lineno", 1),
                        "rule": "no-destructive-fs",
                        "message": f"Blocked destructive filesystem call '{node.func.value.id}.{node.func.attr}()'.",
                    })

lines = code.splitlines()
for idx, line in enumerate(lines, start=1):
    stripped = line.split("#", 1)[0]
    if re.search(r"AIzaSy[0-9A-Za-z_\\-]{20,}|ghp_[0-9A-Za-z]{20,}|sk-[0-9A-Za-z]{20,}", stripped):
        findings.append({
            "severity": "error",
            "category": "secrets",
            "line": idx,
            "rule": "no-hardcoded-secrets",
            "message": "Detected hardcoded API key or access token inside firmware source.",
        })
    if board_id == "esp32":
        m_out = re.search(r"(?:PWM\\s*\\(\\s*)?Pin\\s*\\(\\s*(34|35|36|39)\\b([^\\)]*)", stripped)
        if m_out and ("PWM" in stripped or "Pin.OUT" in stripped):
            findings.append({
                "severity": "error",
                "category": "electrical",
                "line": idx,
                "rule": "esp32-input-only-pin",
                "message": f"GPIO{m_out.group(1)} is input-only on ESP32-WROOM-32 and cannot drive PWM or Pin.OUT.",
            })
        m_uart = re.search(r"Pin\\s*\\(\\s*(1|3)\\b", stripped)
        if m_uart:
            findings.append({
                "severity": "warning",
                "category": "electrical",
                "line": idx,
                "rule": "esp32-uart0-reserved",
                "message": f"GPIO{m_uart.group(1)} is reserved for USB-UART0 WebSerial REPL.",
            })
    elif board_id == "esp32-s3-box":
        m_s3 = re.search(r"Pin\\s*\\(\\s*(22|43|44)\\b", stripped)
        if m_s3:
            findings.append({
                "severity": "error",
                "category": "electrical",
                "line": idx,
                "rule": "s3box-reserved-pin",
                "message": f"GPIO{m_s3.group(1)} is unavailable or reserved for UART0 on ESP32-S3-BOX.",
            })

print(json.dumps({
    "syntaxValid": syntax_valid,
    "lineCount": len(lines),
    "findings": findings,
}))
`;

// Isolated Node subprocess auditor (used for Arduino C++ and as container fallback if python3 is absent)
const NODE_ISOLATED_AUDIT_SCRIPT = `
const fs = require('node:fs');
const [boardId, language, sourcePath] = process.argv.slice(1);
const code = fs.readFileSync(sourcePath, 'utf8');
const lines = code.split(/\\r?\\n/);
const findings = [];
let syntaxValid = true;

// Strip comments for structural & electrical checks
const stripComments = (src, isCpp) => {
  if (isCpp) {
    return src.replace(/\\/\\*[\\s\\S]*?\\*\\//g, (m) => m.replace(/[^\\n]/g, ' '))
              .replace(/\\/\\/[^\\n]*/g, '');
  }
  return src.replace(/#[^\\n]*/g, '');
};

const isCpp = language === 'arduino-cpp';
const clean = stripComments(code, isCpp);
const cleanLines = clean.split(/\\r?\\n/);

// 1. Balanced delimiter / structural build check
const stack = [];
const pairs = { '{': '}', '(': ')', '[': ']' };
const closers = new Set(['}', ')', ']']);
let inStr = null;
for (let li = 0; li < cleanLines.length; li++) {
  const ln = cleanLines[li];
  for (let ci = 0; ci < ln.length; ci++) {
    const ch = ln[ci];
    if (inStr) {
      if (ch === '\\\\') { ci++; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = ch; continue; }
    if (pairs[ch]) stack.push({ ch, line: li + 1 });
    else if (closers.has(ch)) {
      const top = stack.pop();
      if (!top || pairs[top.ch] !== ch) {
        syntaxValid = false;
        findings.push({
          severity: 'error',
          category: 'syntax',
          line: li + 1,
          rule: 'unbalanced-delimiter',
          message: 'Unmatched closing delimiter "' + ch + '" detected during sandbox build check.',
        });
        break;
      }
    }
  }
}
if (stack.length > 0 && syntaxValid) {
  syntaxValid = false;
  findings.push({
    severity: 'error',
    category: 'syntax',
    line: stack[stack.length - 1].line,
    rule: 'unclosed-delimiter',
    message: 'Unclosed delimiter "' + stack[stack.length - 1].ch + '" detected during sandbox build check.',
  });
}

if (isCpp) {
  if (!/\\bvoid\\s+setup\\s*\\(/.test(clean) || !/\\bvoid\\s+loop\\s*\\(/.test(clean)) {
    syntaxValid = false;
    findings.push({
      severity: 'error',
      category: 'syntax',
      line: 1,
      rule: 'arduino-entry-points',
      message: 'Arduino sketch must define both void setup() and void loop().',
    });
  }
}

// 2. Security, secrets & board-specific electrical rules
for (let i = 0; i < cleanLines.length; i++) {
  const ln = cleanLines[i];
  const lineNo = i + 1;

  if (/AIzaSy[0-9A-Za-z_\\-]{20,}|ghp_[0-9A-Za-z]{20,}|sk-[0-9A-Za-z]{20,}/.test(ln)) {
    findings.push({
      severity: 'error',
      category: 'secrets',
      line: lineNo,
      rule: 'no-hardcoded-secrets',
      message: 'Detected hardcoded API key or token inside firmware source.',
    });
  }

  if (isCpp) {
    const unsafeC = ln.match(/\\b(gets|strcpy|sprintf|system|popen)\\s*\\(/);
    if (unsafeC) {
      findings.push({
        severity: 'error',
        category: 'security',
        line: lineNo,
        rule: 'unsafe-c-call',
        message: 'Blocked unsafe C/C++ call "' + unsafeC[1] + '()"; use bounded alternatives.',
      });
    }
    if (boardId === 'arduino-uno') {
      const pwmBad = ln.match(/\\banalogWrite\\s*\\(\\s*(?:D)?(2|4|7|8|12|13)\\b/);
      if (pwmBad) {
        findings.push({
          severity: 'error',
          category: 'electrical',
          line: lineNo,
          rule: 'uno-non-pwm-pin',
          message: 'Pin D' + pwmBad[1] + ' lacks hardware PWM (~) on Arduino Uno R3. Use D3, D5, D6, D9, D10, or D11.',
        });
      }
      const uartBad = ln.match(/\\bpinMode\\s*\\(\\s*(?:D)?(0|1)\\b/);
      if (uartBad) {
        findings.push({
          severity: 'warning',
          category: 'electrical',
          line: lineNo,
          rule: 'uno-uart0-reserved',
          message: 'Pin D' + uartBad[1] + ' is reserved for ATmega328P USB-UART0 Serial.',
        });
      }
    }
  } else {
    const dynExec = ln.match(/\\b(eval|exec|compile|__import__)\\s*\\(/);
    if (dynExec) {
      findings.push({
        severity: 'error',
        category: 'security',
        line: lineNo,
        rule: 'no-dynamic-exec',
        message: 'Blocked unsafe dynamic execution call "' + dynExec[1] + '()" in hardware firmware.',
      });
    }
    if (/\\b(?:u?os)\\.(remove|rmdir|unlink|format|system)\\s*\\(/.test(ln)) {
      findings.push({
        severity: 'error',
        category: 'security',
        line: lineNo,
        rule: 'no-destructive-fs',
        message: 'Blocked destructive filesystem call in hardware firmware.',
      });
    }
    if (boardId === 'esp32') {
      const mOut = ln.match(/(?:PWM\\s*\\(\\s*)?Pin\\s*\\(\\s*(34|35|36|39)\\b/);
      if (mOut && (/PWM/.test(ln) || /Pin\\.OUT/.test(ln))) {
        findings.push({
          severity: 'error',
          category: 'electrical',
          line: lineNo,
          rule: 'esp32-input-only-pin',
          message: 'GPIO' + mOut[1] + ' is input-only on ESP32-WROOM-32 and cannot drive PWM or Pin.OUT.',
        });
      }
    } else if (boardId === 'esp32-s3-box') {
      const mS3 = ln.match(/Pin\\s*\\(\\s*(22|43|44)\\b/);
      if (mS3) {
        findings.push({
          severity: 'error',
          category: 'electrical',
          line: lineNo,
          rule: 's3box-reserved-pin',
          message: 'GPIO' + mS3[1] + ' is unavailable or reserved for UART0 on ESP32-S3-BOX.',
        });
      }
    }
  }
}

process.stdout.write(JSON.stringify({
  syntaxValid,
  lineCount: lines.length,
  findings,
}));
`;

/**
 * Audits & build-checks MicroPython (`main.py`) or Arduino C++ (`sketch.ino`) firmware
 * inside a short-lived, stripped-environment isolated child-process sandbox.
 * Never executes firmware code and never exposes host/GCP secrets to the sandbox process.
 */
export async function runFirmwareSandboxAudit({
  code = '',
  boardId = 'esp32',
  language = null,
}) {
  const startedAt = Date.now();
  const safeBoardId = ['esp32', 'arduino-uno', 'esp32-s3-box'].includes(boardId)
    ? boardId
    : 'esp32';
  const safeLang =
    language || (safeBoardId === 'arduino-uno' ? 'arduino-cpp' : 'micropython');
  const safeCode = String(code || '').slice(0, MAX_CODE_BYTES);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-sandbox-'));
  const ext = safeLang === 'arduino-cpp' ? 'sketch.ino' : 'main.py';
  const sourcePath = path.join(tmpDir, ext);

  const strippedEnv = {
    PATH: '/usr/local/bin:/usr/bin:/bin',
    PYTHONDONTWRITEBYTECODE: '1',
    NODE_NO_WARNINGS: '1',
  };

  try {
    fs.writeFileSync(sourcePath, safeCode, { encoding: 'utf8', mode: 0o600 });

    let rawResult = null;
    let engine = 'node-isolated-subprocess';

    // Prefer Python's isolated AST compiler (`python3 -I -B`) for MicroPython when installed
    if (safeLang === 'micropython') {
      try {
        const { stdout } = await execFileAsync(
          'python3',
          ['-I', '-B', '-c', PYTHON_AST_AUDIT_SCRIPT, safeBoardId, sourcePath],
          {
            cwd: tmpDir,
            env: strippedEnv,
            timeout: SANDBOX_TIMEOUT_MS,
            maxBuffer: SANDBOX_MAX_BUFFER,
          },
        );
        rawResult = JSON.parse(stdout.trim());
        engine = 'python3-isolated-ast';
      } catch {
        // Fall through cleanly to isolated Node subprocess auditor (e.g. Alpine image without python3)
      }
    }

    if (!rawResult) {
      const { stdout } = await execFileAsync(
        process.execPath,
        [
          '--disallow-code-generation-from-strings',
          '-e',
          NODE_ISOLATED_AUDIT_SCRIPT,
          safeBoardId,
          safeLang,
          sourcePath,
        ],
        {
          cwd: tmpDir,
          env: strippedEnv,
          timeout: SANDBOX_TIMEOUT_MS,
          maxBuffer: SANDBOX_MAX_BUFFER,
        },
      );
      rawResult = JSON.parse(stdout.trim());
      engine = 'node-isolated-subprocess';
    }

    const findings = Array.isArray(rawResult.findings) ? rawResult.findings : [];
    const errorCount = findings.filter((f) => f.severity === 'error').length;
    const warningCount = findings.filter((f) => f.severity === 'warning').length;
    const syntaxValid = Boolean(rawResult.syntaxValid);
    const verdict =
      !syntaxValid || errorCount > 0 ? 'blocked' : warningCount > 0 ? 'warn' : 'pass';

    return {
      verdict,
      syntaxValid,
      boardId: safeBoardId,
      language: safeLang,
      lineCount: Number(rawResult.lineCount || safeCode.split(/\r?\n/).length),
      errorCount,
      warningCount,
      checksRun: [
        safeLang === 'micropython' ? 'python-ast-syntax' : 'cpp-structure-build-check',
        'security-static-audit',
        'electrical-pin-safety',
        'secret-leak-scan',
      ],
      findings,
      sandbox: {
        isolatedProcess: true,
        envStripped: true,
        nonExecutingStaticAst: true,
        engine,
        timeoutMs: SANDBOX_TIMEOUT_MS,
        durationMs: Date.now() - startedAt,
      },
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error
    }
  }
}
