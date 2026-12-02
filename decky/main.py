# DeckTune's backend. It runs as root (plugin.json "flags": ["root"]) and:
#   - says which Steam Deck this is;
#   - keeps the plugin's settings;
#   - sets the TDP and GPU clock directly in the kernel's power controls, the way SimpleDeckyTDP
#     does. For a short while after it applies them, Steam (which loads its own per-game profile as
#     a game starts) can write over the TDP, so a loop puts it back. After that, a different TDP
#     means the player changed it, so DeckTune lets go and tells the frontend;
#   - writes the frontend's diagnostics to the plugin log (~/homebrew/logs/DeckTune/).
import asyncio
import glob
import json
import os
import time

import decky

DMI_PRODUCT = "/sys/class/dmi/id/product_name"
# Valve's board names: Jupiter is the LCD model, Galileo the OLED.
MODELS = {"Jupiter": "lcd", "Galileo": "oled"}

HWMON = "/sys/class/hwmon"
DRM = "/sys/class/drm"
TDP_RANGE = (3, 15)  # watts, Steam's own slider range
GPU_RANGE = (200, 1600)  # MHz, the Deck's GPU (SimpleDeckyTDP uses the same)
ENFORCE_SECONDS = 3
# How long after applying a TDP an outside change is taken to be Steam's, and undone. Later
# changes are the player's own, and DeckTune stops holding.
GRACE_SECONDS = 20


def settings_path() -> str:
    return os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "settings.json")


def power_cap_paths() -> list:
    """power1_cap (sustained) and power2_cap (boost) of the APU's amdgpu hwmon, in microwatts."""
    paths = []
    for hwmon in sorted(glob.glob(os.path.join(HWMON, "hwmon*"))):
        try:
            with open(os.path.join(hwmon, "name"), encoding="utf-8") as f:
                name = f.read().strip()
        except OSError:
            continue
        if name == "amdgpu":
            paths += sorted(glob.glob(os.path.join(hwmon, "power*_cap")))
    return paths


def gpu_paths():
    level = sorted(glob.glob(os.path.join(DRM, "card?", "device", "power_dpm_force_performance_level")))
    clock = sorted(glob.glob(os.path.join(DRM, "card?", "device", "pp_od_clk_voltage")))
    return (level[0] if level else None, clock[0] if clock else None)


def read(path):
    try:
        with open(path, encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return None


def write(path, value) -> bool:
    try:
        with open(path, "w", encoding="utf-8") as f:
            f.write(str(value))
        return True
    except OSError as e:
        decky.logger.error(f"write {value!r} to {path}: {e}")
        return False


def clamp(v, lo, hi):
    return max(lo, min(hi, int(round(v))))


class Plugin:
    target = None  # {"tdp": watts or 0, "gpu": MHz or 0} while a preset is held
    original_caps = None  # what the caps were before DeckTune changed them
    held_since = 0.0  # time.monotonic() of the last set_power
    enforce_task = None

    # ── device and settings ──

    async def get_device(self) -> dict:
        product = read(DMI_PRODUCT) or ""
        return {"model": MODELS.get(product), "product": product}

    async def get_settings(self) -> dict:
        try:
            with open(settings_path(), encoding="utf-8") as f:
                data = json.load(f)
            return data if isinstance(data, dict) else {}
        except (OSError, ValueError):
            return {}

    async def set_settings(self, settings: dict) -> bool:
        path = settings_path()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(settings, f)
        os.replace(tmp, path)
        return True

    async def log(self, message: str):
        decky.logger.info(f"[frontend] {message}")

    # ── TDP and GPU clock ──

    def _apply_target(self) -> dict:
        result = {"tdp": None, "gpu": None, "errors": []}
        if self.target is None:
            return result
        tdp, gpu = self.target["tdp"], self.target["gpu"]
        caps = power_cap_paths()
        if tdp:
            if not caps:
                result["errors"].append("no TDP control found")
            else:
                if self.original_caps is None:
                    self.original_caps = {p: read(p) for p in caps}
                ok = all([write(p, tdp * 1_000_000) for p in caps])
                result["tdp"] = tdp if ok else None
                if not ok:
                    result["errors"].append("couldn't write the TDP")
        level, clock = gpu_paths()
        if gpu:
            if not (level and clock):
                result["errors"].append("no GPU clock control found")
            else:
                ok = write(level, "manual") and write(clock, f"s 0 {gpu}") and write(clock, f"s 1 {gpu}") and write(clock, "c")
                result["gpu"] = gpu if ok else None
                if not ok:
                    result["errors"].append("couldn't set the GPU clock")
        elif level and read(level) == "manual":
            write(level, "auto")
        return result

    async def set_power(self, tdp: float, gpu: float) -> dict:
        """Hold a TDP (watts, 0 = leave alone) and a fixed GPU clock (MHz, 0 = automatic)."""
        self.target = {
            "tdp": clamp(tdp, *TDP_RANGE) if tdp and tdp > 0 else 0,
            "gpu": clamp(gpu, *GPU_RANGE) if gpu and gpu > 0 else 0,
        }
        self.held_since = time.monotonic()
        result = self._apply_target()
        decky.logger.info(f"set_power {self.target}: {result}")
        return result

    async def clear_power(self) -> bool:
        """Stop holding a preset: caps back to what they were, GPU clock back to automatic."""
        self.target = None
        if self.original_caps:
            for path, value in self.original_caps.items():
                if value:
                    write(path, value)
        self.original_caps = None
        level, _ = gpu_paths()
        if level and read(level) == "manual":
            write(level, "auto")
        decky.logger.info("clear_power")
        return True

    async def get_power(self) -> dict:
        caps = power_cap_paths()
        level, _ = gpu_paths()
        watts = [round(int(v) / 1_000_000, 1) for v in (read(p) for p in caps) if v and v.isdigit()]
        return {"caps": watts, "gpuLevel": read(level) if level else None, "target": self.target}

    async def release(self, watts) -> None:
        """Someone else set the TDP: keep their value, stop holding, and tell the frontend."""
        self.target = None
        self.original_caps = None  # their TDP stays; nothing to put back later
        decky.logger.info(f"TDP changed to {watts} W outside DeckTune; no longer holding it")
        await decky.emit("power_released", watts)

    async def check_hold(self) -> None:
        if not self.target or not self.target["tdp"]:
            return
        want = str(self.target["tdp"] * 1_000_000)
        values = [read(p) for p in power_cap_paths()]
        if all(v == want for v in values):
            return
        if time.monotonic() - self.held_since < GRACE_SECONDS:
            decky.logger.info("TDP changed just after DeckTune set it (Steam loading its profile?); putting it back")
            self._apply_target()
            return
        changed = next((v for v in values if v != want and v and v.isdigit()), None)
        await self.release(round(int(changed) / 1_000_000, 1) if changed else None)

    async def _enforce(self):
        while True:
            await asyncio.sleep(ENFORCE_SECONDS)
            try:
                await self.check_hold()
            except Exception as e:  # keep the loop alive whatever happens
                decky.logger.error(f"check_hold: {e}")

    async def _main(self):
        self.enforce_task = asyncio.get_event_loop().create_task(self._enforce())
        decky.logger.info(f"DeckTune loaded; TDP controls: {power_cap_paths()}, GPU: {gpu_paths()}")

    async def _unload(self):
        if self.enforce_task:
            self.enforce_task.cancel()
        await self.clear_power()
