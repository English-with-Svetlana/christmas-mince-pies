"""Build the static GitHub Pages payload from the local sources."""
import hashlib
import json
from pathlib import Path
import shutil

root = Path(__file__).resolve().parent.parent
output = root / 'dist'
fingerprints = output / 'assets'
fingerprints.mkdir(parents=True, exist_ok=True)
manifest = json.loads((root / 'art/manifest.json').read_text())
for filename, _, _ in manifest.values():
    shutil.copyfile(root / 'art/assets' / filename, fingerprints / filename)

def fingerprint(filename, data=None):
    source = root / 'src' / filename
    if data is None:
        data = source.read_bytes()
    checksum = hashlib.sha256(data).hexdigest()[:12]
    fingerprinted = f'{source.stem}.{checksum}{source.suffix}'
    (fingerprints / fingerprinted).write_bytes(data)
    return fingerprinted

js = fingerprint('game.js')
fraunces = fingerprint('fonts/fraunces-latin.woff2')
font_license = fingerprint('fonts/OFL.txt')
stylesheet = (root / 'src/game.css').read_text().replace('{{FRAUNCES}}', fraunces)
css = fingerprint('game.css', stylesheet.encode())
template = (root / 'src/index.html').read_text()
release = hashlib.sha256(json.dumps([js, css, font_license, manifest, template]).encode()).hexdigest()[:16]
preloads = '\n'.join(
    f'<link rel="preload" as="image" href="./assets/{manifest[name][0]}">'
    for name in ('table', 'dough_sheet', 'baking_tray', 'round_cutter', 'dough_circle', 'check')
)
html = (template.replace('{{JS}}', js)
        .replace('{{CSS}}', css)
        .replace('{{PRELOADS}}', preloads)
        .replace('{{ASSETS}}', json.dumps(manifest, separators=(',', ':')))
        .replace('{{RELEASE}}', json.dumps(release)))

# Preserve earlier immutable files for browsers still holding older HTML.
for filename, content in [('index.html', html), ('release.json', json.dumps({'id': release}))]:
    temporary = output / (filename + '.tmp')
    temporary.write_text(content)
    temporary.replace(output / filename)
(output / '.nojekyll').touch()
print(f'Built {release} in {output}')

# This entry page is served only by the local preview server.
local_preview = root / '.preview'
local_preview.mkdir(exist_ok=True)
preview = (root / 'src/oven-preview.html').read_text()
preview = (preview.replace('{{JS}}', js)
           .replace('{{CSS}}', css)
           .replace('{{ASSETS}}', json.dumps(manifest, separators=(',', ':'))))
temporary = local_preview / 'oven.html.tmp'
temporary.write_text(preview)
temporary.replace(local_preview / 'oven.html')
