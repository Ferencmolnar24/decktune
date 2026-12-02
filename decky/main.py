# DeckTune's backend: which Steam Deck this is, and the plugin's few settings. Everything that
# changes Steam's performance settings happens in the frontend, through Steam's own API.
import json
import os

import decky

DMI_PRODUCT = "/sys/class/dmi/id/product_name"
# Valve's board names: Jupiter is the LCD model, Galileo the OLED.
MODELS = {"Jupiter": "lcd", "Galileo": "oled"}


def settings_path() -> str:
    return os.path.join(decky.DECKY_PLUGIN_SETTINGS_DIR, "settings.json")


class Plugin:
    async def get_device(self) -> dict:
        try:
            with open(DMI_PRODUCT, encoding="utf-8") as f:
                product = f.read().strip()
        except OSError:
            product = ""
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

    async def _main(self):
        decky.logger.info("DeckTune loaded")

    async def _unload(self):
        pass
