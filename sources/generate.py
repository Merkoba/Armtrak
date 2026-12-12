"""
Generates the vector sprites (ships, lasers, charges, bigs, mines, warps, explosions, flames, spores, safe zones)
as SVGs straight into public/img/<kind>/, where the game loads and rasterizes them. Everything points "up"
(nose/head at the top). Also renders the favicon set into public/ (this part needs ImageMagick).

Usage: python3 sources/generate.py
"""

import math
import os
import random
import subprocess

ROOT = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(ROOT, "..", "public")
C = 48

PAL = {
    # name: (dark, mid, light, outline)
    "white": ("#5d6f8c", "#c9d6ea", "#ffffff", "#1b2233"),
    "blue": ("#14306e", "#2f7de0", "#9fd0ff", "#0a1430"),
    "red": ("#4a0508", "#b3141c", "#ff6a4a", "#1e0204"),
    "gold": ("#5a3a08", "#d79a1c", "#ffe27a", "#241602"),
    "cream": ("#6b5520", "#d9c27a", "#fff4c8", "#2a2008"),
    "slate": ("#221d34", "#51497a", "#b0a4e8", "#07060c"),
    "purple": ("#2a1150", "#6a3cc0", "#c3a2ff", "#100620"),
    "indigo": ("#1a1a5a", "#4a4ad0", "#a8b0ff", "#08082a"),
    "green": ("#1f3a06", "#6fa514", "#d8f060", "#0c1802"),
    "olive": ("#2c2e10", "#6f7232", "#c7c87a", "#121306"),
    "silver": ("#3e434e", "#a8afbc", "#f2f5fa", "#14161c"),
    "steel": ("#1c2430", "#4f6072", "#a6b8cc", "#0a0e14"),
    "violet": ("#3a1e5a", "#8a5ac8", "#d8b8ff", "#160a26"),
    "tan": ("#4a3818", "#a8864a", "#ecd39a", "#1e160a"),
    "dark": ("#0c0c12", "#2a2a36", "#5a5a70", "#000000"),
    "pink": ("#5a0a40", "#e040a8", "#ffc0ee", "#2a0420"),
}

GLOW = {
    "cyan": ("#ffffff", "#8ff4ff", "#18a8d8"),
    "orange": ("#ffffff", "#ffd060", "#ff4a10"),
    "yellow": ("#ffffff", "#fff27a", "#c8b000"),
    "lime": ("#ffffff", "#e8ff7a", "#5ac800"),
    "red": ("#ffffff", "#ff8a7a", "#e00010"),
    "pink": ("#ffffff", "#ffa0e8", "#e020a0"),
    "violet": ("#ffffff", "#d0a0ff", "#7a30e0"),
}


def defs():
    # Shared gradients for every palette and glow color
    out = ['<filter id="blur" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="2.2"/></filter>']
    out.append('<filter id="soft" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="0.8"/></filter>')

    for k, (d, m, l, o) in PAL.items():
        out.append(
            f'<linearGradient id="{k}_h" x1="0" x2="1"><stop offset="0" stop-color="{d}"/>'
            f'<stop offset="0.32" stop-color="{m}"/><stop offset="0.5" stop-color="{l}"/>'
            f'<stop offset="0.68" stop-color="{m}"/><stop offset="1" stop-color="{d}"/></linearGradient>'
        )

        out.append(
            f'<linearGradient id="{k}_v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{l}"/>'
            f'<stop offset="0.45" stop-color="{m}"/><stop offset="1" stop-color="{d}"/></linearGradient>'
        )

        out.append(
            f'<radialGradient id="{k}_r" cx="0.38" cy="0.32" r="0.7"><stop offset="0" stop-color="{l}"/>'
            f'<stop offset="0.5" stop-color="{m}"/><stop offset="1" stop-color="{d}"/></radialGradient>'
        )

    for k, (a, b, c) in GLOW.items():
        out.append(
            f'<radialGradient id="g_{k}"><stop offset="0" stop-color="{a}"/><stop offset="0.3" stop-color="{b}"/>'
            f'<stop offset="1" stop-color="{c}" stop-opacity="0"/></radialGradient>'
        )

    return "<defs>" + "".join(out) + "</defs>"


def fmt(n):
    return f"{n:g}"


def mir(x):
    return 2 * C - x


def sym(start, segs):
    # Build a closed path symmetric around x=48 from the right half outline.
    # segs: ("L", x, y) | ("Q", cx, cy, x, y) | ("C", c1x, c1y, c2x, c2y, x, y)
    pts = [start]
    parts = [f"M{fmt(start[0])} {fmt(start[1])}"]

    for s in segs:
        parts.append(s[0] + " ".join(fmt(v) for v in s[1:]))
        pts.append((s[-2], s[-1]))

    # Walk back along the mirrored left side, reversing each segment
    for i in range(len(segs) - 1, -1, -1):
        s = segs[i]
        p0 = pts[i]

        if s[0] == "L":
            parts.append(f"L{fmt(mir(p0[0]))} {fmt(p0[1])}")
        elif s[0] == "Q":
            parts.append(f"Q{fmt(mir(s[1]))} {fmt(s[2])} {fmt(mir(p0[0]))} {fmt(p0[1])}")
        elif s[0] == "C":
            parts.append(
                f"C{fmt(mir(s[3]))} {fmt(s[4])} {fmt(mir(s[1]))} {fmt(s[2])} {fmt(mir(p0[0]))} {fmt(p0[1])}"
            )

    return " ".join(parts) + "Z"


def poly(*pts):
    return "M" + " L".join(f"{fmt(x)} {fmt(y)}" for x, y in pts) + "Z"


def shape(d, pal, kind="h", sw=2.4):
    o = PAL[pal][3]
    return f'<path d="{d}" fill="url(#{pal}_{kind})" stroke="{o}" stroke-width="{sw}" stroke-linejoin="round"/>'


def pair(inner):
    # Draw content on the right and its mirror on the left
    return inner + f'<g transform="translate(96 0) scale(-1 1)">{inner}</g>'


def glow(x, y, rx, ry, color, blur=True):
    f = ' filter="url(#blur)"' if blur else ""
    core = f'<ellipse cx="{x}" cy="{y}" rx="{rx * 0.45:g}" ry="{ry * 0.45:g}" fill="url(#g_{color})"/>'
    return f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="url(#g_{color})"{f}/>' + core


def canopy(x, y, rx, ry, pal="blue"):
    o = PAL[pal][3]
    return (
        f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="url(#{pal}_r)" stroke="{o}" stroke-width="1.4"/>'
        f'<ellipse cx="{x - rx * 0.3:g}" cy="{y - ry * 0.35:g}" rx="{rx * 0.3:g}" ry="{ry * 0.25:g}" fill="#fff" opacity="0.75"/>'
    )


def line(d, color, w=1.6, op=1.0):
    return f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w}" stroke-linecap="round" opacity="{op}"/>'


def light(x, y, color, r=2.2):
    return f'<circle cx="{x}" cy="{y}" r="{r * 2.2:g}" fill="url(#g_{color})" filter="url(#soft)"/><circle cx="{x}" cy="{y}" r="{r * 0.6:g}" fill="#fff"/>'


def nozzle(x, y, w=8, h=5, fill="#26262e"):
    return f'<rect x="{x - w / 2:g}" y="{y}" width="{w}" height="{h}" rx="1.5" fill="{fill}" stroke="#000" stroke-width="1"/>'


ships = {}

# 1 Arrow: white/blue forward-swept interceptor
ships[1] = (
    glow(42, 84, 6, 9, "cyan") + glow(54, 84, 6, 9, "cyan")
    + shape(sym((48, 6), [("L", 54, 22), ("L", 56, 40), ("L", 80, 56), ("L", 86, 72), ("L", 62, 66), ("L", 58, 78), ("L", 48, 80)]), "white")
    + pair(shape(poly((62, 50), (80, 60), (84, 70), (64, 64)), "blue", "v", 1.4))
    + pair('<rect x="82" y="44" width="4" height="18" rx="1" fill="#2a3a5a" stroke="#0a1430" stroke-width="1"/>')
    + line("M48 40 L48 74", "#5d6f8c", 1.4)
    + pair(line("M56 44 L70 54", "#5d6f8c", 1.2))
    + canopy(48, 30, 4.5, 9)
    + nozzle(42, 77) + nozzle(54, 77)
    + pair(light(84, 42, "cyan", 1.6))
)

# 2 Crab: red pincer brawler with a molten core
ships[2] = (
    glow(48, 82, 10, 10, "orange")
    + pair(shape("M58 40 C78 34 86 14 72 4 L66 10 C74 20 68 30 56 32 Z", "red", "v"))
    + pair(shape(poly((62, 52), (86, 58), (84, 64), (62, 64)), "red", "v", 1.6))
    + pair(shape(poly((60, 64), (80, 76), (76, 80), (58, 70)), "red", "v", 1.6))
    + shape(sym((48, 26), [("C", 62, 26, 66, 42, 66, 54), ("C", 66, 68, 58, 78, 48, 78)]), "red")
    + glow(48, 56, 10, 10, "yellow", False)
    + f'<circle cx="48" cy="56" r="5" fill="#fff6c0"/>'
    + pair(line("M54 34 Q60 46 58 70", "#4a0508", 1.4))
    + pair(light(56, 34, "yellow", 1.4))
)

