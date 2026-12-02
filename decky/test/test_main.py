# Runs main.py's backend against a stand-in for Decky's `decky` module and a fake sysfs tree.
import asyncio
import logging
import os
import sys
import tempfile
import types

here = os.path.dirname(os.path.abspath(__file__))
tmp = tempfile.mkdtemp()
decky = types.ModuleType("decky")
decky.DECKY_PLUGIN_SETTINGS_DIR = os.path.join(tmp, "settings")
decky.logger = logging.getLogger("decky")
emitted = []


async def emit(event, *args):
    emitted.append((event, *args))


decky.emit = emit
sys.modules["decky"] = decky
sys.path.insert(0, os.path.join(here, ".."))
import main  # noqa: E402

run = asyncio.run


def put(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write(text)


def get(path):
    with open(path) as f:
        return f.read()


p = main.Plugin()

# Settings
assert run(p.get_settings()) == {}, "no settings file yet"
assert run(p.set_settings({"auto": True, "applied": {"10": "Optimal"}})) is True
assert run(p.get_settings()) == {"auto": True, "applied": {"10": "Optimal"}}
put(main.settings_path(), "{broken")
assert run(p.get_settings()) == {}, "a broken file reads as empty"

# Device
for product, model in [("Jupiter", "lcd"), ("Galileo", "oled"), ("RC71L", None)]:
    put(os.path.join(tmp, "product_name"), product + "\n")
    main.DMI_PRODUCT = os.path.join(tmp, "product_name")
    assert run(p.get_device()) == {"model": model, "product": product}, product
main.DMI_PRODUCT = os.path.join(tmp, "missing")
assert run(p.get_device()) == {"model": None, "product": ""}

# A fake Deck: the APU's amdgpu hwmon with two caps, an unrelated hwmon, and the GPU controls.
sysfs = os.path.join(tmp, "sys")
main.HWMON = os.path.join(sysfs, "hwmon")
main.DRM = os.path.join(sysfs, "drm")
put(os.path.join(main.HWMON, "hwmon0", "name"), "acpitz\n")
put(os.path.join(main.HWMON, "hwmon0", "power1_cap"), "99000000\n")
apu = os.path.join(main.HWMON, "hwmon5")
put(os.path.join(apu, "name"), "amdgpu\n")
put(os.path.join(apu, "power1_cap"), "15000000\n")
put(os.path.join(apu, "power2_cap"), "15000000\n")
level = os.path.join(main.DRM, "card0", "device", "power_dpm_force_performance_level")
clock = os.path.join(main.DRM, "card0", "device", "pp_od_clk_voltage")
put(level, "auto\n")
put(clock, "")

result = run(p.set_power(10, 1100))
assert result == {"tdp": 10, "gpu": 1100, "errors": []}, result
assert get(os.path.join(apu, "power1_cap")) == "10000000"
assert get(os.path.join(apu, "power2_cap")) == "10000000"
assert get(os.path.join(main.HWMON, "hwmon0", "power1_cap")) == "99000000\n", "other hwmon devices are left alone"
assert get(level) == "manual"
assert get(clock) == "c", "the last command written commits the clock"

assert run(p.set_power(40, 5000))["tdp"] == 15, "TDP is clamped to the Deck's 15 W"
assert run(p.set_power(1, 50)) == {"tdp": 3, "gpu": 200, "errors": []}, "and to 3 W / 200 MHz at the bottom"
run(p.set_power(8, 0))
assert get(level) == "auto", "no GPU clock means automatic"

readout = run(p.get_power())
assert readout["caps"] == [8.0, 8.0] and readout["gpuLevel"] == "auto", readout


# Just after applying, an outside change is Steam's, and is put back.
async def hold():
    main.ENFORCE_SECONDS = 0.05
    task = asyncio.create_task(p._enforce())
    put(os.path.join(apu, "power1_cap"), "15000000")
    await asyncio.sleep(0.2)
    task.cancel()


run(hold())
assert get(os.path.join(apu, "power1_cap")) == "8000000", "the held TDP is restored during the grace period"
assert emitted == []

# Later, an outside change is the player's: DeckTune keeps their value and lets go.
p.held_since -= main.GRACE_SECONDS + 1
put(os.path.join(apu, "power1_cap"), "12000000")
run(p.check_hold())
assert get(os.path.join(apu, "power1_cap")) == "12000000", "the player's TDP stays"
assert p.target is None and p.original_caps is None
assert emitted == [("power_released", 12.0)], emitted
run(p.check_hold())
assert len(emitted) == 1, "nothing more once released"
run(p.clear_power())
assert get(os.path.join(apu, "power1_cap")) == "12000000", "clearing after a release doesn't undo the player's TDP"
put(os.path.join(apu, "power1_cap"), "15000000")
put(os.path.join(apu, "power2_cap"), "15000000")

# Letting go puts back what was there before DeckTune.
run(p.set_power(10, 1100))
run(p.clear_power())
assert get(os.path.join(apu, "power1_cap")) == "15000000"
assert get(level) == "auto"
assert run(p.get_power())["target"] is None

# No controls (not a Deck): errors, not exceptions.
main.HWMON = os.path.join(tmp, "nothing")
main.DRM = os.path.join(tmp, "nothing")
result = run(p.set_power(10, 1100))
assert result["tdp"] is None and result["gpu"] is None and len(result["errors"]) == 2, result
print("main.py: all checks passed")
