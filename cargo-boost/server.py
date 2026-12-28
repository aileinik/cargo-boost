# -*- coding: utf-8 -*-
"""Local server for cargo-boost: static files + Excel data from Yandex Disk."""

from __future__ import annotations

import json
import os
import threading
import time
import traceback
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1"
PORT = 8080
CONFIG_JS = ROOT / "config.js"
LOCAL_XLSX = ROOT / "cargo_database.xlsx"
CACHE_XLSX = ROOT / "_cache_yandex.xlsx"
USER_AGENT = "cargo-boost/1.0"


def read_config_value(name: str, default: str = "") -> str:
    if not CONFIG_JS.exists():
        return default
    text = CONFIG_JS.read_text(encoding="utf-8")
    marker = name + ":"
    for line in text.splitlines():
        stripped = line.strip().rstrip(",")
        if stripped.startswith(marker):
            value = stripped[len(marker) :].strip().strip('"').strip("'")
            return value
    return default


YANDEX_DISK_URL = read_config_value("YANDEX_DISK_URL", "")

_lock = threading.Lock()
_state = {
    "payload": None,
    "last_success_at": None,
    "last_source": None,
    "last_error": None,
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def yes(value) -> bool:
    return str(value or "").strip().lower() in {"да", "yes", "true", "1"}


def num(value, default=None):
    if value is None or value == "":
        return default
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(" ", "").replace(",", ".")
    try:
        return float(text)
    except ValueError:
        return default


def cell(row, index, default=None):
    if index >= len(row):
        return default
    return row[index]


def find_header_row(rows, first_header: str) -> int:
    for i, row in enumerate(rows):
        if row and str(row[0]).strip() == first_header:
            return i
    raise ValueError(f"Не найдена шапка таблицы: {first_header}")


def sheet_rows(wb, name: str):
    if name not in wb.sheetnames:
        raise ValueError(f"В файле нет листа «{name}»")
    ws = wb[name]
    return [tuple(row) for row in ws.iter_rows(values_only=True)]


def parse_workbook(data: bytes) -> dict:
    wb = load_workbook(BytesIO(data), data_only=True)

    city_rows = sheet_rows(wb, "Города")
    city_header = find_header_row(city_rows, "ID")
    cities = []
    for row in city_rows[city_header + 1 :]:
        if not cell(row, 0):
            continue
        cities.append(
            {
                "id": str(cell(row, 0)).strip(),
                "name": str(cell(row, 1)).strip(),
                "region": str(cell(row, 2) or "").strip(),
                "terminal": yes(cell(row, 3)),
                "pickup": yes(cell(row, 4)),
                "delivery": yes(cell(row, 5)),
                "pickupPrice": num(cell(row, 6), 0) or 0,
                "deliveryPrice": num(cell(row, 7), 0) or 0,
                "tempMode": yes(cell(row, 8)),
            }
        )

    mode_rows = sheet_rows(wb, "Режимы")
    mode_header = find_header_row(mode_rows, "Код")
    modes = []
    train_min_km = 450
    train_fast_min_km = 600
    temp_coef = 1.27
    for row in mode_rows[mode_header + 1 :]:
        code = str(cell(row, 0) or "").strip()
        if code in {"auto", "train", "train_fast"}:
            modes.append(
                {
                    "code": code,
                    "name": str(cell(row, 1)).strip(),
                    "tempCoef": num(cell(row, 5), 1.27) or 1.27,
                }
            )
            if cell(row, 5) is not None:
                temp_coef = num(cell(row, 5), temp_coef) or temp_coef
        label = str(cell(row, 0) or "")
        if label.startswith("Порог ЖД скоростной"):
            train_fast_min_km = num(cell(row, 1), train_fast_min_km) or train_fast_min_km
        elif label.startswith("Порог ЖД"):
            train_min_km = num(cell(row, 1), train_min_km) or train_min_km

    tariff_rows = sheet_rows(wb, "Тарифы")
    tariff_header = find_header_row(tariff_rows, "ID")
    tariffs = []
    for row in tariff_rows[tariff_header + 1 :]:
        if not cell(row, 0):
            continue
        tariffs.append(
            {
                "id": str(cell(row, 0)).strip(),
                "fromId": str(cell(row, 1)).strip(),
                "fromName": str(cell(row, 2)).strip(),
                "toId": str(cell(row, 3)).strip(),
                "toName": str(cell(row, 4)).strip(),
                "distanceKm": num(cell(row, 5), 0) or 0,
                "mode": str(cell(row, 6)).strip(),
                "modeName": str(cell(row, 7)).strip(),
                "days": int(num(cell(row, 8), 0) or 0),
                "minPrice": num(cell(row, 9), 0) or 0,
                "rateKg": num(cell(row, 10), 0) or 0,
                "rateM3": num(cell(row, 11), 0) or 0,
            }
        )

    grid_rows = sheet_rows(wb, "Сетки_скидок")
    weight_header = find_header_row(grid_rows, "Вес от, кг")
    weight_grid = []
    for row in grid_rows[weight_header + 1 :]:
        if num(cell(row, 0)) is None or str(cell(row, 0)).startswith("Сетка"):
            if weight_grid:
                break
            continue
        if num(cell(row, 2)) is None:
            break
        weight_grid.append(
            {
                "from": num(cell(row, 0), 0) or 0,
                "to": num(cell(row, 1), 0) or 0,
                "coef": num(cell(row, 2), 1) or 1,
            }
        )

    volume_header = find_header_row(grid_rows, "Объём от, м³")
    volume_grid = []
    for row in grid_rows[volume_header + 1 :]:
        if num(cell(row, 0)) is None:
            break
        volume_grid.append(
            {
                "from": num(cell(row, 0), 0) or 0,
                "to": num(cell(row, 1), 0) or 0,
                "coef": num(cell(row, 2), 1) or 1,
            }
        )

    over_rows = sheet_rows(wb, "Правила_негабарита")
    weight_rule_header = find_header_row(over_rows, "Вес места от, кг")
    weight_rules = []
    for row in over_rows[weight_rule_header + 1 :]:
        if num(cell(row, 0)) is None:
            break
        weight_rules.append({"from": num(cell(row, 0), 0) or 0, "pct": num(cell(row, 1), 0) or 0})

    size_rule_header = find_header_row(over_rows, "Сумма сторон от, м")
    size_rules = []
    for row in over_rows[size_rule_header + 1 :]:
        if num(cell(row, 0)) is None:
            break
        size_rules.append({"from": num(cell(row, 0), 0) or 0, "pct": num(cell(row, 1), 0) or 0})

    service_rows = sheet_rows(wb, "Цены_услуг")
    service_header = find_header_row(service_rows, "Код")
    services = {}
    for row in service_rows[service_header + 1 :]:
        code = str(cell(row, 0) or "").strip()
        if not code or code.startswith("Где"):
            break
        value = cell(row, 3)
        if isinstance(value, str) and value.startswith("="):
            value = temp_coef
        services[code] = {
            "code": code,
            "name": str(cell(row, 1) or "").strip(),
            "unit": str(cell(row, 2) or "").strip(),
            "value": num(value, 0) or 0,
            "min": num(cell(row, 4), 0) or 0,
            "rule": str(cell(row, 5) or "").strip(),
        }

    how_rows = sheet_rows(wb, "Как_считать")
    how_header = find_header_row(how_rows, "Шаг")
    how_to = []
    for row in how_rows[how_header + 1 :]:
        if not cell(row, 0):
            break
        how_to.append({"step": str(cell(row, 0)).strip(), "rule": str(cell(row, 1) or "").strip()})

    if not cities or not tariffs:
        raise ValueError("В файле нет городов или тарифов")

    return {
        "cities": cities,
        "modes": modes,
        "tariffs": tariffs,
        "weightGrid": weight_grid,
        "volumeGrid": volume_grid,
        "weightRules": weight_rules,
        "sizeRules": size_rules,
        "services": services,
        "howTo": how_to,
        "trainMinKm": train_min_km,
        "trainFastMinKm": train_fast_min_km,
        "tempCoef": services.get("temp_mode", {}).get("value") or temp_coef,
    }


def download_yandex(public_url: str) -> bytes:
    api = (
        "https://cloud-api.yandex.net/v1/disk/public/resources/download?public_key="
        + urllib.parse.quote(public_url, safe="")
    )
    req = urllib.request.Request(api, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=25) as resp:
        meta = json.loads(resp.read().decode("utf-8"))
    href = meta.get("href")
    if not href:
        raise RuntimeError("Не удалось получить файл с тарифами")
    file_req = urllib.request.Request(href, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(file_req, timeout=40) as resp:
        data = resp.read()
    if not data:
        raise RuntimeError("Получен пустой файл с тарифами")
    return data


def load_payload(force_remote: bool = True) -> dict:
    errors = []
    data = None
    source = None

    yandex_url = read_config_value("YANDEX_DISK_URL", YANDEX_DISK_URL)
    if force_remote and yandex_url:
        try:
            data = download_yandex(yandex_url)
            CACHE_XLSX.write_bytes(data)
            source = "yandex"
        except Exception as exc:
            errors.append("Не удалось загрузить свежие тарифы.")
            if CACHE_XLSX.exists():
                data = CACHE_XLSX.read_bytes()
                source = "cache"
                errors.append("Оставлены последние успешно загруженные данные.")

    if data is None and LOCAL_XLSX.exists():
        data = LOCAL_XLSX.read_bytes()
        source = "local"
        if errors:
            errors.append("Использована локальная копия тарифов.")

    if data is None:
        raise RuntimeError("Нет данных: свежие тарифы недоступны и локальный файл не найден.")

    parsed = parse_workbook(data)
    loaded_at = utc_now_iso()
    payload = {
        "ok": True,
        "source": source,
        "loadedAt": loaded_at,
        "yandexUrl": yandex_url,
        "warning": " ".join(errors) if errors else None,
        "data": parsed,
    }
    with _lock:
        if source in {"yandex", "local", "cache"}:
            _state["payload"] = payload
            _state["last_success_at"] = loaded_at
            _state["last_source"] = source
            _state["last_error"] = payload["warning"]
    return payload


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, format, *args):
        print("[%s] %s" % (self.log_date_time_string(), format % args))

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/workbook":
            try:
                payload = load_payload(force_remote=True)
                self._send_json(payload)
            except Exception as exc:
                with _lock:
                    cached = _state["payload"]
                    last_error = str(exc)
                    _state["last_error"] = last_error
                if cached:
                    fallback = dict(cached)
                    fallback["ok"] = True
                    fallback["warning"] = (
                        "Не удалось загрузить свежие данные. "
                        "Оставлены последние успешно загруженные тарифы."
                    )
                    fallback["stale"] = True
                    self._send_json(fallback)
                else:
                    self._send_json({"ok": False, "error": "Не удалось загрузить тарифы."}, status=503)
            return
        if parsed.path == "/api/health":
            self._send_json({"ok": True, "time": utc_now_iso()})
            return
        return super().do_GET()


def main():
    os.chdir(ROOT)
    try:
        load_payload(force_remote=True)
        print("Данные загружены:", _state["last_source"], _state["last_success_at"])
        if _state["last_error"]:
            print("Предупреждение:", _state["last_error"])
    except Exception:
        traceback.print_exc()
        print("Сервер запущен, но стартовая загрузка данных не удалась.")

    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"cargo-boost: http://{HOST}:{PORT}/")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nОстановка сервера")
        server.server_close()


if __name__ == "__main__":
    main()