# 3 Spire: dark tri-engine with a tall needle prow
ships[3] = (
    glow(48, 84, 6, 9, "cyan") + glow(30, 82, 5, 8, "cyan") + glow(66, 82, 5, 8, "cyan")
    + pair(shape(poly((54, 46), (68, 48), (74, 62), (70, 76), (60, 74), (56, 66)), "slate", "v"))
    + shape(sym((48, 4), [("L", 52, 18), ("L", 54, 38), ("L", 56, 72), ("L", 52, 80), ("L", 48, 80)]), "slate")
    + "".join(line(f"M{48 - w} {y} L{48 + w} {y}", "#8a7fb0", 1.4) for y, w in [(18, 3.5), (26, 4.5), (34, 5)])
    + nozzle(48, 79, 7, 4) + nozzle(66, 75, 6, 4) + nozzle(30, 75, 6, 4)
    + canopy(48, 48, 4, 6, "violet")
    + pair(light(72, 58, "cyan", 1.3))
)

# 4 Bastion: red stepped-armor heavy with a big afterburner
ships[4] = (
    glow(48, 84, 12, 11, "orange")
    + shape(sym((48, 8), [("L", 58, 12), ("L", 60, 26), ("L", 74, 30), ("L", 78, 46), ("L", 88, 52), ("L", 86, 66), ("L", 70, 68), ("L", 64, 78), ("L", 48, 80)]), "red")
    + pair(line("M60 26 L60 64", "#4a0508", 1.4))
    + pair(line("M74 30 L76 66", "#4a0508", 1.4))
    + pair(shape(poly((78, 52), (86, 56), (85, 62), (76, 60)), "gold", "v", 1.2))
    + f'<rect x="38" y="76" width="20" height="5" rx="2" fill="#26262e" stroke="#000" stroke-width="1"/>'
    + canopy(48, 24, 5, 8, "gold")
    + line("M40 40 L56 40 M40 48 L56 48 M40 56 L56 56", "#ff8a6a", 1.3, 0.7)
)

# 5 Wraith: purple stealth delta
ships[5] = (
    glow(48, 78, 5, 9, "violet")
    + shape(sym((48, 8), [("L", 52, 30), ("L", 88, 64), ("L", 84, 68), ("L", 58, 60), ("L", 54, 72), ("L", 48, 74)]), "purple")
    + pair(line("M54 34 L82 63", "#c3a2ff", 1.3, 0.8))
    + line("M48 22 L48 66", "#2a1150", 1.6)
    + pair(light(84, 66, "violet", 1.5))
    + canopy(48, 30, 3, 6, "violet")
    + nozzle(48, 71, 6, 4)
)

# 6 Twin Towers: white carrier with two tall pylons
ships[6] = (
    glow(31, 82, 6, 9, "cyan") + glow(65, 82, 6, 9, "cyan")
    + pair('<rect x="58" y="5" width="14" height="72" rx="6" fill="url(#white_h)" stroke="#1b2233" stroke-width="2.4"/>')
    + shape(poly((36, 50), (60, 50), (60, 70), (54, 76), (42, 76), (36, 70)), "white")
    + pair("".join(line(f"M60 {y} L70 {y}", "#5d6f8c", 1.2) for y in (18, 28, 38, 48, 58)))
    + pair('<rect x="62" y="9" width="6" height="5" rx="1" fill="#2f7de0"/>')
    + canopy(48, 61, 6, 6)
    + nozzle(31, 76) + nozzle(65, 76)
    + light(48, 46, "cyan", 1.4)
)

# 7 Hornet: green insectoid with layered leaf wings
ships[7] = (
    glow(48, 86, 7, 7, "lime")
    + pair(shape("M54 28 C70 14 88 20 92 30 C80 34 66 38 56 40 Z", "green", "v", 1.6))
    + pair(shape("M56 44 C74 40 90 52 88 64 C76 58 64 54 56 54 Z", "green", "v", 1.6))
    + pair(line("M56 34 L84 26 M58 48 L84 58", "#d8f060", 1, 0.6))
    + shape(sym((48, 46), [("C", 60, 46, 62, 62, 60, 70), ("C", 58, 80, 52, 84, 48, 84)]), "green")
    + line("M38 58 L58 58 M37 66 L59 66 M40 74 L56 74", "#1f3a06", 1.6)
    + shape(sym((48, 20), [("C", 56, 20, 57, 30, 56, 40), ("C", 55, 46, 52, 48, 48, 48)]), "olive")
    + pair(shape("M50 16 Q56 6 52 2 L54 2 Q60 10 52 18 Z", "green", "v", 1.2))
    + shape("M48 10 C53 10 55 14 55 18 C55 22 52 24 48 24 C44 24 41 22 41 18 C41 14 43 10 48 10 Z", "green")
    + pair(light(52, 16, "lime", 1.3))
)

# 8 Crescent: silver arcs framing a central dart
ships[8] = (
    glow(48, 80, 6, 10, "cyan")
    + pair(shape("M54 6 C80 18 86 54 68 80 L62 76 C74 56 72 28 54 14 Z", "silver", "v"))
    + pair(shape(poly((52, 52), (70, 50), (70, 56), (53, 60)), "steel", "v", 1.4))
    + shape(sym((48, 20), [("L", 53, 38), ("L", 55, 64), ("L", 48, 74)]), "silver")
    + canopy(48, 40, 3.5, 7, "dark")
    + pair(light(66, 79, "cyan", 1.4))
    + pair(light(56, 8, "cyan", 1.2))
)

# 9 Scarab Pod: gold armored capsule
ships[9] = (
    glow(40, 86, 7, 8, "cyan") + glow(56, 86, 7, 8, "cyan")
    + pair('<rect x="64" y="30" width="7" height="44" rx="3" fill="url(#tan_h)" stroke="#241602" stroke-width="1.6"/>')
    + shape(sym((48, 6), [("C", 62, 6, 66, 24, 66, 44), ("L", 66, 72), ("C", 66, 80, 58, 82, 48, 82)]), "gold")
    + line("M34 34 Q48 30 62 34 M31 48 Q48 44 65 48 M31 62 Q48 58 65 62", "#5a3a08", 2.2)
    + '<rect x="45" y="16" width="6" height="62" rx="3" fill="#5a3a08" opacity="0.45"/>'
    + canopy(48, 22, 6.5, 8.5, "gold")
    + nozzle(40, 78, 10) + nozzle(56, 78, 10)
)

# 10 Manta: wide cream/gold glider with an underglow
ships[10] = (
    glow(48, 70, 22, 9, "cyan")
    + shape(sym((48, 14), [("C", 58, 14, 62, 26, 64, 34), ("C", 76, 36, 90, 44, 92, 60), ("C", 82, 56, 72, 58, 66, 64), ("L", 56, 64), ("L", 52, 74), ("L", 48, 74)]), "cream")
    + pair(shape(poly((52, 16), (58, 2), (60, 18)), "gold", "v", 1.4))
    + pair(line("M60 38 Q76 42 88 56", "#6b5520", 1.4))
    + pair(shape(poly((54, 40), (60, 38), (62, 60), (56, 62)), "gold", "v", 1.2))
    + canopy(48, 30, 5, 7)
    + pair(light(90, 58, "cyan", 1.4))
)

# 11 Nightbat: indigo scalloped bat wing
ships[11] = (
    glow(48, 70, 5, 8, "cyan")
    + shape(sym((48, 20), [("L", 54, 30), ("L", 70, 24), ("L", 90, 32), ("L", 80, 40), ("L", 84, 50), ("L", 72, 46), ("L", 68, 56), ("L", 58, 50), ("L", 54, 60), ("L", 48, 66)]), "indigo")
    + pair(line("M56 34 L80 34 M56 40 L72 46", "#a8b0ff", 1.2, 0.7))
    + pair(shape(poly((48, 14), (53, 18), (56, 10)), "indigo", "v", 1.2))
    + pair(light(52, 28, "red", 1.4))
    + nozzle(48, 63, 6, 4)
)

# 12 Mantis: green body with forward scythe blades
ships[12] = (
    glow(42, 84, 5, 8, "lime") + glow(54, 84, 5, 8, "lime")
    + pair(shape(poly((56, 44), (68, 8), (74, 4), (72, 12), (62, 46)), "green", "v", 1.8))
    + pair(shape(poly((56, 50), (84, 44), (86, 50), (60, 60)), "olive", "v", 1.6))
    + pair(shape(poly((56, 62), (70, 76), (66, 80), (54, 70)), "olive", "v", 1.6))
    + shape(sym((48, 16), [("L", 54, 28), ("L", 57, 56), ("L", 60, 70), ("L", 56, 80), ("L", 48, 78)]), "green")
    + line("M48 30 L48 72", "#1f3a06", 1.4)
    + canopy(48, 30, 3.5, 6, "green")
    + nozzle(42, 77, 6, 4) + nozzle(54, 77, 6, 4)
    + pair(light(73, 6, "lime", 1.2))
)

