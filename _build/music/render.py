"""Render render.mid through the GeneralUser GS SoundFont (a Roland GS style bank first released in 2000),
add a little hall reverb like a 90s sound card, and cut one seamless 30-second loop with 1 second of
wrap-around on each side (the page loops from 1.0 s to 31.0 s)."""
import sys, numpy as np, tinysoundfont, wave
SF2, MID, OUTWAV = sys.argv[1], sys.argv[2], sys.argv[3]
SR, LOOP = 44100, 30.0
import mido
synth = tinysoundfont.Synth(samplerate=SR)
sfid = synth.sfload(SF2)
# our own sample-exact sequencer, so every repeat lands on exactly the same sample grid
events, t = [], 0.0
for msg in mido.MidiFile(MID):
    t += msg.time
    if not msg.is_meta: events.append((round(t * SR), msg))
total = int(SR * (LOOP * 3 + 3))
chunks, pos = [], 0
def render(n):
    if n > 0: chunks.append(np.frombuffer(bytes(synth.generate_simple(n)), dtype=np.float32).copy())
for si, m in events:
    render(si - pos); pos = max(pos, si)
    if m.type == "note_on" and m.velocity > 0: synth.noteon(m.channel, m.note, m.velocity)
    elif m.type in ("note_on", "note_off"): synth.noteoff(m.channel, m.note)
    elif m.type == "control_change": synth.control_change(m.channel, m.control, m.value)
    elif m.type == "program_change": synth.program_change(m.channel, m.program, m.channel == 9)
render(total - pos)
dry = np.concatenate(chunks).reshape(-1, 2).astype(np.float64)
print("dry peak", np.abs(dry).max(), "rms", np.sqrt((dry ** 2).mean()))
# synthetic hall: decorrelated noise with a 1.7 s decay, 18 ms pre-delay, darker tail
rng = np.random.default_rng(7)
L = int(SR * 2.2); t = np.arange(L) / SR
env = np.exp(-6.91 * t / 1.7); env[: int(SR * 0.018)] = 0
ir = rng.standard_normal((L, 2)) * env[:, None]
for c in range(2):  # gentle low-pass on the tail (one-pole, cutoff falls over time)
    y = np.zeros(L); a = 0.0
    for i in range(0, L, 64):
        k = 0.55 + 0.4 * min(1.0, t[i] / 1.2)
        seg = ir[i:i + 64, c]
        for j in range(len(seg)):
            a = a * k + seg[j] * (1 - k); y[i + j] = a
    ir[:, c] = y
ir /= np.sqrt((ir ** 2).sum(axis=0))
nfft = 1 << int(np.ceil(np.log2(len(dry) + L)))
wet = np.stack([np.fft.irfft(np.fft.rfft(dry[:, c], nfft) * np.fft.rfft(ir[:, c], nfft), nfft)[: len(dry)] for c in range(2)], axis=1)
mix = dry + 0.32 * wet
# one steady-state loop (the middle repeat) plus 1 s of wrap-around each side
a, b = int(SR * (LOOP - 1.0)), int(SR * (2 * LOOP + 1.0))
seg = mix[a:b]
# loudness: soft-knee limiter so it is properly loud, peak at -1 dBFS
peak = np.abs(seg).max(); seg = seg / peak * 1.6
seg = np.tanh(seg * 0.9) / np.tanh(0.9 * 1.6) * 0.891
print("out peak", np.abs(seg).max(), "rms dBFS", 20 * np.log10(np.sqrt((seg ** 2).mean())))
# check the seam: 1.0 s and 31.0 s should hold the same sound
i0, i1 = SR * 1, SR * 31
w = SR // 20
print("seam diff (rms of difference / rms):", np.sqrt(((seg[i0:i0 + w] - seg[i1:i1 + w]) ** 2).mean()) / np.sqrt((seg[i0:i0 + w] ** 2).mean()))
pcm = (np.clip(seg, -1, 1) * 32767).astype("<i2")
with wave.open(OUTWAV, "wb") as wf:
    wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(SR); wf.writeframes(pcm.tobytes())
print("wrote", OUTWAV, len(seg) / SR, "s")
