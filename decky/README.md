# DeckTune for Decky Loader

A Decky Loader plugin for the Steam Deck. Open it from the Quick Access menu while a game is
running and tap **Max Battery**, **Optimal** or **Max Performance**. DeckTune then sets Steam's
own per-game Performance settings, and Steam keeps them for that game:

- refresh rate (moved to one the frame limit divides evenly, within the screen's range)
- frame limit
- TDP limit
- scaling filter and FSR sharpness
- half-rate shading

The plugin also lists what you set yourself: the game's own graphics options, the GPU clock and
the Proton version. It can use the preset's launch options for you, after asking, and put your
own launch options back. **Reset to Steam's defaults** clears the game's Performance settings.

Under **New games**, DeckTune can apply a preset you pick automatically the first time a game
it hasn't set yet starts.

Presets come from the DeckTune website (`/data/profiles/<appid>.json`). Its planning code is
shared with the site: `scripts/copy-shared.mjs` copies `../src/lib/{profiles,handhelds,fps,battery}.ts`
into `src/shared` before each build.

## Install on a Steam Deck

1. Install [Decky Loader](https://decky.xyz) if you don't have it.
2. In Decky's settings (the cog in the Decky menu), under **General**, turn on **Developer mode**.
3. Under **Developer**, choose **Install Plugin from URL** and enter
   `https://ferencmolnar24.github.io/decktune/decky/DeckTune.zip`.

The website's deploy builds that zip from this folder on every push.

## Building

```bash
npm install
npm test          # encoder, preset planning and backend checks
npm run package   # dist/index.js and out/DeckTune.zip
```

`src/perf.ts` writes Steam's `CMsgSystemPerfUpdateSettings` protobuf by hand (field numbers in
its header); `test/perf.test.ts` decodes it with protobufjs to check it.