# 13 Crossbow: olive X-wing striker
ships[13] = (
    glow(44, 84, 5, 7, "yellow") + glow(52, 84, 5, 7, "yellow")
    + pair(shape(poly((52, 38), (82, 25), (86, 33), (54, 51)), "olive", "v", 1.8))
    + pair(shape(poly((52, 54), (87, 67), (82, 77), (52, 66)), "olive", "v", 1.8))
    + pair('<rect x="80" y="18" width="4" height="16" rx="1" fill="#2c2e10" stroke="#121306" stroke-width="1"/>')
    + pair('<rect x="82" y="66" width="4" height="14" rx="1" fill="#2c2e10" stroke="#121306" stroke-width="1"/>')
    + shape(sym((48, 6), [("L", 52, 20), ("L", 55, 60), ("L", 53, 78), ("L", 48, 80)]), "olive")
    + canopy(48, 26, 3.5, 7, "gold")
    + pair(line("M56 44 L78 35 M56 60 L80 70", "#c7c87a", 1.1, 0.7))
    + pair(light(82, 18, "yellow", 1.3) + light(84, 80, "yellow", 1.1))
)

# 14 Beetle: red shell with a horn and split elytra
ships[14] = (
    glow(48, 84, 9, 9, "orange")
    + pair(shape(poly((66, 44), (82, 40), (82, 44), (68, 50)), "dark", "v", 1.2))
    + pair(shape(poly((66, 62), (82, 68), (80, 72), (64, 68)), "dark", "v", 1.2))
    + shape(sym((48, 8), [("L", 51, 14), ("L", 56, 16), ("L", 57, 24), ("L", 48, 26)]), "dark")
    + pair(shape("M49 22 C70 20 78 44 74 64 C70 78 58 82 49 80 Z", "red", "v"))
    + line("M48 22 L48 80", "#1e0204", 2)
    + pair('<ellipse cx="60" cy="36" rx="4" ry="7" fill="#ffb0a0" opacity="0.55"/>')
    + pair(line("M56 50 Q66 54 66 66", "#4a0508", 1.3))
    + pair(light(54, 14, "orange", 1.2))
)

# 15 Trident: gold three-pronged lancer
ships[15] = (
    glow(40, 84, 5, 8, "cyan") + glow(56, 84, 5, 8, "cyan")
    + shape(sym((48, 4), [("L", 52, 16), ("L", 52, 34), ("L", 60, 34), ("L", 62, 14), ("L", 66, 6), ("L", 69, 16), ("L", 69, 40), ("L", 76, 46), ("L", 74, 62), ("L", 60, 66), ("L", 57, 78), ("L", 48, 80)]), "gold")
    + pair(line("M65 16 L65 40 M56 44 L70 60", "#5a3a08", 1.3))
    + line("M48 14 L48 30", "#5a3a08", 1.3)
    + canopy(48, 48, 5, 8, "cream")
    + nozzle(40, 77, 6, 4) + nozzle(56, 77, 6, 4)
    + light(48, 6, "cyan", 1.2) + pair(light(66, 8, "cyan", 1.2))
)

# 16 Lance: olive long-range torpedo hull
ships[16] = (
    glow(44, 88, 5, 8, "cyan") + glow(52, 88, 5, 8, "cyan")
    + pair(shape(poly((54, 58), (68, 72), (68, 80), (54, 76)), "olive", "v", 1.6))
    + pair(shape(poly((54, 26), (62, 34), (55, 38)), "olive", "v", 1.2))
    + shape(sym((48, 2), [("C", 54, 8, 56, 22, 56, 38), ("L", 56, 76), ("L", 52, 82), ("L", 48, 82)]), "olive")
    + '<rect x="44" y="20" width="8" height="10" rx="3" fill="url(#blue_r)" stroke="#0a1430" stroke-width="1.2"/>'
    + line("M41 44 L55 44 M41 56 L55 56 M41 68 L55 68", "#2c2e10", 1.5)
    + line("M48 34 L48 78", "#c7c87a", 1, 0.5)
    + nozzle(44, 81, 5, 4) + nozzle(52, 81, 5, 4)
)

# 17 Leviathan: violet fish-like cruiser with a tail fin
ships[17] = (
    pair(shape(poly((50, 72), (66, 90), (58, 92), (48, 84)), "tan", "v", 1.6))
    + pair(shape("M60 34 C74 36 84 46 86 54 C76 54 68 52 60 50 Z", "tan", "v", 1.6))
    + shape(sym((48, 6), [("C", 60, 8, 64, 30, 62, 50), ("C", 60, 62, 54, 72, 52, 76), ("L", 48, 76)]), "violet")
    + line("M37 30 Q48 26 59 30 M36 44 Q48 40 60 44 M38 58 Q48 54 58 58", "#ecd39a", 1.6, 0.8)
    + pair(shape(poly((48, 4), (51, 2), (50, 10)), "tan", "v", 1))
    + canopy(48, 18, 4.5, 5, "cream")
    + glow(48, 80, 5, 6, "violet")
    + pair(light(84, 54, "violet", 1.2))
)

# 18 Hammer: steel hammerhead with red twin burners
ships[18] = (
    glow(42, 84, 5, 9, "red") + glow(54, 84, 5, 9, "red")
    + shape(sym((48, 10), [("L", 52, 16), ("L", 74, 14), ("L", 82, 20), ("L", 78, 28), ("L", 56, 30), ("L", 56, 46), ("L", 72, 52), ("L", 74, 62), ("L", 58, 64), ("L", 57, 76), ("L", 48, 78)]), "steel")
    + pair(shape(poly((66, 17), (76, 17), (78, 22), (68, 24)), "red", "v", 1))
    + pair(line("M56 52 L70 56", "#a6b8cc", 1.2, 0.7))
    + line("M48 30 L48 72", "#1c2430", 1.6)
    + canopy(48, 22, 4, 5, "red")
    + nozzle(42, 76, 6, 5) + nozzle(54, 76, 6, 5)
    + pair(light(80, 20, "red", 1.4))
)

# 19 Wisp: pink plasma probe with a trailing tether
ships[19] = (
    '<path d="M48 38 L50 92 L48 94 L46 92 Z" fill="url(#pink_v)" opacity="0.9"/>'
    + pair(shape(poly((50, 64), (58, 74), (50, 72)), "pink", "v", 1))
    + glow(48, 30, 20, 20, "pink")
    + f'<circle cx="48" cy="30" r="9" fill="url(#pink_r)" stroke="#2a0420" stroke-width="1.6"/>'
    + pair(shape(poly((54, 24), (66, 14), (58, 28)), "pink", "v", 1.2))
    + '<circle cx="48" cy="30" r="4" fill="#fff"/>'
)


# --- Weapons ---------------------------------------------------------------
# Lasers are recolored in-game with a luminance-based color matrix, so they keep
# bright white cores: the tint comes from the outer glow and the colorize filter

def bolt(color, pal):
    # Energy bolt: glowing head with a tapering beam trail
    return (
        f'<ellipse cx="48" cy="40" rx="20" ry="34" fill="url(#g_{color})" opacity="0.55" filter="url(#blur)"/>'
        + f'<path d="M48 10 C54 10 56 18 55 26 L50 86 L48 90 L46 86 L41 26 C40 18 42 10 48 10 Z" fill="url(#{pal}_h)"/>'
        + '<path d="M48 14 C51 14 52 20 51.5 26 L48.6 80 L47.4 80 L44.5 26 C44 20 45 14 48 14 Z" fill="#fff"/>'
        + glow(48, 22, 16, 16, color)
        + '<circle cx="48" cy="22" r="6" fill="#fff"/>'
    )


def orb(color, pal):
    # Plasma comet: orb with a perpendicular energy ring and a tapering tail
    return (
        f'<path d="M37 34 Q43 64 48 84 Q53 64 59 34 Z" fill="url(#{pal}_v)" opacity="0.88" filter="url(#soft)"/>'
        + '<path d="M43 34 Q46 56 48 70 Q50 56 53 34 Z" fill="#fff" opacity="0.55" filter="url(#soft)"/>'
        + glow(48, 32, 21, 21, color)
        + f'<circle cx="48" cy="32" r="13.5" fill="url(#{pal}_r)" stroke="#fff" stroke-width="1.4" stroke-opacity="0.6"/>'
        + '<ellipse cx="48" cy="32" rx="19" ry="6" fill="none" stroke="#fff" stroke-width="1.8" opacity="0.6"/>'
        + '<circle cx="48" cy="32" r="6.8" fill="#fff"/>'
    )


