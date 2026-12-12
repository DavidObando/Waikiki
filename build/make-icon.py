#!/usr/bin/env python3
"""Generates the Waikiki app icon (PNG + ICO) with no third-party dependencies.

Usage: python3 build/make-icon.py
Writes src/Waikiki.App/Resources/waikiki.png (1024) and waikiki.ico (16..256).
macOS .icns is produced from the PNG by build/build-macos.sh (sips + iconutil).

Theme B — "HEX CORE // A.T. FIELD": deep obsidian squircle with a faint honeycomb grid,
double-lined glowing amber hexagon containment frame, cardinal reticle ticks, and a
warm-ivory chamfered Yoto smart card containing a glowing amber play triangle.
"""
import math, os, struct, zlib

OUT = os.path.join(os.path.dirname(__file__), "..", "src", "Waikiki.App", "Resources")

SQRT3 = math.sqrt(3.0)
INV_SQRT2 = 1.0 / math.sqrt(2.0)
HEX_KX = -0.8660254037844386
HEX_KY = 0.5


def clamp(v, lo, hi):
    return lo if v < lo else (hi if v > hi else v)


def smoothstep(edge0, edge1, x):
    t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def sd_rounded_box(px, py, cx, cy, hx, hy, r):
    qx = abs(px - cx) - hx + r
    qy = abs(py - cy) - hy + r
    ax = qx if qx > 0.0 else 0.0
    ay = qy if qy > 0.0 else 0.0
    m = qx if qx > qy else qy
    return math.hypot(ax, ay) + (m if m < 0.0 else 0.0) - r


def sd_flat_hex(px, py, cx, cy, radius):
    x = abs(px - cx)
    y = abs(py - cy)
    h = radius * 0.8660254037844386
    dk = HEX_KX * x + HEX_KY * y
    if dk < 0.0:
        x -= 2.0 * dk * HEX_KX
        y -= 2.0 * dk * HEX_KY
    half_r = 0.5 * radius
    cx_clamped = -half_r if x < -half_r else (half_r if x > half_r else x)
    dx = x - cx_clamped
    dy = y - h
    return math.hypot(dx, dy) * (1.0 if dy > 0.0 else -1.0)


def sd_hex_grid(px, py, s):
    wx = 3.0 * s
    wy = SQRT3 * s
    gx1 = round((px - 0.5) / wx) * wx + 0.5
    gy1 = round((py - 0.5) / wy) * wy + 0.5
    d1_sq = (px - gx1) ** 2 + (py - gy1) ** 2
    ox = 0.5 + 1.5 * s
    oy = 0.5 + 0.5 * wy
    gx2 = round((px - ox) / wx) * wx + ox
    gy2 = round((py - oy) / wy) * wy + oy
    d2_sq = (px - gx2) ** 2 + (py - gy2) ** 2
    if d1_sq <= d2_sq:
        return abs(sd_flat_hex(px, py, gx1, gy1, s))
    return abs(sd_flat_hex(px, py, gx2, gy2, s))


def sd_triangle(px, py, ax, ay, bx, by, cx, cy):
    e0x, e0y = bx - ax, by - ay
    e1x, e1y = cx - bx, cy - by
    e2x, e2y = ax - cx, ay - cy
    v0x, v0y = px - ax, py - ay
    v1x, v1y = px - bx, py - by
    v2x, v2y = px - cx, py - cy
    t0 = clamp((v0x * e0x + v0y * e0y) / (e0x * e0x + e0y * e0y), 0.0, 1.0)
    t1 = clamp((v1x * e1x + v1y * e1y) / (e1x * e1x + e1y * e1y), 0.0, 1.0)
    t2 = clamp((v2x * e2x + v2y * e2y) / (e2x * e2x + e2y * e2y), 0.0, 1.0)
    pq0x, pq0y = v0x - e0x * t0, v0y - e0y * t0
    pq1x, pq1y = v1x - e1x * t1, v1y - e1y * t1
    pq2x, pq2y = v2x - e2x * t2, v2y - e2y * t2
    s = 1.0 if (e0x * e2y - e0y * e2x) > 0.0 else -1.0
    d0 = pq0x * pq0x + pq0y * pq0y
    d1 = pq1x * pq1x + pq1y * pq1y
    d2 = pq2x * pq2x + pq2y * pq2y
    c0 = s * (v0x * e0y - v0y * e0x)
    c1 = s * (v1x * e1y - v1y * e1x)
    c2 = s * (v2x * e2y - v2y * e2x)
    d_min = d0 if d0 < d1 else d1
    if d2 < d_min:
        d_min = d2
    c_min = c0 if c0 < c1 else c1
    if c2 < c_min:
        c_min = c2
    return -math.sqrt(d_min) if c_min > 0.0 else math.sqrt(d_min)


