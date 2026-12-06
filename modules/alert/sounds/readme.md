# Alert sounds

The widget plays an alert **chime first, then the TTS voice clip** once the
chime ends. The repository ships one default chime, `notify.wav`, enabled out of
the box:

```json
"sound": { "enabled": true, "file": "notify.wav", "volume": 0.8 }
```

Drop your own audio file here and point the config at it (any name under this
folder):

```json
"sound": { "enabled": true, "file": "notify.mp3", "volume": 0.6 }
```

Supported extensions served by `/alert/sounds/:file`: `.mp3`, `.ogg`, `.wav`,
`.m4a`, `.flac`. Set `sound.enabled` to `false` to hear the voice clip
immediately instead. Only the default `notify.wav` is committed; other audio
files you drop here are git-ignored.

Note: browsers (and OBS) may block autoplay until the page has had one user
interaction. The visual alert always shows regardless, and if the chime cannot
start the voice clip still plays.
