# Color Wipe

A small HTML5 puzzle demo. Swipe toward one side of the tower to pull every
piece of the magnet's color in the top layer that way. Pieces with a free lane
slide out of that side together; the ones with something in the way stay stuck.
A layer has to be emptied before the one under its floor plate comes into play.
Clear the goals before you run out of moves.

**Play:** https://senihyildirim.github.io/color-wipe/

Three levels: Easy, Medium and Hard.

## Run locally

The game is plain static files with no build step. ES modules do not load from
`file://`, so start the small local server:

```
python serve.py
```

Then open http://localhost:8765.

## Handy URLs

- `?level=1` … `?level=3` starts a level directly.
- `?sim=1` runs the level-tuning bot and prints how many pulls each level needs.

## Credits

- [three.js](https://threejs.org) (MIT), vendored in `vendor/three`.
- [Fredoka](https://fonts.google.com/specimen/Fredoka) font (OFL), vendored in `vendor/fonts`.

All models are generated in code (`src/models.js`) and all sounds are
synthesized with WebAudio (`src/audio.js`).
