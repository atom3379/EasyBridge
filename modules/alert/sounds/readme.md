# Alert sounds

Drop your own audio file here and point the config at it:

```json
"sound": { "enabled": true, "file": "notify.mp3", "volume": 0.6 }
```

Supported extensions served by `/alert/sounds/:file`: `.mp3`, `.ogg`, `.wav`,
`.m4a`, `.flac`. No audio is committed with the repository; add your own.

Note: browsers (and OBS) may block autoplay until the page has had one user
interaction. The visual alert always shows regardless.
