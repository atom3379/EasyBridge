# Alert templates

The OBS browser source ships two built-in layouts, selected by the `template`
field in `../config/alert.config.json`:

| `template` | Layout |
| --- | --- |
| `classic` | Donator name and amount with an accent rule on the left |
| `banner` | Wider bottom bar for a donation ticker feel |

The alias that a value maps to is the `data-template` attribute on the alert
card in `../browser-source/index.html`. Unknown values fall back to `classic`.

To add a layout, copy the `.alert` rules in `../browser-source/index.html`,
give them a new `[data-template="your-name"]` block and set `template` in the
config. Everything here is plain HTML/CSS/JS, so no build step is required.
