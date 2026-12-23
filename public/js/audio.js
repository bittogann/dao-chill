// Tiếng sóng biển và hiệu ứng tổng hợp bằng WebAudio, không cần file âm thanh.
export function createOceanAudio() {
  let ctx = null;
  let master = null;
  let playing = false;
  let rainGain = null;
  let rainWanted = 0;

  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i += 1) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; // Nhiễu nâu: êm hơn nhiễu trắng
      data[i] = last * 3.2;
    }
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    // Hai lớp sóng lệch pha nhau cho tự nhiên.
    for (const [cutoff, base, depth, rate] of [[420, 0.32, 0.22, 0.11], [1400, 0.07, 0.065, 0.17]]) {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoff;
      const gain = ctx.createGain();
      gain.gain.value = base;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = depth;
      lfo.connect(lfoGain).connect(gain.gain);
      source.connect(filter).connect(gain).connect(master);
      source.start(0, Math.random() * 3);
      lfo.start();
    }

    // Tiếng mưa: nhiễu lọc dải cao, âm lượng theo độ lớn của mưa
    const rain = ctx.createBufferSource();
    rain.buffer = buffer;
    rain.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'highpass';
    band.frequency.value = 1800;
    rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    rain.connect(band).connect(rainGain).connect(master);
    rain.start(0, Math.random() * 3);
    rainGain.gain.setTargetAtTime(rainWanted * 0.22, ctx.currentTime, 1);
  }

  function note(frequency, start, length, { type = 'sine', volume = 0.16, to } = {}) {
    const at = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, at);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, at + length);
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + length);
  }

  const EFFECTS = {
    cast: () => note(260, 0, 0.35, { type: 'triangle', to: 900, volume: 0.1 }),
    nibble: () => note(430, 0, 0.08, { to: 300 }),
    bite: () => { note(880, 0, 0.1); note(1175, 0.12, 0.16); },
    warn: () => note(620, 0, 0.09, { type: 'square', volume: 0.06 }),
    surge: () => note(190, 0, 0.3, { type: 'sawtooth', to: 90, volume: 0.09 }),
    snap: () => note(900, 0, 0.25, { type: 'square', to: 80, volume: 0.12 }),
    perfect: () => { note(1047, 0, 0.1); note(1568, 0.09, 0.18); },
    catch: () => [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.09, 0.25, { type: 'triangle' })),
    invite: () => { note(784, 0, 0.12, { type: 'triangle' }); note(1047, 0.13, 0.2, { type: 'triangle' }); },
    clap: () => { note(320, 0, 0.06, { type: 'square', volume: 0.14, to: 120 }); note(1319, 0.05, 0.15); },
    message: () => { note(988, 0, 0.09, { type: 'sine' }); note(1319, 0.08, 0.16, { type: 'sine' }); },
    gift: () => [659, 880, 1175].forEach((f, i) => note(f, i * 0.08, 0.2)),
    pick: () => { note(700, 0, 0.08); note(1050, 0.07, 0.12); },
    shake: () => [200, 160, 230].forEach((f, i) => note(f, i * 0.09, 0.1, { type: 'triangle', volume: 0.1 })),
    shutter: () => { note(1800, 0, 0.03, { type: 'square', volume: 0.07, to: 900 }); note(700, 0.05, 0.05, { type: 'square', volume: 0.06, to: 300 }); },
    thud: () => note(130, 0, 0.18, { to: 60, volume: 0.22 }),
    kick: () => note(180, 0, 0.12, { to: 70, volume: 0.2 }),
    goal: () => [523, 523, 784, 1047].forEach((f, i) => note(f, i * 0.12, 0.22, { type: 'square', volume: 0.08 })),
    sip: () => note(300, 0, 0.3, { to: 640, volume: 0.07 }),
  };

  return {
    /** Âm lượng tiếng mưa theo độ lớn của mưa (0..1); chỉ nghe được khi người chơi bật âm thanh. */
    setRain(level) {
      if (Math.abs(level - rainWanted) < 0.02) return;
      rainWanted = level;
      if (rainGain) rainGain.gain.setTargetAtTime(level * 0.22, ctx.currentTime, 1.5);
    },
    /** Hiệu ứng ngắn; chỉ kêu khi người chơi đã bật âm thanh. */
    sfx(name) {
      if (playing) EFFECTS[name]?.();
    },
    toggle() {
      try {
        if (!ctx) build();
        playing = !playing;
        ctx.resume();
        master.gain.setTargetAtTime(playing ? 0.8 : 0, ctx.currentTime, 0.4);
      } catch {
        playing = false;
      }
      return playing;
    },
  };
}
