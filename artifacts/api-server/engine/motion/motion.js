// Normalized channels. All motion clocks are seconds; no frame-count timing.
const clamp = (n, a = 0, b = 1) => Math.max(a, Math.min(b, n));
const smooth = (a, b, t) => a + (b - a) * clamp(t);
const ease = (t) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(t));
const curves = {
  present: [
    [0, {}],
    [0.26, { shoulder: 0.78, turn: -0.4, brow: 0.5, smile: 0.3 }],
    [0.56, { shoulder: 1, lean: 0.42, tilt: 0.23 }],
    [1.1, {}],
  ],
  nod: [
    [0, {}],
    [0.14, { pitch: -0.24, brow: 0.34 }],
    [0.38, { pitch: 0.95, lean: 0.42, lid: 0.36 }],
    [0.64, { pitch: -0.14 }],
    [0.86, {}],
  ],
  shake: [
    [0, {}],
    [0.19, { turn: -0.86, tilt: -0.28, brow: -0.42 }],
    [0.46, { turn: 0.9, tilt: 0.26 }],
    [0.73, { turn: -0.67, tilt: -0.13 }],
    [1.04, {}],
  ],
  wink: [
    [0, {}],
    [0.14, { wink: 1, tilt: 0.48, smile: 0.85 }],
    [0.38, { wink: 1, tilt: 0.55, smile: 1 }],
    [0.77, {}],
  ],
  laugh: [
    [0, {}],
    [0.2, { smile: 1, lid: 1, jaw: 0.67, pitch: -0.38 }],
    [0.38, { pitch: 0.15, smile: 1, lid: 0.92, jaw: 0.26, shoulder: 0.9 }],
    [0.55, { smile: 1, lid: 0.94, jaw: 0.72, pitch: -0.4 }],
    [0.74, { smile: 1, pitch: 0.14, jaw: 0.21, shoulder: 0.65 }],
    [1.18, {}],
  ],
  bow: [
    [0, {}],
    [0.5, { pitch: 1, lean: 0.9, lid: 1 }],
    [0.84, { pitch: 1, lean: 0.9, lid: 1 }],
    [1.39, {}],
  ],
  surprise: [
    [0, {}],
    [
      0.13,
      {
        brow: 1,
        wide: 0.93,
        jaw: 0.77,
        round: 1,
        lean: -0.85,
        pitch: -0.4,
        shoulder: 0.84,
      },
    ],
    [0.49, { brow: 0.91, wide: 0.86, jaw: 0.6, round: 1, lean: -0.7 }],
    [1.1, {}],
  ],
  listen: [
    [0, {}],
    [0.44, { tilt: -0.77, turn: 0.2, lean: 0.6, brow: 0.72 }],
    [1.05, { tilt: -0.65, turn: 0.18, lean: 0.51, brow: 0.52 }],
    [1.47, {}],
  ],
  blink: [
    [0, {}],
    [0.07, { lid: 1 }],
    [0.12, { lid: 1 }],
    [0.24, {}],
  ],
};
const moods = {
  neutral: {},
  happy: { smile: 0.92, brow: 0.26, lid: 0.1, tilt: 0.13 },
  sad: { smile: -0.78, brow: -0.5, pitch: 0.44, tilt: -0.29, lid: 0.22 },
  angry: { smile: -0.45, brow: -1, pitch: 0.21, lean: 0.35 },
  curious: { brow: 0.58, tilt: -0.47, wide: 0.65, lean: 0.36 },
};
const channels = [
  "turn",
  "pitch",
  "tilt",
  "lookX",
  "lookY",
  "brow",
  "lid",
  "wink",
  "smile",
  "jaw",
  "round",
  "wide",
  "lean",
  "shoulder",
  "breath",
  "sway",
];
const blank = () => Object.fromEntries(channels.map((k) => [k, 0]));
function sampleCurve(keys, t) {
  for (let i = 1; i < keys.length; i++)
    if (t <= keys[i][0]) {
      const [t0, a] = keys[i - 1],
        [t1, b] = keys[i],
        w = ease((t - t0) / (t1 - t0));
      return Object.fromEntries(
        channels.map((k) => [k, smooth(a[k] || 0, b[k] || 0, w)]),
      );
    }
  return {};
}
// Short-time spectrum + time-domain pitch. Nothing leaves the browser.
function features(wave, bins, rate) {
  let energy = 0;
  for (const v of wave) energy += v * v;
  const rms = Math.sqrt(energy / wave.length);
  if (rms < 0.006) return { rms, pitch: 0, brightness: 0 };
  let low = 0,
    mid = 0,
    front = 0,
    hiss = 0;
  let total = 0,
    high = 0;
  for (let i = 1; i < bins.length; i++) {
    const hz = (i * rate) / (bins.length * 2);
    if (hz > 6000) break;
    const v = bins[i] ** 2;
    total += v;
    // Emphasize spectral peaks rather than the logarithmic FFT noise floor.
    const energy = (bins[i] / 255) ** 5;
    if (hz >= 220 && hz < 500) low += energy;
    else if (hz >= 500 && hz < 1050) mid += energy;
    else if (hz >= 1500 && hz < 3100) front += energy;
    else if (hz >= 3400) hiss += energy;
    if (hz > 1250) high += v;
  }
  let best = 0.52,
    pitch = 0;
  const lo = Math.max(2, Math.floor(rate / 430)),
    hi = Math.min(wave.length >> 1, Math.floor(rate / 78));
  for (let lag = lo; lag <= hi; lag += 2) {
    let cross = 0,
      power = 0;
    for (let k = 0; k < wave.length - hi; k += 4) {
      const a = wave[k],
        b = wave[k + lag];
      cross += 2 * a * b;
      power += a * a + b * b;
    }
    const confidence = cross / (power + 1e-7) - lag * 0.00009;
    if (confidence > best) {
      best = confidence;
      pitch = rate / lag;
    }
  }
  const voiced = low + mid + front;
  const spread = front / (0.01 + voiced),
    aperture = mid / (0.01 + mid + low);
  const friction = hiss / (0.01 + voiced + hiss);
  const articulation =
    voiced + hiss < 0.025
      ? null
      : {
          open: clamp(
            (0.62 + 0.5 * aperture - 0.26 * spread) * (1 - 0.67 * friction),
            0.14,
            1,
          ),
          round: clamp((1 - aperture) * 0.95 - spread * 2.35 - friction, -1, 1),
          stretch: clamp(spread * 1.35 + friction * 0.45, 0, 1),
        };
  return { rms, pitch, brightness: high / (total + 1), articulation };
}
class Director {
  constructor() {
    this.state = "idle";
    this.since = 0;
    this.pose = blank();
    this.manual = blank();
    this.velocity = blank();
    this.time = 0;
    this.mood = "neutral";
    this.events = [];
    this.resetVoice();
    this.auto = true;
    this.strength = 1;
    this.follow = true;
    this.gaze = [0, 0];
    this.blinkAt = 2.95;
    this.hair = 0;
    this.hairSpeed = 0;
    this.sensitivity = 1;
    this.gestures = true;
  }
  resetVoice() {
    this.level = 0;
    this.baseline = 0;
    this.lastAccent = -1;
    this.lastSound = -3;
    this.phrase = 0;
    this.accent = 0;
    this.intonation = 0;
    this.syllable = 0;
    this.brightness = 0;
    this.pitchMean = 0;
    this.rested = true;
  }
  trigger(key, weight = 1) {
    const keys = typeof key === "string" ? curves[key] : key;
    if (key === "custom" && this.events.some((e) => e.keys === keys)) return;
    if (
      !Array.isArray(keys) ||
      keys.length < 2 ||
      keys.some(
        ([t, p], i) =>
          !Number.isFinite(t) ||
          (i && t <= keys[i - 1][0]) ||
          !p ||
          Object.values(p).some((v) => !Number.isFinite(v)),
      )
    )
      throw Error("잘못된 동작 곡선");
    this.events.push({ keys, start: this.time, weight: clamp(weight) });
    if (this.events.length > 10) this.events.shift();
  }
  voice(input, dt) {
    const t = this.time,
      level = clamp((input.rms * this.sensitivity - 0.009) * 6.5) ** 0.68;
    this.level = smooth(
      this.level,
      level,
      1 - Math.exp(-dt * (level > this.level ? 38 : 19)),
    );
    this.baseline = smooth(this.baseline, this.level, 1 - Math.exp(-dt * 3.2));
    this.accent *= Math.exp(-dt * 6.5);
    this.intonation *= Math.exp(-dt * 4);
    if (input.pitch > 0 && level > 0.06) {
      this.pitchMean = this.pitchMean || input.pitch;
      this.intonation = clamp(
        Math.log2(input.pitch / this.pitchMean) * 2,
        -1,
        1,
      );
      this.pitchMean = smooth(this.pitchMean, input.pitch, dt * 1.1);
    }
    this.brightness = smooth(this.brightness, input.brightness, dt * 17);
    if (level > 0.06) {
      if (t - this.lastSound > 0.44) {
        this.phrase++;
        this.syllable = 0;
        this.rested = false;
      }
      this.lastSound = t;
      if (level - this.baseline > 0.105 && t - this.lastAccent > 0.19) {
        this.lastAccent = t;
        this.accent = level;
        this.syllable++;
      }
    } else if (!this.rested && t - this.lastSound > 0.31) {
      this.rested = true;
      if (this.gestures && this.syllable > 1 && this.pauseGesture !== "none")
        this.trigger(
          !this.pauseGesture || this.pauseGesture === "auto"
            ? this.phrase % 3 === 0
              ? "listen"
              : "nod"
            : this.pauseGesture,
          0.52,
        );
    }
  }
  step(delta, input = { rms: 0, pitch: 0, brightness: 0 }) {
    const dt = clamp(delta, 0.001, 0.05);
    this.time += dt;
    const t = this.time;
    this.voice(input, dt);
    const target = { ...blank(), ...moods[this.mood] };
    const add = (v, m = 1) => {
      for (const k of channels) target[k] += (v[k] || 0) * m;
    };
    if (this.auto) {
      if (t >= this.blinkAt) {
        this.trigger("blink");
        this.blinkAt = t + 3.45 + Math.sin(t * 2.12) * 0.82;
      }
      add({
        breath: Math.sin(t * 1.57),
        tilt: 0.075 * Math.sin(0.86 * t),
        pitch: 0.072 * Math.cos(t * 1.53),
        lookX: 0.13 * Math.sin(t * 0.83),
        sway: 0.21 * Math.sin(0.77 * t),
      });
    }
    // Agent state biases ease in; the audio signal alone drives articulation.
    const age = t - this.since,
      weight = ease(age / 0.32);
    if (this.state === "listening")
      add(
        {
          lean: 0.46,
          tilt: 0.19,
          pitch: 0.12 + 0.06 * Math.sin(age * 2.4),
          brow: 0.18,
          smile: 0.24,
        },
        weight,
      );
    if (this.state === "thinking")
      add(
        {
          lookX: -0.56,
          lookY: -0.69,
          turn: -0.24,
          pitch: -0.26,
          brow: -0.12,
          tilt: 0.2 + 0.055 * Math.sin(age * 1.6),
        },
        weight,
      );
    if (this.state === "speaking")
      add(
        {
          lean: 0.21,
          shoulder: 0.14 * Math.sin(age * 3.1),
          turn: 0.115 * Math.sin(age * 1.8),
          smile: 0.22,
          brow: 0.17,
        },
        weight,
      );
    if (this.follow) {
      const [x, y] = this.gaze;
      add({
        turn: x * 0.64,
        lookX: x * 0.9,
        lookY: y * 0.84,
        pitch: y * 0.57,
        tilt: x * 0.21,
      });
    }
    this.events = this.events.filter((e) => t - e.start <= e.keys.at(-1)[0]);
    for (const e of this.events)
      add(sampleCurve(e.keys, t - e.start), e.weight);
    const v = this.level,
      accent = this.accent,
      inf = this.intonation;
    const mouth = input.articulation;
    add({
      jaw: v * (mouth?.open ?? 1),
      round: v * (mouth?.round ?? 1 - this.brightness * 3.5),
      smile: v * (mouth?.stretch ?? this.brightness * 2.6 - 0.38),
    });
    if (this.gestures) {
      const beat = t - this.lastAccent,
        sign = this.phrase % 2 ? 1 : -1;
      add({
        brow: accent * 0.73 + inf * 0.43,
        wide: 0.27 * accent,
        shoulder: accent * 0.78,
        lean: this.baseline * 0.51,
        pitch: Math.sin(beat * 16) * accent * 0.8 - inf * 0.22,
        tilt: sign * (0.26 * this.baseline + 0.17 * accent),
        turn: sign * 0.29 * this.baseline,
        sway: sign * 0.55 * this.baseline,
        breath: this.baseline * 0.65,
      });
    }
    for (const k of channels) {
      const speed =
        k === "jaw" || k === "lid" || k === "wink"
          ? 45
          : k.startsWith("look")
            ? 24
            : k === "shoulder"
              ? 18
              : 12;
      const value = clamp(
        this.manual[k] +
          target[k] *
            (k === "jaw" || k === "lid" || k === "wink" ? 1 : this.strength),
        -1,
        1,
      );
      this.pose[k] = smooth(this.pose[k], value, 1 - Math.exp(-dt * speed));
    }
    const goal = this.pose.turn * 0.54 + this.pose.tilt + 0.17 * this.pose.sway;
    this.hairSpeed += ((goal - this.hair) * 83 - this.hairSpeed * 9) * dt;
    this.hair += this.hairSpeed * dt;
    return { ...this.pose, hair: clamp(this.hair - goal, -1, 1) };
  }
}
