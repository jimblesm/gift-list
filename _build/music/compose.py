"""Carol of the Bells ("Shchedryk", Mykola Leontovych, 1916, public domain), arranged for
General MIDI as a 32-bar, 30-second loop: 3/4 at 192 bpm, G minor.
Writes carol_of_the_bells.mid (one loop) and render.mid (three loops, for a seamless audio loop)."""
import sys, mido
OUT = sys.argv[1] if len(sys.argv) > 1 else "."
TPB, BPM, BARS = 480, 192, 32
N = dict(D2=38, Eb2=39, F2=41, G2=43, D3=50, Eb3=51, F3=53, Fs3=54, G3=55, A3=57, Bb3=58, C4=60, D4=62,
         Eb4=63, F4=65, Fs4=66, G4=67, A4=69, Bb4=70, C5=72, D5=74, Eb5=75, F5=77, G5=79, A5=81, Bb5=82, D6=86)
# channel: (GM program, volume, pan)  -- channel 9 is GM percussion
CH = {0: (8, 100, 64),    # celesta: the ostinato
      1: (46, 90, 44),    # harp: ostinato an octave down
      2: (45, 92, 84),    # pizzicato strings
      3: (48, 108, 56),    # string ensemble 1: chords
      4: (43, 104, 64),   # contrabass: the falling bass G F Eb D
      5: (52, 127, 72),   # choir aahs: countermelodies
      6: (73, 106, 50),    # flute: upper ostinato a third higher
      7: (14, 122, 78),    # tubular bells
      8: (47, 100, 64),   # timpani
      10: (9, 100, 90),    # glockenspiel
      11: (55, 112, 64),   # orchestra hit (it's 1998)
      12: (61, 112, 40),   # brass section
      13: (49, 127, 88),   # string ensemble 2: high "ding dong" line
      9: (0, 90, 64)}     # percussion: jingle bells
notes = []  # (beat, channel, key, velocity, length in beats)
def add(bar, beat, ch, key, vel, length): notes.append((bar * 3 + beat, ch, key, vel, length))
MOTIF = [(0, 0, 1.0), (1, -1, 0.5), (1.5, 0, 0.5), (2, -3, 1.0)]  # Bb A Bb G as offsets from Bb
def motif(bar, ch, top, vel, legato=0.95):
    for b, off, ln in MOTIF: add(bar, b, ch, top + off, vel, ln * legato)
def upper(bar, ch, vel):  # same rhythm a third higher: D C D Bb
    for (b, _, ln), k in zip(MOTIF, (N["D5"], N["C5"], N["D5"], N["Bb4"])): add(bar, b, ch, k, vel, ln * 0.95)
FALL = ["G", "F", "Eb", "D"]
CHORD = {"G": ("G3", "Bb3", "D4"), "F": ("F3", "A3", "C4"), "Eb": ("Eb3", "G3", "Bb3"), "D": ("D3", "Fs3", "A3")}
COUNTER = ["D5", "C5", "Bb4", "A4"]
for bar in range(BARS):
    step = FALL[bar % 4]
    # the ostinato never stops
    motif(bar, 0, N["Bb5"], 118 if bar < 4 else 106)
    motif(bar, 1, N["Bb4"], 104 if bar < 4 else 92)
    if 4 <= bar <= 30: motif(bar, 2, N["Bb3"], 96, 0.6)
    if 12 <= bar <= 30: motif(bar, 10, N["Bb5"], 78, 0.5)
    # falling bass, one note per bar
    if 4 <= bar <= 27: add(bar, 0, 4, N[step + "2"], 108, 2.9)
    if 28 <= bar <= 30: add(bar, 0, 4, N["G2"], 104, 2.9)
    # string chords
    if 8 <= bar <= 27:
        for k in CHORD[step]: add(bar, 0, 3, N[k], 86, 2.95)
    if 28 <= bar <= 30:
        for k in CHORD["G"]: add(bar, 0, 3, N[k], 80, 2.95)
    # choir: long falling countermelody, then the upper ostinato
    if 8 <= bar <= 11 or 24 <= bar <= 27: add(bar, 0, 5, N[COUNTER[bar % 4]], 104, 2.95)
    if 12 <= bar <= 15: upper(bar, 5, 100); upper(bar, 6, 96)
    if 20 <= bar <= 23: upper(bar, 6, 104)
    # "ding dong": the high falling line, bells, sleigh bells
    if 16 <= bar <= 23:
        add(bar, 0, 13, N[step + "5"], 104, 2.95)
        add(bar, 0, 5, N[step + "4"], 100, 2.95)
        add(bar, 0, 7, N[step + "4"] + 12, 108, 2.5)
        for e in range(6): add(bar, e * 0.5, 9, 83, 96 if e % 2 == 0 else 70, 0.25)  # GM Jingle Bell
    if 20 <= bar <= 23: add(bar, 0, 12, N[step + "3"], 100, 2.9)
    if bar in (16, 20, 24): add(bar, 0, 8, N["G2"], 112, 1.0)
    if bar in (19, 23, 27): add(bar, 0, 8, N["D2"], 108, 1.0)
    if bar == 16: add(bar, 0, 11, N["G3"], 100, 1.0)
