#!/usr/bin/env python3
"""Generates the extension icons: an indigo rounded square with a two-dot
"translation pair" mark. Supersampled 4x for clean antialiasing. No external
dependencies."""

import os
import struct
import zlib

SUPERSAMPLE = 4

TOP = (0x6d, 0x7d, 0xff)
BOTTOM = (0x47, 0x58, 0xf0)


def lerp(a, b, t):
    return a + (b - a) * t


def in_rounded_rect(x, y, s, r):
    cx = min(max(x, r), s - r)
    cy = min(max(y, r), s - r)
    dx = x - cx
    dy = y - cy
    return dx * dx + dy * dy <= r * r


def in_circle(x, y, cx, cy, r):
    dx = x - cx
    dy = y - cy
    return dx * dx + dy * dy <= r * r


def render(size):
    s = size * SUPERSAMPLE
    radius = s * 0.235
    ca = (s * 0.415, s * 0.43, s * 0.165)
    cb = (s * 0.635, s * 0.615, s * 0.115)
    rows = []
    for y in range(s):
        t = y / (s - 1)
        base = (lerp(TOP[i], BOTTOM[i], t) for i in range(3))
        base = tuple(base)
        row = []
        for x in range(s):
            if not in_rounded_rect(x + 0.5, y + 0.5, s, radius):
                row.append((0, 0, 0, 0))
            elif in_circle(x + 0.5, y + 0.5, *ca):
                row.append((0xff, 0xff, 0xff, 0xff))
            elif in_circle(x + 0.5, y + 0.5, *cb):
                row.append((0xff, 0xff, 0xff, 0xe6))
            else:
                row.append((*base, 0xff))
        rows.append(row)
    return rows


def downsample(rows, size):
    out = []
    for y in range(size):
        out_row = []
        for x in range(size):
            r = g = b = a = 0
            for dy in range(SUPERSAMPLE):
                for dx in range(SUPERSAMPLE):
                    px = rows[y * SUPERSAMPLE + dy][x * SUPERSAMPLE + dx]
                    r += px[0] * px[3]
                    g += px[1] * px[3]
                    b += px[2] * px[3]
                    a += px[3]
            count = SUPERSAMPLE * SUPERSAMPLE
            if a == 0:
                out_row.append((0, 0, 0, 0))
            else:
                out_row.append((round(r / a), round(g / a), round(b / a), round(a / count)))
        out.append(out_row)
    return out


def write_png(path, pixels, size):
    raw = b"".join(
        b"\x00" + bytes(v for px in row for v in px) for row in pixels
    )

    def chunk(tag, data):
        body = tag + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )
    with open(path, "wb") as f:
        f.write(png)


def main():
    icons_dir = os.path.join(os.path.dirname(__file__), "..", "icons")
    os.makedirs(icons_dir, exist_ok=True)
    for size in (16, 32, 48, 128):
        pixels = downsample(render(size), size)
        out = os.path.join(icons_dir, f"icon{size}.png")
        write_png(out, pixels, size)
        print(f"wrote {os.path.normpath(out)} ({size}x{size})")


if __name__ == "__main__":
    main()
