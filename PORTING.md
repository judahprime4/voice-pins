# Voice Pins: integration spec

Behaviour, motion and rules as built, followed by the proposed path into a Telegram client.
Values below are the ones in `src/app.js` and `src/core.js`. Distances are in the 720 x 900 scene.

## Interaction
| Step | Trigger | Result |
|---|---|---|
| Lift | Hold the waveform for 300 ms. Moving more than 8 px first cancels the hold. | Playback pauses. The waveform grows into a glass strip showing 9 seconds. |
| Aim | Slide. Each px of travel moves 0.085 s. | The playhead catches a phrase start within 0.9 s, with a short vibration where supported. |
| Name | Release. | Three suggestions, or a typed name of up to 20 characters. |
| Cancel | Tap outside the panel, or press Escape. | The glass closes into the waveform. That tap presses nothing else. |
| Pin | Choose or confirm a name. | The panel folds into a dot (starts after 210 ms, falls for 400 ms). |
| Jump | Tap a tag. | Plays from the pin. The header shows the pin name and time. |
| Quote | Drag a tag more than 9 px, then drop it near the composer. | The slice docks in the composer. Dropped elsewhere, it flies back. |
| Replay | Tap a quoted slice. | Plays that slice and stops where it ends. |
| Remove | Hold a tag for 520 ms, or focus it and press Delete. | A Remove button appears (the key removes at once). |

Keyboard: Enter on the focused waveform pins the current playback position.

## Rules and data
- A pin is `{ time, label }`. `time` is whole seconds. A new pin on the same second replaces the old one.
- Five pins per voice note. A sixth is refused with a message that says how to make room.
- Tags show full names while they fit. Otherwise only the pin in focus keeps its name and the rest show the time.
- A slice runs to the next phrase start more than 1.5 s later, and never longer than 10 s.
- Phrase start: a rise out of at least 0.3 s of quiet (level under 0.14), from amplitude sampled 20 times a second.

## Motion
All motion is driven by springs (`PinsCore.Spring`, given as stiffness / damping) on one clock.

| Surface | Spring |
|---|---|
| Glass position / size | 260 / 25, 270 / 26 |
| Waveform zoom | 190 / 26 |
| Chat scroll | 130 / 23 |
| Composer dock | 260 / 27 |
| Pin tag pop | 340 / 21 |
| Keyboard and composer lift | 230 / 29 |

Reduced motion: springs jump to their targets.

## Colour
| Token | Dark | Light |
|---|---|---|
| Pin | `#ffb547` (amber) | `#d62e68` (raspberry) |
| Text on pin colour | `#2b1a00` | `#ffffff` |
| Pin text on tinted tag | `#ffd08a` | `#9d1547` |
| Playback | `#4aa8ff` | `#0a84ff` |

## The drawn keyboard
`src/keyboard.js` shows typing on desktop and in video capture. It stays out of the port:
clients use the system keyboard, as this build already does on touch devices.

## Proposed integration: Telegram Web A (telegram-tt, GPL-3.0-or-later)
This section is the proposed design: where each part belongs and the engineering work involved.
Voice Pins is designed for any voice message, in private chats and groups; the standalone scene shows a group.
File paths refer to telegram-tt at commit `4566a14`.

| Need | Where to look |
|---|---|
| Waveform, seeking, where pins are drawn | `src/components/common/TrackRow.tsx` |
| Voice message wrapper | `src/components/common/Audio.tsx` |
| Bar drawing | `src/components/common/helpers/waveform.ts` |
| Decoding audio for phrase starts | `src/util/voiceWaveform.ts` |
| The docked slice | `src/components/common/Composer.tsx` |
| Encoding a slice as a voice message | `src/util/voiceRecording/oggOpusWriter.ts` |

### Engineering challenges
1. **The stored waveform is too coarse for the magnet.** It has 100 values per message (63 bytes), about
   two a second on a 48 s note, so it cannot show a 0.3 s pause. `voiceWaveform.ts` already decodes a voice
   file with `OfflineAudioContext` when a waveform is missing, capped at 10 minutes and 4 MB. Phrase detection
   needs its own pass over decoded audio, at 20 values a second, with a plain scrub when that is unavailable.
2. **Gestures compete.** `TrackRow` starts seeking as soon as the waveform is pressed, and its seek handler
   stops the event to prevent Slide-to-Reply. Hold, seek, swipe to reply and the message menu need one clear
   arbitration. Test this first, on a phone.
3. **Replying with a slice of audio.** Telegram has no message type that quotes part of another message's
   audio, and a client alone cannot add one. Proposed approach: cut the slice from the decoded audio, encode it
   with `oggOpusWriter.ts`, and send it as a voice message replying to the original. Every client would then
   play exactly that moment. It re-posts the speaker's voice, so the interface should make that clear.
   Fallback: a normal reply whose text starts with the time, which Web A already links to the replied media
   (`selectMessageTimestampableDuration`). The fallback links to the moment but carries no audio.
4. **Where pins live.** Start with private pins stored on the device. Shared pins need a product decision
   and, to sync properly, server support. `encode` and `decode` in `core.js` are a plain-text fallback.
5. **One set of rules.** The phrase, snap and pin rules should come from the same `core.js` in both versions,
   covered by the same tests, so the two cannot drift apart.

## Acceptance criteria for the port
- Tap still seeks, swipe still replies, and the message menu still opens.
- A hold lifts the strip. Release names. Outside tap or Escape cancels with nothing saved.
- With no decoded audio, pinning still works without the magnet.
- Pins survive a reload on the same device.
- A slice reply plays the same moment in other Telegram clients.
- Both themes, reduced motion, and a screen reader label on each pin.
- Checked on a physical iPhone and Android phone, with the system keyboard open.

## Decisions still open
- Are pins private, or visible to the whole chat? If visible, who can add and remove them?
- Do channels and large groups allow shared pins?
- How should very long voice notes show many phrases?
- Right-to-left layouts have not been designed.