def eval_base_quadrant(size):
    half = (size + 1) // 2
    aa = 0.85 / size
    min_hw = 0.55 / size
    hw_out = max(0.0072, min_hw)
    hw_in = max(0.0056, min_hw * 0.85)
    exp = math.exp
    hypot = math.hypot
    quad = [None] * half
    for y in range(half):
        py = (y + 0.5) / size
        row = [None] * half
        for x in range(half):
            px = (x + 0.5) / size
            d_sq = sd_rounded_box(px, py, 0.5, 0.5, 0.5, 0.5, 0.225)
            alpha = smoothstep(aa, -aa, d_sq)
            if alpha <= 0.0:
                row[x] = (0.0, 0.0, 0.0, 0.0)
                continue

            rad = hypot(px - 0.5, py - 0.5)
            vig = clamp(1.0 - rad * 1.35, 0.0, 1.0)
            r = 8.0 + 10.0 * vig
            g = 9.0 + 5.0 * vig
            b = 11.0 + 2.0 * vig

            if size >= 48:
                d_grid = sd_hex_grid(px, py, 0.056)
                grid_cov = smoothstep(0.0022 + aa, 0.0022 - aa, d_grid)
                if grid_cov > 0.0:
                    g_str = grid_cov * (0.085 + 0.055 * (1.0 - vig))
                    r += 240.0 * g_str
                    g += 135.0 * g_str
                    b += 36.0 * g_str

            d_hex_out = abs(sd_flat_hex(px, py, 0.5, 0.5, 0.405))
            d_hex_in = abs(sd_flat_hex(px, py, 0.5, 0.5, 0.358))
            d_hex = d_hex_out if d_hex_out < d_hex_in else d_hex_in

            d_top = sd_rounded_box(abs(px - 0.5), py, 0.0135, 0.075, 0.0052, 0.037, 0.002)
            d_left = sd_rounded_box(px, abs(py - 0.5), 0.052, 0.0135, 0.025, 0.0052, 0.002)
            d_tick = d_top if d_top < d_left else d_left
            d_hud = d_hex if d_hex < d_tick else d_tick

            glow_wide = exp(-d_hud * 19.0) * 0.30
            glow_tight = exp(-d_hud * 64.0) * 0.52
            r += 240.0 * glow_wide + 255.0 * glow_tight
            g += 106.0 * glow_wide + 150.0 * glow_tight
            b += 18.0 * glow_wide + 42.0 * glow_tight

            hw_hex = hw_out if d_hex_out <= d_hex_in else hw_in
            hex_cov = smoothstep(hw_hex + aa, hw_hex - aa, d_hex)
            hex_core = smoothstep(hw_hex * 0.45 + aa, hw_hex * 0.45 - aa, d_hex)
            tick_cov = smoothstep(aa, -aa, d_tick)
            tick_core = smoothstep(-0.001 + aa, -0.0025 - aa, d_tick)

            line_cov = hex_cov if hex_cov > tick_cov else tick_cov
            core_cov = hex_core if hex_core > tick_core else tick_core
            if line_cov > 0.0:
                r = r * (1.0 - line_cov) + 248.0 * line_cov
                g = g * (1.0 - line_cov) + 144.0 * line_cov
                b = b * (1.0 - line_cov) + 38.0 * line_cov
            if core_cov > 0.0:
                c = core_cov * 0.55
                r = r * (1.0 - c) + 255.0 * c
                g = g * (1.0 - c) + 216.0 * c
                b = b * (1.0 - c) + 148.0 * c

            d_rim = abs(d_sq + 0.004)
            rim_cov = smoothstep(0.003 + aa, 0.003 - aa, d_rim)
            if rim_cov > 0.0:
                r += 62.0 * rim_cov
                g += 50.0 * rim_cov
                b += 38.0 * rim_cov

            row[x] = (r, g, b, alpha)
        quad[y] = row
    return quad


