# DeckTune for Decky Loader

A Decky Loader plugin for the Steam Deck. Open it from the Quick Access menu while a game is
running and tap **Max Battery**, **Optimal** or **Max Performance**. DeckTune then sets:

- **TDP and GPU clock**, directly in the Deck's power controls, the way SimpleDeckyTDP does
  (`/sys/class/hwmon/*/power*_cap` for the amdgpu hwmon, and `pp_od_clk_voltage`). The backend
  runs as root for this. For 20 seconds after applying, DeckTune puts the TDP back if Steam writes
  over it (Steam loads its own per-game profile as a game starts). After that, a different TDP
  means you changed it yourself, with Steam's slider or another plugin: DeckTune keeps your value,
  stops holding, and says so. The **Right now** section has DeckTune's own TDP slider and a
  **Let Steam control the TDP** button. When the game closes, the previous values come back; when
  it starts again, DeckTune's come back too.
- **Frame limit, refresh rate, scaling filter, FSR sharpness and half-rate shading**, in Steam's
  per-game Performance profile. The refresh rate is moved to one the frame limit divides evenly,
  within the screen's range. Steam clears the frame limit whenever the refresh rate changes, so
  DeckTune sends the refresh rate first, waits until Steam reports it, then sends the frame limit,
  fitted to the limits Steam's slider offers at that rate. A limit equal to the refresh rate is
  sent as "no limit", since the screen already caps the game there.

Steam's Performance API is undocumented, so DeckTune builds its messages with Steam's own protobuf
classes (found by their field accessors), reads back what Steam reports, and only says "applied"
for what Steam confirms. The **Right now** section shows the TDP, GPU clock and Steam's frame limit
and refresh rate as they are. Everything DeckTune sends and gets back is logged to
`~/homebrew/logs/DeckTune/`.

Don't let another TDP plugin (SimpleDeckyTDP, PowerTools) control the same game: as soon as it
changes the TDP, DeckTune lets go.

With no game running, **Games DeckTune set** lists every game DeckTune has set, with a **Reset**
for each.

The plugin also lists what you set yourself: the game's own graphics options, the GPU clock and
the Proton version. It can use the preset's launch options for you, after asking, and put your
own launch options back. **Reset to Steam's defaults** clears the game's Performance settings and
lets go of the TDP and GPU clock.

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
