"""Regenerate the web artwork from the supplied PNGs with ffmpeg and cwebp."""
import hashlib
import json
from pathlib import Path
import struct
import subprocess
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / 'art'
LIMITS = {
    'table': 1672, 'oven': 1672, 'oven_closed': 1672, 'check': 152, 'dough_sheet': 530, 'baking_tray': 670,
    'round_cutter': 270, 'dough_circle': 420, 'spoon_filling': 420, 'spoon_empty': 420,
}
FFMPEG = ['ffmpeg', '-y', '-nostdin', '-v', 'error']


def alpha_bounds(alpha, width, cutoff):
    cutoff_table = bytes(value if value >= cutoff else 0 for value in range(256))
    rows = []
    for offset in range(0, len(alpha), width):
        row = alpha[offset:offset + width].translate(cutoff_table)
        if any(row):
            rows.append((offset // width, row))
    return (min(width - len(row.lstrip(b'\0')) for _, row in rows), rows[0][0],
            max(len(row.rstrip(b'\0')) for _, row in rows), rows[-1][0] + 1)


def optimize(source, temporary):
    name = source.stem
    width, height = struct.unpack('>II', source.read_bytes()[16:24])
    pixels = bytearray(subprocess.check_output([
        *FFMPEG, '-i', str(source), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-',
    ]))
    alpha = pixels[3::4]
    bounds = [alpha_bounds(alpha, width, threshold) for threshold in (1, 16, 128, 240)]
    print(name, (width, height), bounds)
    left, top, right, bottom = bounds[1]
    left, top = max(0, left - 3), max(0, top - 3)
    right, bottom = min(width, right + 3), min(height, bottom + 3)
    if name.startswith('spoon_'):
        # Registered as a pair to keep the bowl fixed when it empties.
        left, top, right, bottom = 38, 15, 1766, 882
    if name == 'round_cutter':
        # Centre the crop on the metal ring itself.
        left, top, right, bottom = 272, 22, 1250, 992

    if name == 'check':
        left, top, right, bottom = 0, 0, width, height
    if name not in ('oven', 'oven_closed', 'table', 'check'):
        # Suppress isolated low-alpha edge remnants while retaining antialiasing.
        alpha_table = bytes(0 if value < 16 else round((value - 16) * 1.5)
                            if value < 48 else value for value in range(256))
        pixels[3::4] = alpha.translate(alpha_table)
        source = temporary / 'clean.png'
        subprocess.run([
            *FFMPEG, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{width}x{height}',
            '-i', '-', '-frames:v', '1', str(source),
        ], input=pixels, check=True)

    crop_width, crop_height = right - left, bottom - top
    if name == 'baking_tray':
        rotated = temporary / 'rotated.png'
        subprocess.run([
            *FFMPEG, '-i', str(source), '-vf',
            f'crop={crop_width}:{crop_height}:{left}:{top},transpose=clock',
            str(rotated),
        ], check=True)
        source = rotated
        left, top = 0, 0
        crop_width, crop_height = crop_height, crop_width

    scale = min(1, LIMITS.get(name, 290) / max(crop_width, crop_height))
    result_width, result_height = round(crop_width * scale), round(crop_height * scale)
    output = temporary / 'asset.webp'
    encoding = ['-lossless'] if name == 'check' else ['-q', '86']
    subprocess.run([
        'cwebp', '-quiet', *encoding, '-m', '6', '-crop',
        str(left), str(top), str(crop_width), str(crop_height),
        '-resize', str(result_width), str(result_height), str(source), '-o', str(output),
    ], check=True)
    data = output.read_bytes()
    filename = f'{name}.{hashlib.sha256(data).hexdigest()[:12]}.webp'
    (ART / 'assets' / filename).write_bytes(data)
    return [filename, result_width, result_height]


if __name__ == '__main__':
    (ART / 'assets').mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix='mince-art-') as directory:
        manifest = {image.stem: optimize(image, Path(directory))
                    for image in sorted((ROOT / 'images').glob('*.png'))}
    (ART / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