weapons = {
    "lasers/laser_1": bolt("red", "red"),
    "lasers/laser_2": bolt("pink", "pink"),
    "charges/charge_1": orb("cyan", "blue"),
    "charges/charge_2": orb("violet", "indigo"),

    # Big: heavy warhead with fins and a hot exhaust (tinted red in-game)
    "bigs/big_1": (
        glow(48, 84, 14, 12, "orange")
        + pair(shape(poly((56, 56), (74, 72), (74, 82), (56, 76)), "steel", "v", 1.8))
        + shape(sym((48, 6), [("C", 60, 10, 64, 26, 64, 40), ("L", 62, 76), ("L", 56, 82), ("L", 48, 82)]), "red")
        + shape(sym((48, 6), [("C", 56, 8, 60, 14, 61, 22), ("L", 48, 26)]), "silver", "h", 1.8)
        + line("M35 40 L61 40 M34 54 L62 54 M35 68 L61 68", "#1e0204", 2)
        + pair(light(56, 47, "yellow", 1.6))
        + glow(48, 12, 10, 10, "yellow")
        + nozzle(48, 80, 14, 5)
    ),

    # Mine: spiked metal sphere with a pulsing red core
    "mines/mine": (
        "".join(
            f'<g transform="rotate({a} 48 48)">'
            '<path d="M44 22 L48 4 L52 22 Z" fill="url(#silver_h)" stroke="#14161c" stroke-width="1.6" stroke-linejoin="round"/>'
            '<circle cx="48" cy="5" r="2.6" fill="#ff3a2a" stroke="#14161c" stroke-width="1"/></g>'
            for a in range(0, 360, 45)
        )
        + '<circle cx="48" cy="48" r="27" fill="url(#steel_r)" stroke="#0a0e14" stroke-width="2.6"/>'
        + line("M24 44 Q48 56 72 44 M30 64 Q48 72 66 64", "#0a0e14", 1.6, 0.7)
        + '<circle cx="48" cy="48" r="11" fill="#1a0406" stroke="#0a0e14" stroke-width="2"/>'
        + glow(48, 48, 16, 16, "red")
        + '<circle cx="48" cy="48" r="4" fill="#fff"/>'
        + '<ellipse cx="38" cy="32" rx="9" ry="5" fill="#fff" opacity="0.35" transform="rotate(-30 38 32)"/>'
    ),
}


# --- Warps -----------------------------------------------------------------
# A vortex gate in a square housing (it sits inside the square status border drawn by the game).
# Frames 1-4 loop while active (the swirl turns 22.5 degrees per frame, which loops seamlessly with
# 4 arms). Frames 5-7 are the destroyed state: dim, cracked, flickering, with red warning lights

WARP_SIZE = 256

WARP_DEFS = (
    '<clipPath id="gate"><circle cx="48" cy="48" r="31"/></clipPath>'
    '<radialGradient id="vortex"><stop offset="0" stop-color="#bff6ff"/><stop offset="0.25" stop-color="#2a8cff"/>'
    '<stop offset="0.7" stop-color="#1a1060"/><stop offset="1" stop-color="#05040f"/></radialGradient>'
    '<radialGradient id="vortex_dead"><stop offset="0" stop-color="#4a4a5a"/><stop offset="0.4" stop-color="#1e1e2a"/>'
    '<stop offset="1" stop-color="#050508"/></radialGradient>'
    '<linearGradient id="housing" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f6072"/>'
    '<stop offset="0.5" stop-color="#232c38"/><stop offset="1" stop-color="#11161d"/></linearGradient>'
)

# Tapered spiral arm from the center out to the rim
ARM = "M48 48 C50 40 60 33 74 36 C63 36 55 41 51 50 Z"


