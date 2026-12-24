// Record exactly one mixed audio track. Only narration feeds articulation.
function movieMix(
  context,
  background,
  narration,
  speed,
  micStream,
  monitor = true,
) {
  const output = context.createMediaStreamDestination(),
    music = context.createGain(),
    voice = context.createGain(),
    meter = context.createAnalyser();
  const comp = context.createDynamicsCompressor();
  music.connect(comp);
  voice.connect(comp);
  comp.connect(output);
  meter.fftSize = 2048;
  meter.smoothingTimeConstant = 0.36;
  const waveform = new Float32Array(meter.fftSize),
    spectrum = new Uint8Array(meter.frequencyBinCount);
  const micNode = micStream ? context.createMediaStreamSource(micStream) : null;
  function connect(node) {
    node.connect(voice);
    node.connect(meter);
  }
  if (micNode) connect(micNode);
  // Never monitor a live microphone or play system audio back into capture.
  if (narration && monitor) voice.connect(context.destination);
  if (background) {
    background.node.connect(music);
    if (background.monitor) music.connect(context.destination);
  }
  let node,
    offset = 0,
    started = 0;
  function play() {
    if (micStream)
      micStream.getAudioTracks().forEach((t) => (t.enabled = true));
    if (!narration || offset >= narration.duration) return;
    node = context.createBufferSource();
    node.buffer = narration;
    node.playbackRate.value = speed;
    connect(node);
    node.start(0, offset);
    started = context.currentTime;
  }
  function pause() {
    if (micStream)
      micStream.getAudioTracks().forEach((t) => (t.enabled = false));
    if (node) {
      offset += (context.currentTime - started) * speed;
      node.stop();
      node.disconnect();
      node = null;
    }
  }
  return {
    play,
    pause,
    stream: output.stream,
    levels(original, level) {
      music.gain.value = original / 100;
      voice.gain.value = level / 100;
    },
    input() {
      meter.getFloatTimeDomainData(waveform);
      meter.getByteFrequencyData(spectrum);
      return features(waveform, spectrum, context.sampleRate);
    },
    close() {
      pause();
      micStream?.getTracks().forEach((t) => t.stop());
      for (const n of [micNode, voice, music, meter, comp, output])
        n?.disconnect();
      background?.node.disconnect();
      output.stream.getTracks().forEach((t) => t.stop());
    },
  };
}
function movieFormat() {
  if (
    !window.MediaRecorder?.isTypeSupported ||
    !HTMLCanvasElement.prototype.captureStream
  )
    return "";
  return (
    [
      "video/webm;codecs=vp8,opus",
      "video/mp4;codecs=avc1.42E01F,mp4a.40.2",
      "video/webm",
      "video/mp4",
    ].find((x) => MediaRecorder.isTypeSupported(x)) || ""
  );
}
function filmBox(w, h, size, x, y, aspect) {
  const height = (Math.min(h, w / aspect) * size) / 100,
    width = height * aspect;
  return [(w - width) * x, (h - height) * y, width, height];
}
