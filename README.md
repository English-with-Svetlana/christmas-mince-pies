# Christmas mince pie cooking game

Run the static build and preview from the project directory.

```sh
python3 tools/build.py
python3 tools/preview.py
```

Open [the local preview](http://127.0.0.1:8765/). The game scales to a 16:9 iframe and fits inside other window shapes proportionally. The first cut starts a new game and enables sound. Reload to play again. Use the [local oven preview](http://127.0.0.1:8765/oven-preview.html) to hear the final baking sequence after a single click. The preview page is served locally and lives outside the Pages payload.

## Artwork

The supplied PNGs are in `images/`. The browser uses the fingerprinted WebP derivatives and manifest in `art/`. After changing a source image, regenerate them with `python3 tools/optimize-art.py` using FFmpeg and `cwebp`, then rebuild. The crop includes the visible edges, registers both spoon images against each other, and rotates the tray. All sound is synthesized with Web Audio.

## Release updates

GitHub Pages serves `docs/` from `main`. For an approved release, run `python3 tools/build.py`, then copy the generated production files with `cp -R dist/. docs/`. Commit the updated `docs/` files together. Keep prior published fingerprinted assets in `docs/assets/` while cached HTML or an active game may still refer to them.

The local server sends revalidation headers for HTML and the release manifest, and immutable headers for fingerprinted assets. The Pages delivery layer controls its own response headers and propagation. The game checks the same-origin release manifest with a fresh query before play and periodically while idle. An idle iframe can refresh itself with a cache-busting query once an update becomes visible. A game in progress stays on the release it started with. There is no service worker.
