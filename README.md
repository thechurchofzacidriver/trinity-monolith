# TRINITY MONOLITH P1.2 — Industrial Hardware Edition

Independent open-source live instrument inspired by Dieter Rams industrial design and AlphaTheta / Pioneer DJ TORAIZ & XDJ hardware *(no affiliation or endorsement)*.

## Highlights
- **v3 Industrial Aesthetic:** Matte Macadamia ceramic plates (`#fbf0d8`) + Cool Blue anodized recessed mixer (`#113047`) + Light Grayish engraved scales (`#739ab9`) + **Coral live-action accents (`#e86f51`)** + Redwood record/mute/clip (`#b02a29`) + Burnt Umber shadows (`#6d120b`).
- **Luminous 60fps BEAT FX Vector Pad:** Silky Coral/Macadamia ribbon motion trail, concentric expanding sonic ripples, radial bezel glow, and direct X/Y control of Cutoff & Resonance.
- **Precision Graduated SVG Scales:** Circular tick rings on all knobs, `−∞` to `+6 dB` EQ ticks, and dual-sided `10` to `0` scales flanking every vertical mixer fader.
- **Full AudioWorklet DSP & 64-Step Sequencer:** 4-voice PolyBLEP synth, nonlinear 4-pole `tanh` ladder filter, sample-accurate event queue, post-fader live FX send routing, true EQ kill curve, working `SOLO` / `MUTE` / `TAP` / `LEN ×2`.
- **Single-File Build:** Run `python3 scripts/build-single-file.py`.

## P1.2
Note editor (tap/drag), scenes switch on the bar (hold to store), persistent pad samples, REC OUT, hi-hat choke, 2x oversampled drive.

## P1.2
Real ARP (hold keys), stronger synth drive, glide, step ratchet (long-press / right-click), slip loop-roll, 16-way equal slicing, MIDI clock out, per-channel headphone CUE (Chrome/Edge, second output).

## LAB (P1.2)
Tape echo, lo-fi, rain/vinyl atmos, shadow notes, humanize and per-step nudge, one-bar resample to pad, MIDI note out, 8 voices.

## STUDIO (P1.2)
Free looper with overdub (60 s), live mic on CH4, flanger, phaser, dark reverb, drum smash, synth sustain, granular pitch/speed, manual chop.

## Run
Open the GitHub Pages site (Settings → Pages → `main` / `docs`), or serve locally: `python3 -m http.server -d docs`.