# bar 32: one big G minor "dong", then a breath before the loop starts again
for k in ("G2", "G3", "Bb3", "D4", "G4"): add(31, 0, 3, N[k], 112, 2.6)
add(31, 0, 4, N["G2"], 116, 2.6); add(31, 0, 5, N["G4"], 108, 2.4); add(31, 0, 5, N["D5"], 104, 2.4)
add(31, 0, 7, N["G4"] + 12, 116, 2.8); add(31, 0, 8, N["G2"], 120, 1.0); add(31, 0, 11, N["G3"], 108, 1.0)
add(31, 0, 12, N["G3"], 104, 2.4); add(31, 0, 13, N["G5"], 104, 2.4)

def write(path, loops):
    mf = mido.MidiFile(type=1, ticks_per_beat=TPB)
    meta = mido.MidiTrack(); mf.tracks.append(meta)
    meta.append(mido.MetaMessage("track_name", name="carol_of_the_bells.mid", time=0))
    meta.append(mido.MetaMessage("text", text="Shchedryk (Carol of the Bells) - M. Leontovych, 1916, public domain. General MIDI arrangement for Jimmy's wish list.", time=0))
    meta.append(mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(BPM), time=0))
    meta.append(mido.MetaMessage("time_signature", numerator=3, denominator=4, time=0))
    meta.append(mido.MetaMessage("key_signature", key="Gm", time=0))
    meta.append(mido.MetaMessage("end_of_track", time=BARS * 3 * TPB * loops))
    for ch, (prog, vol, pan) in sorted(CH.items()):
        ev = []
        for L in range(loops):
            for beat, c, key, vel, ln in notes:
                if c != ch: continue
                t0 = round((beat + L * BARS * 3) * TPB); t1 = t0 + max(1, round(ln * TPB))
                ev.append((t0, 1, mido.Message("note_on", channel=ch, note=key, velocity=vel)))
                ev.append((t1, 0, mido.Message("note_off", channel=ch, note=key, velocity=0)))
        tr = mido.MidiTrack(); mf.tracks.append(tr)
        tr.append(mido.Message("control_change", channel=ch, control=7, value=vol, time=0))
        tr.append(mido.Message("control_change", channel=ch, control=10, value=pan, time=0))
        tr.append(mido.Message("control_change", channel=ch, control=91, value=48, time=0))
        tr.append(mido.Message("program_change", channel=ch, program=prog, time=0))  # on channel 10 this picks the standard drum kit
        now = 0
        for t, _, m in sorted(ev, key=lambda x: (x[0], x[1])):
            tr.append(m.copy(time=t - now)); now = t
    mf.save(path)
write(OUT + "/carol_of_the_bells.mid", 1)
write(OUT + "/render.mid", 3)
print("notes per loop:", len(notes), "length (s):", BARS * 3 * 60 / BPM)
