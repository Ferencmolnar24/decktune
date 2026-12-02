# Runs main.py's backend against a stand-in for Decky's `decky` module.
import asyncio
import json
import os
import sys
import tempfile
import types
import logging

here = os.path.dirname(os.path.abspath(__file__))
tmp = tempfile.mkdtemp()
decky = types.ModuleType("decky")
decky.DECKY_PLUGIN_SETTINGS_DIR = os.path.join(tmp, "settings")
decky.logger = logging.getLogger("decky")
sys.modules["decky"] = decky
sys.path.insert(0, os.path.join(here, ".."))
import main  # noqa: E402

p = main.Plugin()
run = asyncio.run

assert run(p.get_settings()) == {}, "no settings file yet"
assert run(p.set_settings({"auto": True, "applied": {"10": "Optimal"}})) is True
assert run(p.get_settings()) == {"auto": True, "applied": {"10": "Optimal"}}
with open(main.settings_path(), "w") as f:
    f.write("{broken")
assert run(p.get_settings()) == {}, "a broken file reads as empty"

for product, model in [("Jupiter", "lcd"), ("Galileo", "oled"), ("RC71L", None)]:
    path = os.path.join(tmp, "product_name")
    with open(path, "w") as f:
        f.write(product + "\n")
    main.DMI_PRODUCT = path
    assert run(p.get_device()) == {"model": model, "product": product}, product
main.DMI_PRODUCT = os.path.join(tmp, "missing")
assert run(p.get_device()) == {"model": None, "product": ""}
print("main.py: all checks passed")