def emblem(px, py):
    if px < 0.25 or px > 0.75 or py < 0.22 or py > 0.78:
        return None
    l, t, r, b = 0.344, 0.302, 0.656, 0.698
    d_rect = sd_rounded_box(px, py, 0.5 * (l + r), 0.5 * (t + b), 0.5 * (r - l), 0.5 * (b - t), 0.018)
    d_chamfer = ((px - r) + (t - py) + 0.095) * INV_SQRT2
    d_card_solid = d_rect if d_rect > d_chamfer else d_chamfer
    d_card = abs(d_card_solid + 0.0125) - 0.0125

    d_t1 = sd_rounded_box(px, py, 0.464, 0.628, 0.0072, 0.022, 0.003)
    d_t2 = sd_rounded_box(px, py, 0.500, 0.628, 0.0072, 0.022, 0.003)
    d_t3 = sd_rounded_box(px, py, 0.536, 0.628, 0.0072, 0.022, 0.003)
    d_ivory = min(d_card, d_t1, d_t2, d_t3)

    d_play = sd_triangle(px, py, 0.440, 0.398, 0.440, 0.562, 0.592, 0.480) - 0.007
    return (d_ivory, d_play)


def render(size):
    quad = eval_base_quadrant(size)
    aa = 0.85 / size
    exp = math.exp
    rows = []
    for y in range(size):
        py = (y + 0.5) / size
        qy = y if y < size - 1 - y else size - 1 - y
        qrow = quad[qy]
        row = bytearray(size * 4)
        for x in range(size):
            px = (x + 0.5) / size
            qx = x if x < size - 1 - x else size - 1 - x
            r, g, b, alpha = qrow[qx]
            if alpha <= 0.0:
                continue
            em = emblem(px, py)
            if em is not None:
                d_ivory, d_amber = em
                if d_amber < 0.14:
                    da = d_amber if d_amber > 0.0 else 0.0
                    gw = exp(-da * 26.0) * 0.30
                    gt = exp(-da * 80.0) * 0.44
                    r += 240.0 * gw + 255.0 * gt
                    g += 108.0 * gw + 152.0 * gt
                    b += 18.0 * gw + 42.0 * gt
                if d_ivory < 0.08:
                    di = d_ivory if d_ivory > 0.0 else 0.0
                    gi = exp(-di * 40.0) * 0.14
                    r += 245.0 * gi
                    g += 165.0 * gi
                    b += 80.0 * gi

                if d_amber < aa:
                    cov = smoothstep(aa, -aa, d_amber)
                    core = smoothstep(-0.0015 + aa, -0.0055 - aa, d_amber)
                    r = r * (1.0 - cov) + (248.0 + 7.0 * core) * cov
                    g = g * (1.0 - cov) + (140.0 + 48.0 * core) * cov
                    b = b * (1.0 - cov) + (36.0 + 42.0 * core) * cov

                if d_ivory < aa:
                    cov = smoothstep(aa, -aa, d_ivory)
                    r = r * (1.0 - cov) + 244.0 * cov
                    g = g * (1.0 - cov) + 232.0 * cov
                    b = b * (1.0 - cov) + 214.0 * cov

            idx = x * 4
            row[idx] = 255 if r >= 255.0 else (0 if r <= 0.0 else int(r))
            row[idx + 1] = 255 if g >= 255.0 else (0 if g <= 0.0 else int(g))
            row[idx + 2] = 255 if b >= 255.0 else (0 if b <= 0.0 else int(b))
            row[idx + 3] = 255 if alpha >= 1.0 else int(255.0 * alpha)
        rows.append(bytes(row))
    return rows


def png_bytes(size):
    raw = b"".join(b"\x00" + r for r in render(size))

    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def ico_bytes(sizes):
    images = [(s, png_bytes(s)) for s in sizes]
    header = struct.pack("<HHH", 0, 1, len(images))
    offset = 6 + 16 * len(images)
    entries, blobs = b"", b""
    for s, data in images:
        entries += struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
        blobs += data
    return header + entries + blobs


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "waikiki.png"), "wb") as f:
        f.write(png_bytes(1024))
    with open(os.path.join(OUT, "waikiki.ico"), "wb") as f:
        f.write(ico_bytes([16, 24, 32, 48, 64, 128, 256]))
    print("wrote", os.path.normpath(OUT))
