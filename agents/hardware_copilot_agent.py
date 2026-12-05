"""
Hardware Boarding Copilot — Google Cloud Vertex AI Managed Agent (ADK) Definition.

Deployable to Vertex AI Agent Engine (`vertexai.agent_engines.create(...)`) so Gemini Copilot
runs inside Google Cloud's Managed Agent Runtime with persistent sessions, native tool execution,
and hardware skill specifications synced from Google Cloud Agent Registry.

Usage:
    pip install google-adk google-cloud-aiplatform
    GOOGLE_CLOUD_PROJECT=academic-no-cheat GOOGLE_CLOUD_LOCATION=us-central1 \
      python agents/hardware_copilot_agent.py
"""

from __future__ import annotations

import ast
import os
import re
from typing import Any


ESP32_INPUT_ONLY_PINS = {34, 35, 36, 39}
ESP32_RESERVED_UART0 = {1, 3}
ESP32_STRAPPING_PINS = {0, 2, 5, 12, 15}
UNO_HARDWARE_PWM_PINS = {"D3", "D5", "D6", "D9", "D10", "D11"}
S3_BOX_RESERVED_PINS = {4, 5, 6, 7, 22, 43, 44, 45, 47, 48}


def validate_board_pin(board_id: str, pin_id: str, capability: str = "PWM") -> dict[str, Any]:
    """Validates whether assigning a peripheral with `capability` to `pin_id` on `board_id` is electrically safe."""
    pin_upper = pin_id.strip().upper()
    digits = re.sub(r"\D", "", pin_upper)
    pin_num = int(digits) if digits else -1

    if board_id == "esp32":
        if pin_num in ESP32_RESERVED_UART0:
            return {"valid": False, "severity": "error", "reason": f"GPIO{pin_num} is reserved for USB UART0 REPL."}
        if pin_num in ESP32_INPUT_ONLY_PINS and capability.upper() != "ADC1":
            return {"valid": False, "severity": "error", "reason": f"GPIO{pin_num} is input-only on ESP32; cannot drive {capability}."}
        if pin_num in ESP32_STRAPPING_PINS:
            return {"valid": True, "severity": "warning", "reason": f"GPIO{pin_num} is a boot strapping pin; prefer safe GPIO13/14/18/19/23/25/26/27."}
        return {"valid": True, "severity": "ok", "reason": f"GPIO{pin_num} is electrically safe for {capability} on ESP32 DevKit V1."}

    if board_id == "arduino-uno":
        if pin_upper in {"D0", "D1"}:
            return {"valid": False, "severity": "error", "reason": f"{pin_upper} is reserved for ATmega328P UART0 serial."}
        if capability.upper() == "PWM" and pin_upper not in UNO_HARDWARE_PWM_PINS:
            return {"valid": False, "severity": "error", "reason": f"{pin_upper} lacks hardware PWM (~) on Arduino Uno R3. Use one of {sorted(UNO_HARDWARE_PWM_PINS)}."}
        return {"valid": True, "severity": "ok", "reason": f"{pin_upper} is valid for {capability} on Arduino Uno R3."}

    if board_id == "esp32-s3-box":
        if pin_num in S3_BOX_RESERVED_PINS:
            return {"valid": False, "severity": "error", "reason": f"GPIO{pin_num} is reserved for ESP32-S3-BOX internal LCD/UART0 or unavailable."}
        return {"valid": True, "severity": "ok", "reason": f"GPIO{pin_num} is safe on ESP32-S3-BOX Pmod expansion."}

    return {"valid": True, "severity": "ok", "reason": f"Pin {pin_upper} accepted."}


def audit_micropython_firmware(code: str, board_id: str = "esp32") -> dict[str, Any]:
    """Parses MicroPython code via Python's AST without executing it to verify syntax, security, and pin safety."""
    findings: list[dict[str, Any]] = []
    try:
        tree = ast.parse(code)
    except SyntaxError as exc:
        return {
            "verdict": "blocked",
            "syntaxValid": False,
            "findings": [{"severity": "error", "category": "syntax", "line": exc.lineno or 1, "message": str(exc.msg)}],
        }

    banned_calls = {"eval", "exec", "compile", "__import__"}
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in banned_calls:
            findings.append({
                "severity": "error",
                "category": "security",
                "line": getattr(node, "lineno", 1),
                "message": f"Blocked dynamic code execution call `{node.func.id}()` in hardware firmware.",
            })

    if board_id == "esp32" and re.search(r"PWM\s*\(\s*Pin\s*\(\s*(34|35|36|39)\b", code):
        findings.append({
            "severity": "error",
            "category": "electrical",
            "line": 1,
            "message": "Detected PWM output on ESP32 input-only pin (GPIO34/35/36/39).",
        })

    has_err = any(f["severity"] == "error" for f in findings)
    return {
        "verdict": "blocked" if has_err else "pass",
        "syntaxValid": True,
        "findings": findings,
    }


def build_adk_agent():
    """Constructs the Google ADK LlmAgent wired to Gemini 4 Neon and hardware verification tools."""
    from google.adk.agents import LlmAgent  # type: ignore

    return LlmAgent(
        name="hardware_boarding_copilot",
        model=os.environ.get("GEMINI_CHAT_MODEL", "gemini-4-neon"),
        description="3D multi-board hardware architect, spatial wire optimizer, and firmware security auditor.",
        instruction=(
            "You are Hardware Boarding Copilot running on Google Cloud Managed Agent Runtime. "
            "Validate GPIO pin assignments with `validate_board_pin`, audit MicroPython firmware with "
            "`audit_micropython_firmware`, and return strict JSON with `reply`, `operations`, "
            "`lightShowPattern`, `songConfig`, and optional `updatedCode`."
        ),
        tools=[validate_board_pin, audit_micropython_firmware],
    )


if __name__ == "__main__":
    print(
        "Hardware Boarding Copilot Managed Agent definition ready. "
        "Deploy via Vertex AI Agent Engine (`vertexai.agent_engines.create(agent_engine=app, ...)`) "
        "and set VERTEX_AGENT_ENGINE_RESOURCE on Cloud Run."
    )
