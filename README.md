# Voice Pins

**Mark a moment in a voice message, jump back to it, and answer that exact part.**

Watch it: [dark](docs/demo-dark.mp4) · [light](docs/demo-light.mp4)

## Why
A voice message is easy to send and hard to return to. When one line matters, people scrub back and forth
to find it, then describe it in words. Voice Pins turns that moment into something you can name, replay and reply to.

## How it works
1. **Hold** the waveform. It stretches into a magnified glass strip.
2. **Snap.** Slide, and the playhead catches the start of a phrase after a pause.
3. **Pin.** Pick a suggestion or type your own name. The name field folds into a dot that drops onto the waveform.
4. **Jump.** Tap a pin to play from there. The header shows what is playing.
5. **Reply.** Drag a pin down. That slice of audio travels with your finger into your reply.
6. **Return.** Tap the quoted slice to play that moment. It stops where the slice ends.

Voice Pins is designed for any voice message, in private chats and groups. The sample scene shows a group.

## Details
- Tap outside the panel or press Escape to cancel. Hold a pin to remove it.
- Up to five pins per voice note. When space is tight, the pin in focus keeps its name and the others show the time.
- Light and dark themes. Amber marks pins in dark mode and raspberry in light mode.
- Reduced motion is respected. From a keyboard, Enter pins the current position and Delete removes a focused pin.
- Phrase detection reads audio amplitude on the device (`phraseStarts` in `src/core.js`). No audio is sent anywhere.

## Run it
Open `index.html` in a browser. No build step and no runtime dependencies.
It follows your system theme. Add `?theme=light` or `?theme=dark` to choose.
Touch devices use their own keyboard. On a computer, a drawn keyboard appears while you type
(`?kb=1` or `?kb=0` overrides this).

The repository ships with a synthetic waveform, so voice notes play silently. To load a recording
of about 40 to 60 seconds (needs ffmpeg and NumPy):

    python3 scripts/prepare_voice.py path/to/note.m4a

## Scope
- A standalone web implementation with a sample group chat. It is independent work, not affiliated with Telegram.
- Pins and replies last for the current session. Nothing is sent over a network.

## Quality
- Unit tests cover the core logic, and an automated suite runs the whole flow with simulated touch in Chromium.
- Checked by hand on an iPhone 13 with its own keyboard, in both themes.
- Both videos are rendered directly from this code.

## Develop
    node --test test/*.test.js        # core logic
    python3 scripts/touch_test.py     # whole flow by simulated touch
    python3 scripts/record.py dark    # renders docs/demo-dark.mp4 from index.html
    python3 scripts/record.py light   # renders docs/demo-light.mp4

Python tools need `playwright` (then `playwright install chromium`) and `numpy`. Rendering needs ffmpeg and the
Inter font. On Windows, use `python` (or a virtual environment's `.venv\Scripts\python`) where this says `python3`.

## Bringing it into Telegram
[PORTING.md](PORTING.md) is the integration spec: interaction rules, motion values, proposed Telegram Web A entry
points, engineering challenges and acceptance criteria. Code built into a telegram-tt fork has to follow its
GPL-3.0-or-later license.

## License
MIT, see [LICENSE](LICENSE). This covers the standalone code in this repository. Code built into Telegram Web A
would be a separate work under that project's GPL-3.0-or-later license.
