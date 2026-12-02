// Decodes what the plugin sends with protobufjs and Steam's message layout (webui/common.proto),
// so the hand-written encoder is checked against an independent implementation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import protobuf from 'protobufjs';
import { encodeUpdate, toBase64 } from '../src/perf.ts';

const root = protobuf.parse(`
syntax = "proto2";
message CMsgSystemPerfSettingsPerApp {
  optional int32 fps_limit = 2;
  optional bool is_variable_resolution_enabled = 3;
  optional bool is_dynamic_refresh_rate_enabled = 4;
  optional int32 tdp_limit = 5;
  optional int32 cpu_governor = 6;
  optional int32 cpu_governor_manual_mhz = 7;
  optional int32 scaling_filter = 8;
  optional int32 fsr_sharpness = 9;
  optional bool is_fps_limit_enabled = 10;
  optional bool is_tdp_limit_enabled = 11;
  optional bool is_low_latency_mode_enabled = 12;
  optional int32 display_refresh_manual_hz = 13;
  optional bool is_game_perf_profile_enabled = 14;
  optional int32 split_scaling_filter = 24;
  optional int32 split_scaling_scaler = 25;
}
message CMsgSystemPerfSettingsGlobal { optional float diagnostic_update_rate = 1; }
message CMsgSystemPerfSettings {
  optional CMsgSystemPerfSettingsGlobal global = 1;
  optional CMsgSystemPerfSettingsPerApp per_app = 2;
}
message CMsgSystemPerfUpdateSettings {
  optional uint64 gameid = 1;
  optional bool reset_to_default = 2;
  optional CMsgSystemPerfSettings settings_delta = 3;
  optional bool skip_storage_update = 4;
}
`).root;
const Update = root.lookupType('CMsgSystemPerfUpdateSettings');
const decode = (bytes: Uint8Array) => Update.toObject(Update.decode(bytes), { longs: Number }) as any;

test('a preset decodes to exactly the per-app fields it set', () => {
  const bytes = encodeUpdate(1245620, {
    perApp: {
      refreshHz: 40, fpsLimitEnabled: true, fpsLimit: 40, tdpLimitEnabled: true, tdpLimit: 10,
      halfRateShading: false, scalingFilter: 3, scalingScaler: 1, fsrSharpness: 4,
    },
  });
  assert.deepEqual(decode(bytes), {
    gameid: 1245620,
    settingsDelta: {
      perApp: {
        displayRefreshManualHz: 40, isFpsLimitEnabled: true, fpsLimit: 40, isTdpLimitEnabled: true, tdpLimit: 10,
        isVariableResolutionEnabled: false, splitScalingFilter: 3, splitScalingScaler: 1, fsrSharpness: 4,
      },
    },
  });
});

test('turning on the per-game profile sends only that flag', () => {
  assert.deepEqual(decode(encodeUpdate(10, { perApp: { perGameProfile: true } })), {
    gameid: 10, settingsDelta: { perApp: { isGamePerfProfileEnabled: true } },
  });
});

test('reset sends the game and reset_to_default only', () => {
  assert.deepEqual(decode(encodeUpdate(2050650, { reset: true })), { gameid: 2050650, resetToDefault: true });
});

test('large app ids survive the varint encoding', () => {
  assert.equal(decode(encodeUpdate(3_999_999_999, { reset: true })).gameid, 3_999_999_999);
});

test('base64 matches Node', () => {
  const bytes = encodeUpdate(1245620, { perApp: { tdpLimit: 15, fpsLimit: 60 } });
  assert.equal(toBase64(bytes), Buffer.from(bytes).toString('base64'));
});