def warp(frame, dead=False):
    rot = frame * 22.5
    pulse = [0.55, 0.8, 1, 0.8][frame % 4]
    arm_color = "#3a3f55" if dead else ["#7ff0ff", "#a28bff"][frame % 2]
    arm_color2 = "#2a2e40" if dead else ["#a28bff", "#7ff0ff"][frame % 2]
    light_color = "red" if dead else "cyan"
    out = []

    # Square housing with a beveled inner plate. It fills the whole frame so the
    # marker fill drawn underneath never peeks out
    out.append('<rect x="0" y="0" width="96" height="96" fill="url(#housing)"/>')
    out.append('<rect x="1.5" y="1.5" width="93" height="93" fill="none" stroke="#07090d" stroke-width="3"/>')
    out.append('<rect x="6" y="6" width="84" height="84" rx="4" fill="none" stroke="#a6b8cc" stroke-width="1" opacity="0.35"/>')

    # Corner struts pointing at the gate, each with a status light
    for a in (45, 135, 225, 315):
        on = (not dead) or (frame + a // 90) % 2 == 0
        lamp = light(84, 48, light_color, 2.2) if on else '<circle cx="84" cy="48" r="1.6" fill="#3a1010"/>'

        out.append(
            f'<g transform="rotate({a} 48 48)">'
            '<path d="M76 44 L90 45 L90 51 L76 52 Z" fill="#2c3644" stroke="#07090d" stroke-width="1.2"/>'
            f"{lamp}</g>"
        )

    # Gate ring with rotating segment ticks
    out.append('<circle cx="48" cy="48" r="35" fill="#0a0d14" stroke="#07090d" stroke-width="2"/>')
    vortex = "vortex_dead" if dead else "vortex"
    out.append(f'<circle cx="48" cy="48" r="31" fill="url(#{vortex})"/>')

    # Swirl arms (clipped to the gate opening)
    arms = "".join(
        f'<path d="{ARM}" fill="{arm_color if i % 2 == 0 else arm_color2}" opacity="{0.55 if dead else 0.85}" '
        f'transform="rotate({rot + i * 90} 48 48)"/>'
        for i in range(4)
    )

    out.append(f'<g clip-path="url(#gate)" filter="url(#soft)">{arms}</g>')

    # Bright core (pulses while active, sputters when destroyed)
    if dead:
        if frame != 5:
            out.append(glow(48, 48, 8, 8, "red"))
    else:
        out.append(f'<g opacity="{pulse}">{glow(48, 48, 22, 22, "cyan")}</g>')
        out.append('<circle cx="48" cy="48" r="3.5" fill="#fff"/>')

    # Ring segments: 12 ticks, counter-rotating; destroyed gates lose some segments
    ticks = []

    for i in range(12):
        if dead and i in (2, 3, 7, 10):
            continue

        color = "#56606e" if dead else ("#7ff0ff" if (i + frame) % 3 == 0 else "#3a8ad0")

        ticks.append(
            f'<rect x="46.5" y="13" width="3" height="5" rx="1" fill="{color}" '
            f'transform="rotate({i * 30 - rot / 2} 48 48)"/>'
        )

    out.append("".join(ticks))
    out.append('<circle cx="48" cy="48" r="35" fill="none" stroke="#a6b8cc" stroke-width="1" opacity="0.4"/>')

    # Damage: cracks across the gate and a flickering spark
    if dead:
        out.append(line("M22 26 L34 38 L30 44 L42 52", "#000", 2.2, 0.85))
        out.append(line("M70 64 L60 58 L64 50", "#000", 2, 0.85))
        out.append(line("M30 72 L40 64", "#000", 1.8, 0.85))
        spark = [(34, 38), (62, 56), (40, 64)][frame - 4]
        out.append(light(spark[0], spark[1], "orange", 1.8))

    return "".join(out)

# --- Flame -----------------------------------------------------------------
# Looping flame laser frames. Base at the bottom (the ship's nose), tip at the top. Tongue
# ripples travel toward the tip as the phase advances, so the loop reads as flowing fire.
# In game the frames are stretched 4x tall, so the shapes are drawn narrow on purpose.
# Its gradients and filter are prefixed, the shared defs already have a "blur"

FLAME_FRAMES = 6
FLAME_BASE_Y = 93
FLAME_TIP_Y = 3

FLAME_DEFS = (
    '<defs>'
    '<filter id="flame_blur" x="-0.5" y="-0.5" width="2" height="2"><feGaussianBlur stdDeviation="3"/></filter>'
    '<linearGradient id="flame_glow" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff6a10"/>'
    '<stop offset="1" stop-color="#b00800" stop-opacity="0"/></linearGradient>'
    '<linearGradient id="flame_outer" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff5a0a"/>'
    '<stop offset="0.55" stop-color="#e01a04"/><stop offset="1" stop-color="#7a0400" stop-opacity="0"/></linearGradient>'
    '<linearGradient id="flame_middle" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ffb020"/>'
    '<stop offset="0.6" stop-color="#ff6a0a"/><stop offset="1" stop-color="#ff3a00" stop-opacity="0"/></linearGradient>'
    '<linearGradient id="flame_inner" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fff2a0"/>'
    '<stop offset="0.6" stop-color="#ffc430"/><stop offset="1" stop-color="#ff9a10" stop-opacity="0"/></linearGradient>'
    '<linearGradient id="flame_core" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ffffff"/>'
    '<stop offset="0.7" stop-color="#fff6c8"/><stop offset="1" stop-color="#ffe070" stop-opacity="0"/></linearGradient>'
    '</defs>'
)

# Layers from the red edge to the white core: gradient, half width, ripple, sway, opacity
FLAME_LAYERS = [
    ("flame_outer", 34, 0.16, 7, 0.9),
    ("flame_middle", 24, 0.14, 6, 0.95),
    ("flame_inner", 14, 0.12, 4, 1),
    ("flame_core", 6, 0.1, 2.5, 1),
]


def flame_edges(phase, half_width, ripple, sway, steps=28):
    # Left and right outline points of one flame layer, from base to tip
    left = []
    right = []

    for i in range(steps + 1):
        t = i / steps
        y = FLAME_BASE_Y - (FLAME_BASE_Y - FLAME_TIP_Y) * t

        # Rounded base that bulges early, then tapers to a point
        profile = min(1, t * 5 + 0.35) * (1 - t) ** 0.75
        wave_l = 1 + ripple * math.sin(t * 13 - phase) + ripple * 0.5 * math.sin(t * 23 - phase * 2 + 1.3)
        wave_r = 1 + ripple * math.sin(t * 13 - phase + 2.1) + ripple * 0.5 * math.sin(t * 21 - phase * 2 + 0.4)
        cx = 48 + sway * t ** 1.4 * math.sin(t * 5 - phase)
        left.append((cx - half_width * profile * wave_l, y))
        right.append((cx + half_width * profile * wave_r, y))

    return left, right


def flame_outline(phase, half_width, ripple, sway):
    # Closed path of one layer, each point a control point between its neighbors' midpoints
    left, right = flame_edges(phase, half_width, ripple, sway)
    points = left + right[::-1]
    d = f"M{points[0][0]:.2f} {points[0][1]:.2f}"

    for (x, y), (nx, ny) in zip(points[1:-1], points[2:]):
        d += f" Q{x:.2f} {y:.2f} {(x + nx) / 2:.2f} {(y + ny) / 2:.2f}"

    d += f" L{points[-1][0]:.2f} {points[-1][1]:.2f} Z"
    return d


def flame(n):
    # One frame: a soft glow under the layers. Inner layers lag a little so the colors shear
    phase = n / FLAME_FRAMES * math.pi * 2
    glow_d = flame_outline(phase, 44, 0.12, 8)
    out = [FLAME_DEFS, f'<path d="{glow_d}" fill="url(#flame_glow)" opacity="0.55" filter="url(#flame_blur)"/>']

    for i, (gradient, half_width, ripple, sway, opacity) in enumerate(FLAME_LAYERS):
        d = flame_outline(phase + i * 0.6, half_width, ripple, sway)
        out.append(f'<path d="{d}" fill="url(#{gradient})" opacity="{opacity}"/>')

    return "".join(out)


# --- Spores ----------------------------------------------------------------
# Looping bioluminescent spore ball frames: gelatinous glowing sphere with swirling
# bio-tendrils, pulsing lime-aqua nucleus, internal organelles, and orbiting motes.

SPORE_FRAMES = 6

SPORE_DEFS = (
    '<defs>'
    '<filter id="spore_blur" x="-0.5" y="-0.5" width="2" height="2"><feGaussianBlur stdDeviation="2.8"/></filter>'
    '<filter id="spore_soft" x="-0.5" y="-0.5" width="2" height="2"><feGaussianBlur stdDeviation="1.0"/></filter>'
    '<radialGradient id="spore_halo">'
    '<stop offset="0" stop-color="#a7f3d0" stop-opacity="0.6"/>'
    '<stop offset="0.48" stop-color="#2dd4bf" stop-opacity="0.34"/>'
    '<stop offset="0.82" stop-color="#0d9488" stop-opacity="0.12"/>'
    '<stop offset="1" stop-color="#083344" stop-opacity="0"/>'
    '</radialGradient>'
    '<radialGradient id="spore_body" cx="0.37" cy="0.33" r="0.68">'
    '<stop offset="0" stop-color="#ecfeff"/>'
    '<stop offset="0.24" stop-color="#5eead4"/>'
    '<stop offset="0.62" stop-color="#0f766e"/>'
    '<stop offset="0.9" stop-color="#063b42"/>'
    '<stop offset="1" stop-color="#022026"/>'
    '</radialGradient>'
    '<radialGradient id="spore_rim">'
    '<stop offset="0.64" stop-color="#5eead4" stop-opacity="0"/>'
    '<stop offset="0.9" stop-color="#99f6e4" stop-opacity="0.48"/>'
    '<stop offset="1" stop-color="#ccfbf1" stop-opacity="0.82"/>'
    '</radialGradient>'
    '<radialGradient id="spore_core">'
    '<stop offset="0" stop-color="#ffffff"/>'
    '<stop offset="0.34" stop-color="#d9f99d"/>'
    '<stop offset="0.7" stop-color="#2dd4bf" stop-opacity="0.72"/>'
    '<stop offset="1" stop-color="#0d9488" stop-opacity="0"/>'
    '</radialGradient>'
    '<radialGradient id="spore_bud">'
    '<stop offset="0" stop-color="#ffffff"/>'
    '<stop offset="0.42" stop-color="#bef264"/>'
    '<stop offset="1" stop-color="#2dd4bf" stop-opacity="0"/>'
    '</radialGradient>'
    '</defs>'
)

# Internal organelle vesicles: (base_angle, radius, size, color, orbit_speed, phase_offset)
SPORE_ORGANELLES = [
    (0.4, 11.2, 2.5, "#d9f99d", 1, 0.0),
    (1.7, 13.0, 2.1, "#7dd3fc", -1, 1.1),
    (2.9, 10.4, 2.4, "#bef264", 1, 2.3),
    (4.3, 13.4, 1.9, "#a7f3d0", -1, 3.6),
    (5.5, 11.6, 2.2, "#67e8f9", 1, 4.9),
]

# Tiny free-floating bio-motes and pollen droplets hovering around the spore ball
SPORE_MOTES = [
    (0.45, 29.5, 2.2, "#d9f99d", 0.2),
    (1.35, 34.5, 1.6, "#7dd3fc", 1.1),
    (2.15, 28.0, 2.0, "#a7f3d0", 2.0),
    (3.10, 36.0, 1.5, "#bef264", 3.1),
    (3.95, 30.0, 2.1, "#67e8f9", 4.0),
    (4.90, 35.0, 1.7, "#d9f99d", 4.9),
    (5.70, 28.8, 1.9, "#99f6e4", 5.7),
]


def spore_membrane_path(phase, base_r=20.8, steps=24):
    # Smooth closed organic sphere with gentle breathing undulation
    pts = []

    for i in range(steps):
        ang = (i / steps) * math.tau

        wobble = (
            0.65 * math.sin(phase)
            + 0.48 * math.sin(3 * ang - phase)
            + 0.3 * math.sin(5 * ang + phase)
        )

        r = base_r + wobble
        pts.append((C + math.cos(ang) * r, C + math.sin(ang) * r))

    # Build a smooth closed quadratic spline through edge midpoints
    mids = [((pts[i][0] + pts[(i + 1) % steps][0]) / 2, (pts[i][1] + pts[(i + 1) % steps][1]) / 2) for i in range(steps)]
    parts = [f"M{mids[-1][0]:.2f} {mids[-1][1]:.2f}"]

    for i in range(steps):
        parts.append(f"Q{pts[i][0]:.2f} {pts[i][1]:.2f} {mids[i][0]:.2f} {mids[i][1]:.2f}")

    return " ".join(parts) + " Z"


def spore(n):
    # One animated bioluminescent spore frame (n = 0..SPORE_FRAMES-1)
    phase = (n / SPORE_FRAMES) * math.tau
    pulse = math.sin(phase)
    out = [SPORE_DEFS]

    # Soft breathing bioluminescent halo around the orb
    halo_r = 38.5 + (2.4 * pulse)
    halo_op = 0.68 + (0.12 * pulse)
    out.append(f'<circle cx="{C}" cy="{C}" r="{halo_r:.2f}" fill="url(#spore_halo)" opacity="{halo_op:.2f}" filter="url(#spore_blur)"/>')

    # Translucent wispy bio-veil ring softly pulsing just outside the membrane
    veil_d = spore_membrane_path(phase + 1.1, base_r=26.2 + (0.9 * pulse))
    out.append(f'<path d="{veil_d}" fill="none" stroke="#5eead4" stroke-width="1.6" opacity="{0.22 + (0.08 * pulse):.2f}" filter="url(#spore_soft)"/>')

    # 6 delicate, tangentially curving bio-tendrils hugging and swirling around the orb
    tendril_count = 6

    for i in range(tendril_count):
        base_ang = (i / tendril_count) * math.tau + 0.15
        wave = math.sin(phase + (i * 1.55)) * 0.16
        sweep = 0.68 + wave
        r0 = 19.6
        r1 = 25.4 + (1.1 * math.cos(phase + i))
        r2 = 29.8 + (1.4 * math.sin(phase + (i * 1.3)))
        x0 = C + math.cos(base_ang) * r0
        y0 = C + math.sin(base_ang) * r0
        cx = C + math.cos(base_ang + (sweep * 0.48)) * r1
        cy = C + math.sin(base_ang + (sweep * 0.48)) * r1
        x1 = C + math.cos(base_ang + sweep) * r2
        y1 = C + math.sin(base_ang + sweep) * r2
        wisp = f"M{x0:.2f} {y0:.2f} Q{cx:.2f} {cy:.2f} {x1:.2f} {y1:.2f}"
        tip_r = 1.45 + (0.25 * math.sin(phase + i))
        out.append(f'<path d="{wisp}" fill="none" stroke="#2dd4bf" stroke-width="3.0" stroke-linecap="round" opacity="0.34" filter="url(#spore_soft)"/>')
        out.append(f'<path d="{wisp}" fill="none" stroke="#99f6e4" stroke-width="1.25" stroke-linecap="round" opacity="0.72"/>')
        out.append(f'<circle cx="{x1:.2f}" cy="{y1:.2f}" r="{tip_r * 2.0:.2f}" fill="url(#spore_bud)" opacity="0.75"/>')
        out.append(f'<circle cx="{x1:.2f}" cy="{y1:.2f}" r="{tip_r * 0.65:.2f}" fill="#ecfccb" opacity="0.9"/>')

    # Translucent gelatinous outer sphere with Fresnel bio-rim
    body_d = spore_membrane_path(phase)
    out.append(f'<path d="{body_d}" fill="url(#spore_body)" stroke="#03262d" stroke-width="1.6"/>')
    out.append(f'<path d="{body_d}" fill="url(#spore_rim)" stroke="#99f6e4" stroke-width="1.15" stroke-opacity="0.72"/>')

    # Delicate subsurface bio-filaments drifting inside the cytoplasm
    for k in range(3):
        a0 = (k * (math.tau / 3)) + (0.25 * math.sin(phase + k))
        a1 = a0 + 1.15
        am = (a0 + a1) / 2
        vx0 = C + math.cos(a0) * 14.2
        vy0 = C + math.sin(a0) * 14.2
        vxm = C + math.cos(am) * (9.0 + (1.4 * math.sin(phase + (k * 2))))
        vym = C + math.sin(am) * (9.0 + (1.4 * math.sin(phase + (k * 2))))
        vx1 = C + math.cos(a1) * 13.8
        vy1 = C + math.sin(a1) * 13.8
        out.append(f'<path d="M{vx0:.2f} {vy0:.2f} Q{vxm:.2f} {vym:.2f} {vx1:.2f} {vy1:.2f}" fill="none" stroke="#a7f3d0" stroke-width="1.0" stroke-linecap="round" opacity="0.28"/>')

    # Pulsing bioluminescent nucleus floating gently near the center
    nx = C + (1.0 * math.cos(phase))
    ny = C + (1.0 * math.sin(phase))
    core_r = 13.2 + (1.5 * math.sin(phase + 0.6))
    inner_r = 5.5 + (0.7 * math.sin(phase + 0.6))
    out.append(f'<circle cx="{nx:.2f}" cy="{ny:.2f}" r="{core_r:.2f}" fill="url(#spore_core)" filter="url(#spore_soft)"/>')
    out.append(f'<circle cx="{nx:.2f}" cy="{ny:.2f}" r="{inner_r:.2f}" fill="#f0fdfa" opacity="0.94"/>')
    out.append(f'<circle cx="{nx - 0.8:.2f}" cy="{ny - 0.8:.2f}" r="{inner_r * 0.48:.2f}" fill="#ffffff"/>')

    # Internal glowing organelle vesicles drifting softly inside the membrane
    for base_ang, rad, sz, color, direction, offset in SPORE_ORGANELLES:
        ang = base_ang + (direction * 0.16 * math.sin(phase + offset))
        r = rad + (0.9 * math.cos(phase + offset))
        ox = C + math.cos(ang) * r
        oy = C + math.sin(ang) * r
        op = 0.68 + (0.24 * math.sin(phase + offset))
        out.append(f'<circle cx="{ox:.2f}" cy="{oy:.2f}" r="{sz * 1.65:.2f}" fill="{color}" opacity="{op * 0.35:.2f}" filter="url(#spore_soft)"/>')
        out.append(f'<circle cx="{ox:.2f}" cy="{oy:.2f}" r="{sz:.2f}" fill="{color}" opacity="{op:.2f}"/>')
        out.append(f'<circle cx="{ox - 0.5:.2f}" cy="{oy - 0.5:.2f}" r="{sz * 0.38:.2f}" fill="#ffffff" opacity="0.8"/>')

    # Glossy wet specular highlights to reinforce the spherical jelly-ball form
    out.append('<ellipse cx="39.8" cy="37.5" rx="6.8" ry="3.6" fill="#ffffff" opacity="0.6" transform="rotate(-32 39.8 37.5)"/>')
    out.append('<circle cx="35.6" cy="43.8" r="1.6" fill="#ffffff" opacity="0.48"/>')

    # Free-floating bio-motes and pollen droplets hovering around the orb
    for base_ang, rad, sz, color, offset in SPORE_MOTES:
        ang = base_ang + (0.16 * math.sin(phase + offset))
        r = rad + (1.8 * math.cos(phase + offset))
        mx = C + math.cos(ang) * r
        my = C + math.sin(ang) * r
        op = 0.5 + (0.42 * (0.5 + (0.5 * math.sin(phase + offset))))
        out.append(f'<circle cx="{mx:.2f}" cy="{my:.2f}" r="{sz * 2.2:.2f}" fill="{color}" opacity="{op * 0.4:.2f}" filter="url(#spore_soft)"/>')
        out.append(f'<circle cx="{mx:.2f}" cy="{my:.2f}" r="{sz:.2f}" fill="{color}" opacity="{op:.2f}"/>')
        out.append(f'<circle cx="{mx - 0.35:.2f}" cy="{my - 0.35:.2f}" r="{sz * 0.38:.2f}" fill="#ffffff" opacity="{op * 0.85:.2f}"/>')

    return "".join(out)


# --- Explosion -------------------------------------------------------------
# 72-frame procedural explosion: white flash -> shockwave ring -> turbulent fireball that cools
# from white through orange and red to smoke, with sparks flying out and embers lingering

EXPLOSION_FRAMES = 72
EXPLOSION_SIZE = 192

# Heat (1 = hottest) to color
HEAT = [
    (1.0, (255, 255, 255)),
    (0.82, (255, 240, 160)),
    (0.62, (255, 178, 46)),
    (0.42, (255, 90, 26)),
    (0.24, (170, 34, 28)),
    (0.08, (70, 40, 60)),
    (0.0, (40, 32, 48)),
]


def heat_color(h):
    h = max(0.0, min(1.0, h))

    for (h1, c1), (h2, c2) in zip(HEAT, HEAT[1:]):
        if h <= h1 and h >= h2:
            k = (h - h2) / (h1 - h2) if h1 != h2 else 0
            r, g, b = (round(c2[i] + (c1[i] - c2[i]) * k) for i in range(3))
            return f"#{r:02x}{g:02x}{b:02x}"

    return "#282030"


def ease_out(t, p=3):
    return 1 - (1 - min(max(t, 0), 1)) ** p


def clamp01(x):
    return max(0.0, min(1.0, x))


rng = random.Random(7)  # Fixed seed: every run produces the same frames

# Fireball fire_puffs: direction, travel distance, size, heat jitter, start delay
fire_puffs = []

for i in range(28):
    a = rng.uniform(0, math.tau)
    fire_puffs.append((a, rng.uniform(2, 22), rng.uniform(5, 12), rng.uniform(-0.12, 0.12), rng.uniform(0, 0.08)))

# Smoke fire_puffs drift further and appear later
smoke_puffs = []

for i in range(12):
    a = rng.uniform(0, math.tau)
    smoke_puffs.append((a, rng.uniform(14, 30), rng.uniform(8, 13), rng.uniform(0.15, 0.3)))

# Sparks: direction, speed, length
spark_trails = [(rng.uniform(0, math.tau), rng.uniform(28, 46), rng.uniform(3, 7)) for _ in range(22)]

# Embers that linger and drift
ember_drifts = [(rng.uniform(0, math.tau), rng.uniform(10, 36), rng.uniform(0.6, 1.4)) for _ in range(16)]

EXPLOSION_DEFS = (
    '<defs>'
    '<filter id="fire" filterUnits="userSpaceOnUse" x="0" y="0" width="96" height="96"><feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="3" seed="SEED" result="n"/>'
    '<feDisplacementMap in="SourceGraphic" in2="n" scale="9" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="0.5"/></filter>'
    '<filter id="smoke" filterUnits="userSpaceOnUse" x="0" y="0" width="96" height="96"><feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="3" seed="SEED" result="n"/>'
    '<feDisplacementMap in="SourceGraphic" in2="n" scale="12" xChannelSelector="R" yChannelSelector="G" result="d"/><feGaussianBlur in="d" stdDeviation="1.6"/></filter>'
    '<filter id="b1" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="1.2"/></filter>'
    '<filter id="b3" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="3"/></filter>'
    '<filter id="b6" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="6"/></filter></defs>'
)


def explosion(n):
    # One explosion frame (n = 0..EXPLOSION_FRAMES-1) as SVG body content
    t = n / (EXPLOSION_FRAMES - 1)
    out = [EXPLOSION_DEFS.replace("SEED", str(n // 3 + 1))]

    # Wide glow lighting up the surroundings
    glow_amount = clamp01(1 - t * 2.2)

    if glow_amount > 0:
        out.append(f'<circle cx="{C}" cy="{C}" r="{20 + 20 * ease_out(t * 3):.1f}" fill="{heat_color(0.7)}" opacity="{glow_amount * 0.45:.2f}" filter="url(#b6)"/>')

    # Smoke (behind the fire)
    out.append('<g filter="url(#smoke)">')

    for a, dist, size, delay in smoke_puffs:
        k = clamp01((t - delay) / (1 - delay))

        if k <= 0:
            continue

        d = dist * ease_out(k, 2)
        x = C + math.cos(a) * d
        y = C + math.sin(a) * d - 6 * k
        r = size * (0.6 + 0.8 * ease_out(k, 2))
        op = 0.55 * math.sin(math.pi * k) ** 0.8
        shade = "#4a3c58" if (a % 1) > 0.5 else "#2e2638"
        out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="{shade}" opacity="{op:.2f}"/>')

    out.append('</g>')

    # Shockwave ring
    if 0.01 < t < 0.4:
        k = (t - 0.01) / 0.39
        r = 6 + 40 * ease_out(k, 2)
        out.append(f'<circle cx="{C}" cy="{C}" r="{r:.1f}" fill="none" stroke="#d8f4ff" stroke-width="{4 * (1 - k) + 0.5:.2f}" opacity="{(1 - k) ** 1.5 * 0.9:.2f}" filter="url(#b1)"/>')

    # Fireball fire_puffs: outer body plus a hotter inner core
    out.append('<g filter="url(#fire)">')

    for a, dist, size, jitter, delay in fire_puffs:
        k = clamp01((t - delay) / 0.8)

        if k <= 0 or k >= 1:
            continue

        d = dist * ease_out(k)
        x = C + math.cos(a) * d
        y = C + math.sin(a) * d - 4 * k
        r = size * (0.4 + 1.0 * ease_out(k * 1.6))
        h = 1.05 - k * 1.05 + jitter
        op = clamp01(1.5 - k * 1.5)
        out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="{heat_color(h)}" opacity="{op:.2f}"/>')

        if h > 0.3:
            out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r * 0.55:.1f}" fill="{heat_color(h + 0.3)}" opacity="{op:.2f}"/>')

    out.append('</g>')

    # Sparks: streaks that decelerate and cool
    for a, speed, length in spark_trails:
        if t > 0.55:
            break

        k = t / 0.55
        d = speed * ease_out(k, 2)
        d0 = max(0, d - length * (1 - k) - 1)
        x1, y1 = C + math.cos(a) * d0, C + math.sin(a) * d0
        x2, y2 = C + math.cos(a) * d, C + math.sin(a) * d
        out.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{heat_color(1 - k * 0.7)}" stroke-width="{1.6 * (1 - k) + 0.4:.2f}" stroke-linecap="round" opacity="{1 - k ** 2:.2f}"/>')

    # Initial white flash
    if t < 0.14:
        k = t / 0.14
        out.append(f'<circle cx="{C}" cy="{C}" r="{8 + 14 * ease_out(k):.1f}" fill="#ffffff" opacity="{(1 - k) ** 1.2:.2f}" filter="url(#b3)"/>')
        out.append(f'<circle cx="{C}" cy="{C}" r="{4 + 6 * k:.1f}" fill="#ffffff" opacity="{1 - k:.2f}"/>')

    # Lingering embers
    for a, dist, size in ember_drifts:
        if t < 0.3:
            continue

        k = (t - 0.3) / 0.7
        d = dist * (0.5 + 0.5 * ease_out(k, 2))
        x = C + math.cos(a) * d
        y = C + math.sin(a) * d - 8 * k
        flicker = 0.6 + 0.4 * math.sin(n * 1.7 + a * 5)
        out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{size * (1 - k * 0.6):.2f}" fill="{heat_color(0.75 - k * 0.5)}" opacity="{(1 - k) * flicker:.2f}"/>')

    return "".join(out)


# --- Safe zones ------------------------------------------------------------
# A shield dome with a honeycomb pattern. Each weekday has its own color and emblem while open;
# when locked every day turns red with a padlock (the day name stays on the bottom rim)

ZONE_SIZE = 768

ZONE_DAYS = [
    # (day name, main, light, dark, emblem)
    ("SUNDAY", "#ffc23a", "#fff0b0", "#2a1a02", "sun"),
    ("MONDAY", "#7ab8ff", "#d8ecff", "#061226", "moon"),
    ("TUESDAY", "#36f0a0", "#b8ffe0", "#03241a", "shield"),
    ("WEDNESDAY", "#b07aff", "#e8d8ff", "#160828", "atom"),
    ("THURSDAY", "#2ee0ff", "#c0f6ff", "#021c24", "bolt"),
    ("FRIDAY", "#ff6ad5", "#ffd0f2", "#2a0620", "heart"),
    ("SATURDAY", "#e0a060", "#ffe0c0", "#241404", "wolf"),
]

ZONE_LOCKED = ("#ff4a4a", "#ffb0a8", "#2a0608")


def hexgrid(color):
    # Honeycomb shield pattern, fading in toward the rim
    out = []
    r = 5.2
    w = math.sqrt(3) * r

    for row in range(-12, 13):
        for col in range(-12, 13):
            x = 48 + col * w + (w / 2 if row % 2 else 0)
            y = 48 + row * r * 1.5

            if (x - 48) ** 2 + (y - 48) ** 2 > 44 ** 2:
                continue

            pts = " ".join(
                f"{x + r * 0.92 * math.cos(math.radians(60 * i + 30)):.2f},{y + r * 0.92 * math.sin(math.radians(60 * i + 30)):.2f}"
                for i in range(6)
            )

            d = math.hypot(x - 48, y - 48) / 44
            out.append(f'<polygon points="{pts}" fill="none" stroke="{color}" stroke-width="0.5" opacity="{0.15 + 0.55 * d ** 2:.2f}"/>')

    return "".join(out)


def zone_emblem(kind, main, light, dark):
    stroke = f'stroke="{light}" stroke-width="1.4" stroke-linejoin="round"'

    if kind == "sun":
        rays = "".join(
            f'<path d="M46 31 L48 25 L50 31 Z" fill="{main}" {stroke} transform="rotate({a} 48 48)"/>'
            for a in range(0, 360, 30)
        )

        return rays + f'<circle cx="48" cy="48" r="11" fill="{main}" {stroke}/><circle cx="48" cy="48" r="5" fill="{light}"/>'

    if kind == "moon":
        stars = "".join(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{light}"/>' for x, y, r in ((58, 38, 1.4), (61, 50, 1), (55, 58, 1.2)))

        # Crescent: a disc with an offset disc masked out of it
        return (
            '<mask id="crescent"><circle cx="46" cy="48" r="15" fill="#fff"/><circle cx="53" cy="44" r="12.5" fill="#000"/></mask>'
            f'<circle cx="46" cy="48" r="15" fill="{main}" {stroke} mask="url(#crescent)"/>'
            + stars
        )

    if kind == "shield":
        return (
            f'<path d="M48 32 L62 37 C62 50 57 59 48 64 C39 59 34 50 34 37 Z" fill="{main}" fill-opacity="0.9" {stroke}/>'
            f'<path d="M45.5 40 H50.5 V45.5 H56 V50.5 H50.5 V56 H45.5 V50.5 H40 V45.5 H45.5 Z" fill="{dark}"/>'
        )

    if kind == "atom":
        orbits = "".join(
            f'<ellipse cx="48" cy="48" rx="15" ry="5.5" fill="none" stroke="{main}" stroke-width="2" transform="rotate({a} 48 48)"/>'
            for a in (0, 60, 120)
        )

        return orbits + f'<circle cx="48" cy="48" r="4.5" fill="{light}" stroke="{main}" stroke-width="1"/>'

    if kind == "bolt":
        return f'<path d="M52 30 L39 50 L47 50 L43 66 L58 44 L50 44 L55 30 Z" fill="{main}" {stroke}/>'

    if kind == "heart":
        return f'<path d="M48 63 C30 51 33 33 48 41 C63 33 66 51 48 63 Z" fill="{main}" {stroke}/>' + f'<ellipse cx="42" cy="43" rx="3" ry="2" fill="{light}" opacity="0.7"/>'

    if kind == "wolf":
        return (
            f'<path d="M48 65 L40 57 L35 46 L34 29 L43 38 L48 37 L53 38 L62 29 L61 46 L56 57 Z" fill="{main}" {stroke}/>'
            f'<path d="M48 65 L43 56 L48 51 L53 56 Z" fill="{light}"/>'
            f'<path d="M40 45 L46 47 L41 49 Z M56 45 L50 47 L55 49 Z" fill="{dark}"/>'
            f'<circle cx="48" cy="58.5" r="1.8" fill="{dark}"/>'
        )

    # Padlock (locked state)
    return (
        f'<rect x="38" y="46" width="20" height="16" rx="2.5" fill="{main}" {stroke}/>'
        f'<path d="M42 46 V40 A6 6 0 0 1 54 40 V46" fill="none" stroke="{light}" stroke-width="2.6"/>'
        f'<circle cx="48" cy="52.5" r="2" fill="{dark}"/><rect x="47.2" y="53" width="1.6" height="5" fill="{dark}"/>'
    )


def safe_zone(day, locked):
    name, main, light, dark, emblem = ZONE_DAYS[day]

    if locked:
        main, light, dark = ZONE_LOCKED
        emblem = "lock"

    label = "LOCKED" if locked else "SAFE ZONE"

    ticks = "".join(
        f'<rect x="47.4" y="3.5" width="1.2" height="{3 if i % 3 else 5}" fill="{light}" opacity="0.8" transform="rotate({i * 10} 48 48)"/>'
        for i in range(36)
    )

    return (
        f'<defs><radialGradient id="dome" cx="0.5" cy="0.42" r="0.6"><stop offset="0" stop-color="{main}" stop-opacity="0.35"/>'
        f'<stop offset="0.6" stop-color="{dark}" stop-opacity="0.85"/><stop offset="1" stop-color="{dark}"/></radialGradient>'
        f'<radialGradient id="rim"><stop offset="0.86" stop-color="{main}" stop-opacity="0"/>'
        f'<stop offset="0.97" stop-color="{main}" stop-opacity="0.9"/><stop offset="1" stop-color="{light}"/></radialGradient>'
        '<filter id="zglow" x="-0.5" y="-0.5" width="2" height="2"><feGaussianBlur stdDeviation="1.5"/></filter>'
        '<path id="top_arc" d="M18 48 A30 30 0 0 1 78 48"/><path id="bottom_arc" d="M14 50 A34 34 0 0 0 82 50"/></defs>'
        f'<circle cx="48" cy="48" r="47" fill="url(#dome)"/>'
        + hexgrid(main)
        + '<circle cx="48" cy="48" r="47" fill="url(#rim)"/>'
        + ticks
        + f'<circle cx="48" cy="48" r="27" fill="none" stroke="{light}" stroke-width="0.6" opacity="0.6" stroke-dasharray="2 2"/>'
        + f'<circle cx="48" cy="48" r="20" fill="{main}" opacity="0.35" filter="url(#zglow)"/>'
        + zone_emblem(emblem, main, light, dark)
        + f'<text font-family="DejaVu Sans" font-weight="bold" font-size="7" letter-spacing="1.6" fill="{light}" text-anchor="middle">'
        f'<textPath href="#top_arc" startOffset="50%">{label}</textPath></text>'
        + f'<text font-family="DejaVu Sans" font-weight="bold" font-size="4.2" letter-spacing="1.2" fill="{light}" opacity="0.75" text-anchor="middle">'
        f'<textPath href="#bottom_arc" startOffset="50%">{name}</textPath></text>'
        + '<ellipse cx="38" cy="22" rx="18" ry="7" fill="#fff" opacity="0.12" transform="rotate(-20 38 22)"/>'
    )


# --- Favicon ---------------------------------------------------------------
# A white interceptor flying diagonally with a cyan engine trail, on the site's dark navy
# (--bg / --accent / --accent_2 in style.css). Kept bold and simple so it reads at 16px


def favicon(rounded=True):
    rx = 20 if rounded else 0

    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">'
        '<defs>'
        '<radialGradient id="fbg" cx="0.65" cy="0.3" r="0.9"><stop offset="0" stop-color="#1b2550"/><stop offset="1" stop-color="#070a12"/></radialGradient>'
        '<linearGradient id="ftrail" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#5ee1f5" stop-opacity="0"/><stop offset="1" stop-color="#5ee1f5"/></linearGradient>'
        '<linearGradient id="fhull" x1="0" x2="1"><stop offset="0" stop-color="#9fb4d8"/><stop offset="0.5" stop-color="#ffffff"/><stop offset="1" stop-color="#9fb4d8"/></linearGradient>'
        '<filter id="fglow" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="3"/></filter>'
        '</defs>'
        f'<rect width="96" height="96" rx="{rx}" fill="url(#fbg)"/>'
        # Orbit arc and a few stars
        '<path d="M14 70 A40 40 0 0 1 70 14" fill="none" stroke="#a68bfa" stroke-width="3" stroke-linecap="round" opacity="0.55"/>'
        '<circle cx="78" cy="74" r="2.2" fill="#fff" opacity="0.8"/><circle cx="22" cy="24" r="1.8" fill="#fff" opacity="0.6"/>'
        '<circle cx="84" cy="44" r="1.4" fill="#fff" opacity="0.5"/>'
        # Ship, pointing up and rotated 45 degrees toward the top-right
        '<g transform="rotate(45 48 48)">'
        '<path d="M42 66 L54 66 L51 98 L45 98 Z" fill="url(#ftrail)" opacity="0.9" transform="translate(0 -6)"/>'
        '<ellipse cx="48" cy="64" rx="9" ry="7" fill="#5ee1f5" filter="url(#fglow)"/>'
        '<path d="M48 10 L55 32 L57 44 L76 60 L78 68 L58 64 L55 70 L41 70 L38 64 L18 68 L20 60 L39 44 L41 32 Z" '
        'fill="url(#fhull)" stroke="#0a1020" stroke-width="3" stroke-linejoin="round"/>'
        '<path d="M60 56 L74 63 L76 67 L60 63 Z M36 56 L22 63 L20 67 L36 63 Z" fill="#2f7de0"/>'
        '<ellipse cx="48" cy="34" rx="4" ry="8" fill="#2f7de0" stroke="#0a1020" stroke-width="1.5"/>'
        '<ellipse cx="46.8" cy="31" rx="1.3" ry="2.6" fill="#fff" opacity="0.8"/>'
        '</g>'
        '</svg>\n'
    )


def write_favicon():
    # favicon.svg (modern browsers), favicon.png (fallback), favicon.ico (legacy /favicon.ico requests)
    # and apple-touch-icon.png (iOS draws its own rounded corners, so it gets a square background).
    # The square variant is only an intermediate, so it's removed afterwards
    out_dir = PUBLIC
    svg_path = os.path.join(out_dir, "favicon.svg")
    square_path = os.path.join(out_dir, "favicon_square.svg")

    with open(svg_path, "w") as f:
        f.write(favicon())

    with open(square_path, "w") as f:
        f.write(favicon(rounded=False))

    def render(src, size, name):
        subprocess.run(["magick", "-background", "none", "-density", "600", src, "-resize", f"{size}x{size}", f"PNG32:{os.path.join(out_dir, name)}"], check=True)

    render(svg_path, 512, "favicon.png")
    render(square_path, 180, "apple-touch-icon.png")

    for size in (16, 32, 48):
        render(svg_path, size, f"ico_{size}.png")

    ico_parts = [os.path.join(out_dir, f"ico_{size}.png") for size in (16, 32, 48)]
    subprocess.run(["magick", *ico_parts, os.path.join(out_dir, "favicon.ico")], check=True)

    for part in ico_parts + [square_path]:
        os.remove(part)


def clear_outputs():
    # Remove previously generated sprites so renamed or dropped ones don't linger
    for kind in ("ships", "lasers", "charges", "bigs", "mines", "warps", "zones", "explosions", "flames", "spores"):
        out_dir = os.path.join(PUBLIC, "img", kind)
        os.makedirs(out_dir, exist_ok=True)

        for name in os.listdir(out_dir):
            if name.endswith((".svg", ".png")):
                os.remove(os.path.join(out_dir, name))


def write(rel_dir, name, body, size=96):
    # Write one SVG into public/img/<dir>/. The size is only its natural size,
    # the game picks the resolution it rasterizes at
    svg_path = os.path.join(PUBLIC, "img", rel_dir, f"{name}.svg")
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="{size}" height="{size}">{DEFS}{body}</svg>\n'

    with open(svg_path, "w") as f:
        f.write(svg)


DEFS = defs().replace("</defs>", WARP_DEFS + "</defs>")
clear_outputs()

for n, body in ships.items():
    write("ships", f"ship{n}", body)

for key, body in weapons.items():
    rel_dir, name = key.split("/")
    write(rel_dir, name, body)

# Warp animation frames: warp1-4 active loop, warp5-7 destroyed loop
for i in range(7):
    write("warps", f"warp{i + 1}", warp(i, dead=i >= 4), WARP_SIZE)

# Safe zones: safe_zone_N.svg (open) and safe_zone_N_locked.svg, N = 1 (Sunday) .. 7 (Saturday)
for day in range(7):
    write("zones", f"safe_zone_{day + 1}", safe_zone(day, False), ZONE_SIZE)
    write("zones", f"safe_zone_{day + 1}_locked", safe_zone(day, True), ZONE_SIZE)

for n in range(EXPLOSION_FRAMES):
    write("explosions", f"explosion{n + 1}", explosion(n), EXPLOSION_SIZE)

# Flame laser animation: flame_1-6 loop
for n in range(FLAME_FRAMES):
    write("flames", f"flame_{n + 1}", flame(n))

# Spore laser animation: spore_1-6 loop
for n in range(SPORE_FRAMES):
    write("spores", f"spore_{n + 1}", spore(n))

write_favicon()

print(
    f"Generated {len(ships)} ships, {len(weapons)} weapon sprites, 7 warp frames, {EXPLOSION_FRAMES} explosion frames, "
    f"{FLAME_FRAMES} flame frames, {SPORE_FRAMES} spore frames, 14 safe zones and the favicon"
)
