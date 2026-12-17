"""Dựng data/zone_maps.json: Đầm Sương Lam, Cảng Hải Đăng và bốn vùng biển (Giai đoạn 8A).

Chạy lại khi muốn đổi bố cục: python tools/make_zone_maps.py
Có thể sửa tay file JSON; server tự kiểm tra mọi cửa và điểm đến khi khởi động.
"""
from __future__ import annotations

import json
import math
import random
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "data" / "zone_maps.json"
T = 32


class Grid:
    def __init__(self, w: int, h: int, fill: str) -> None:
        self.w, self.h = w, h
        self.c = [[fill] * w for _ in range(h)]

    def rect(self, x, y, w, h, ch, only=None):
        for j in range(y, y + h):
            for i in range(x, x + w):
                if 0 <= i < self.w and 0 <= j < self.h and (only is None or self.c[j][i] in only):
                    self.c[j][i] = ch

    def blob(self, cx, cy, rx, ry, ch, only=None, seed=0):
        rng = random.Random(seed)
        p = [rng.uniform(0, 6.28) for _ in range(3)]
        for j in range(self.h):
            for i in range(self.w):
                a = math.atan2(j - cy, i - cx)
                wob = 1 + 0.07 * math.sin(3 * a + p[0]) + 0.05 * math.sin(5 * a + p[1])
                if math.hypot((i - cx) / rx, (j - cy) / ry) <= wob and (only is None or self.c[j][i] in only):
                    self.c[j][i] = ch

    def scatter(self, n, ch, only, seed, keep=()):
        rng = random.Random(seed)
        for _ in range(n):
            x, y = rng.randrange(1, self.w - 1), rng.randrange(1, self.h - 1)
            if self.c[y][x] in only and all(math.hypot(x - kx, y - ky) > r for kx, ky, r in keep):
                self.c[y][x] = ch

    def rows(self):
        return ["".join(r) for r in self.c]


def tile(name, walkable, color, **extra):
    return {"name": name, "walkable": walkable, "color": color, **extra}


LAND = {
    ".": tile("Cỏ", True, "#bfe8b0"), "*": tile("Cỏ hoa", True, "#bfe8b0"), ":": tile("Đường đất", True, "#efd6b0"),
    "r": tile("Đường lát đá", True, "#ebe1ee"), "p": tile("Bến cảng", True, "#f3e6ef"), "=": tile("Cầu gỗ", True, "#e0b98a"),
    "T": tile("Cây", False, "#bfe8b0"), "B": tile("Nhà", False, "#f3e6ef"), ",": tile("Cát", True, "#fbe9c0"),
    "P": tile("Cây dừa", False, "#fbe9c0"), "R": tile("Tảng đá", False, "#d9d2e0"), "~": tile("Biển", False, "#9ad7f0"),
}
SEA = {
    "~": tile("Mặt biển", True, "#8fcdea"), "x": tile("Đá ngầm", False, "#5f9fc4"), "R": tile("Đảo đá", False, "#c9bfd6"),
    "m": tile("Bãi đá", False, "#d9d2e0"), ",": tile("Cồn cát", False, "#fbe9c0"), "P": tile("Cây dừa", False, "#fbe9c0"),
}


def at(x, y):
    return {"x": round((x + 0.5) * T), "y": round((y + 0.5) * T)}


def marsh():
    g = Grid(56, 42, ".")
    g.scatter(260, "*", ".", 1)
    # Vòng tre và cây bao quanh
    for j in range(42):
        for i in range(56):
            edge = min(i, j, 55 - i, 41 - j)
            if edge < 2:
                g.c[j][i] = "b" if (i * 7 + j * 3) % 5 < 3 else "T"
    # Đầm lớn: nước nông viền ngoài, nước sâu ở giữa
    g.blob(31, 19, 21, 14, "s", ".*", 3)
    g.blob(31, 19, 17.5, 11, "d", "s", 3)
    # Ao sen phía tây nam
    g.blob(15, 32, 8, 4.6, "s", ".*s", 5)
    g.blob(15, 32, 6.4, 3.4, "l", "s", 5)
    # Lau sậy mọc thành dải ở mép nước
    for x, y, w, h in ((14, 10, 2, 5), (22, 6, 6, 1), (44, 8, 4, 1), (48, 13, 1, 5), (47, 26, 2, 3), (34, 31, 6, 1), (24, 30, 4, 1), (12, 22, 2, 4)):
        g.rect(x, y, w, h, "e", "sd")
    # Đảo nhỏ có đình giữa đầm
    g.blob(30, 19, 5, 3.6, ".", "dsle", 9)
    g.rect(27, 17, 1, 1, "*")
    # Cầu gỗ: tây - đảo - đông, bắc - đảo - nam
    water = "dsle"
    g.rect(8, 20, 19, 1, "=", water)
    g.rect(33, 20, 20, 1, "=", water)
    g.rect(30, 3, 1, 14, "=", water)
    g.rect(30, 22, 1, 14, "=", water)
    # Sân gỗ của chợ nổi và hai chỗ câu nhô ra
    g.rect(38, 13, 8, 5, "=", water)
    g.rect(41, 18, 1, 2, "=", water)
    g.rect(20, 21, 1, 4, "=", water)
    g.rect(18, 24, 5, 1, "=", water)
    g.rect(30, 25, 5, 1, "=", water)
    # Cầu ra giữa ao sen
    g.rect(15, 27, 1, 5, "=", "sl")
    # Bến thuyền nhỏ
    g.rect(4, 14, 8, 5, "q", ".*s")
    g.rect(5, 18, 1, 1, "=", "q.")
    g.rect(5, 15, 1, 4, "=", "q")
    g.rect(9, 15, 1, 4, "=", "q")
    # Lối đi
    g.rect(3, 20, 6, 2, ":", ".*s")
    g.rect(4, 19, 8, 1, ":", ".*sq")
    g.rect(3, 22, 2, 15, ":", ".*")
    g.rect(3, 36, 28, 2, ":", ".*s")
    g.rect(30, 34, 2, 3, ":", ".*s")
    g.rect(52, 6, 2, 16, ":", ".*s")
    g.rect(29, 3, 25, 2, ":", ".*s")
    g.rect(14, 26, 3, 1, ":", ".*s")
    g.rect(5, 26, 10, 1, ":", ".*s")
    buildings = [
        {"x": 6, "y": 28 - 5, "w": 4, "h": 2, "wall": "#e9dcc0", "roof": "#6f9c8c", "name": "Bến Đò Sương Lam", "style": "stilt"},
        {"x": 40, "y": 13, "w": 4, "h": 2, "wall": "#f6e3c4", "roof": "#e58fa6", "name": "Chợ Nổi Sen Hồng", "style": "stilt"},
    ]
    scenery = [
        {"type": "pavilion", "x": 29, "y": 16, "w": 3, "h": 2, "name": "Đình Vọng Sương"},
        {"type": "stilt_house", "x": 47, "y": 33, "w": 4, "h": 2, "name": "Nhà sàn"},
        {"type": "stilt_house", "x": 8, "y": 5, "w": 4, "h": 2, "name": "Nhà sàn"},
    ]
    for b in buildings + scenery:
        g.rect(b["x"], b["y"], b["w"], b["h"], "B")
    g.rect(5, 25, 6, 1, ":", ".*sq")
    g.rect(29, 18, 3, 1, ".", "ds=*")
    g.scatter(46, "b", ".*", 21, [(30, 19, 7), (8, 24, 4), (41, 15, 6), (15, 27, 3), (30, 35, 3)])
    g.scatter(26, "y", ".*s", 22, [(30, 19, 4), (8, 24, 4), (41, 15, 6), (15, 27, 3), (30, 35, 3)])
    lamps = [(7, 19), (26, 21), (34, 18), (31, 34), (4, 35), (52, 19), (39, 17), (45, 17), (16, 36), (11, 25), (51, 5)]
    return {
        "map_id": "marsh", "name": "Đầm Sương Lam", "palette": "marsh", "tile_size": T, "width": 56, "height": 42,
        "arrival": at(8, 25), "spawn": at(8, 25), "center": at(30, 18),
        "tiles": {k: LAND[k] for k in ".*:=TB"} | {
            "d": tile("Nước đục", False, "#7fb3a8"),
            "s": tile("Nước nông", True, "#a9d3bf", speed=0.55, soak=45),
            "l": tile("Ao sen", True, "#b4dcb4", speed=0.5, soak=55),
            "e": tile("Lau sậy", False, "#a8c48a"), "q": tile("Nước bến thuyền", False, "#8cc0b4"),
            "b": tile("Bụi tre", False, "#9ccf8c"), "y": tile("Đá rêu", False, "#b5c4a6"),
        },
        "fish_locations": {"d": "marsh_deep", "s": "marsh_reed", "e": "marsh_reed", "l": "marsh_lotus", "q": "marsh_pier"},
        "zones": [
            {"id": "marsh_lotus", "name": "Ao Sen Hồng", "x": 7, "y": 26, "w": 17, "h": 11, "color": "#e58fa6", "label_y": 35.2},
            {"id": "marsh_pier", "name": "Bến Đò Nhỏ", "x": 2, "y": 12, "w": 11, "h": 14, "color": "#6f9c8c", "label_y": 13},
            {"id": "marsh_market", "name": "Chợ Nổi", "x": 37, "y": 11, "w": 10, "h": 8, "color": "#e0a064", "label_y": 17.1},
            {"id": "marsh_heart", "name": "Đảo Đình Cổ", "x": 25, "y": 15, "w": 11, "h": 8, "color": "#7fb3a8", "label_y": 21.2},
            {"id": "marsh_bank", "name": "Bờ Lau", "x": 0, "y": 0, "w": 56, "h": 42, "color": "#8fb87a", "label_y": 4.3},
        ],
        "buildings": buildings, "scenery": scenery,
        "props": [{"type": "lantern", "x": x, "y": y} for x, y in lamps] + [{"type": "sampan", "x": 7, "y": 16}, {"type": "sampan", "x": 46, "y": 16}],
        "docks": [], "rows": g.rows(),
    }


def harbor():
    g = Grid(56, 40, "~")
    g.rect(0, 0, 56, 24, ".")
    g.scatter(200, "*", ".", 4)
    for j in range(13):
        for i in range(56):
            if j < 2 or i < 1 or i > 54 or (j < 9 and (i * 5 + j * 11) % 13 == 0):
                g.c[j][i] = "T"
    g.rect(2, 17, 52, 3, "r")
    g.rect(2, 20, 52, 4, "p")
    g.rect(0, 13, 2, 11, ",")
    g.rect(54, 13, 2, 11, ",")
    g.rect(0, 24, 2, 3, ",")
    g.rect(26, 9, 4, 8, "r")
    g.rect(20, 9, 16, 2, "r")
    for x, w, h in ((11, 2, 9), (27, 2, 12), (43, 2, 9)):
        g.rect(x, 24, w, h, "=")
    g.rect(24, 35, 8, 1, "=")
    for x, y in ((20, 31), (21, 32), (36, 33), (49, 30), (50, 31), (5, 33)):
        g.c[y][x] = "R"
    for x, y in ((0, 14), (1, 19), (55, 15), (54, 22)):
        g.c[y][x] = "P"
    buildings = [
        {"x": 4, "y": 15, "w": 4, "h": 2, "wall": "#eef6ff", "roof": "#7fb4dc", "name": "Trạm Cảng Hải Đăng"},
        {"x": 13, "y": 15, "w": 4, "h": 2, "wall": "#f4fbff", "roof": "#5fa8d8", "name": "Tiệm Cần Câu Hải Đăng"},
        {"x": 21, "y": 15, "w": 5, "h": 2, "wall": "#fff3e0", "roof": "#e0806c", "name": "Bến Thuê Thuyền"},
        {"x": 33, "y": 15, "w": 4, "h": 2, "wall": "#fff0e2", "roof": "#e0a85c", "name": "Quán Gió Biển"},
        {"x": 41, "y": 15, "w": 4, "h": 2, "wall": "#f4fffb", "roof": "#7fcdb2", "name": "Nhà Thuốc Cảng"},
    ]
    scenery = [{"type": "lighthouse", "x": 50, "y": 19, "w": 3, "h": 3, "name": "Hải Đăng Sao Mai"}]
    for b in buildings + scenery:
        g.rect(b["x"], b["y"], b["w"], b["h"], "B")
    lamps = [(3, 20), (10, 20), (18, 20), (26, 20), (31, 20), (39, 20), (47, 20), (11, 23), (43, 23)]
    return {
        "map_id": "harbor", "name": "Cảng Hải Đăng", "tile_size": T, "width": 56, "height": 40,
        "arrival": at(5, 17), "spawn": at(5, 17), "center": at(28, 19),
        "tiles": {k: LAND[k] for k in ".*rp=TB,PR~"},
        "zones": [
            {"id": "harbor_market", "name": "Phố Cảng", "x": 2, "y": 13, "w": 52, "h": 7, "color": "#7fa8e0", "label_y": 18.6},
            {"id": "harbor_quay", "name": "Bến Tàu", "x": 2, "y": 20, "w": 48, "h": 16, "color": "#e0806c", "label_y": 22.5},
            {"id": "harbor_light", "name": "Mũi Hải Đăng", "x": 50, "y": 18, "w": 6, "h": 8, "color": "#e0b040", "label_y": 22.4},
            {"id": "harbor_garden", "name": "Đồi Gió", "x": 0, "y": 0, "w": 56, "h": 13, "color": "#7fc08a", "label_y": 7},
        ],
        "buildings": buildings, "scenery": scenery,
        "props": [{"type": "lamp", "x": x, "y": y} for x, y in lamps] + [
            {"type": "sea_board", "x": 30, "y": 22}, {"type": "ice_crate", "x": 25, "y": 22}, {"type": "ice_crate", "x": 24, "y": 22},
            {"type": "barrel", "x": 15, "y": 22}, {"type": "barrel", "x": 41, "y": 22}, {"type": "bench", "x": 35, "y": 22},
            {"type": "bench", "x": 8, "y": 22}, {"type": "table", "x": 37, "y": 22}, {"type": "signpost", "x": 9, "y": 20},
        ],
        "moored": [{"type": "rowboat", "x": 14.2, "y": 30}, {"type": "motorboat", "x": 30.6, "y": 31}, {"type": "trawler", "x": 47.2, "y": 30}],
        "docks": [], "rows": g.rows(),
    }


def sea(map_id, name, seed, reefs, rocks, isles, zone_color):
    g = Grid(56, 42, "~")
    keep = [(6, 36, 5), (28, 21, 3)]
    rng = random.Random(seed)
    for _ in range(isles):
        x, y = rng.randrange(8, 48), rng.randrange(5, 34)
        if all(math.hypot(x - kx, y - ky) > r + 4 for kx, ky, r in keep):
            g.blob(x, y, rng.uniform(1.6, 3), rng.uniform(1.2, 2.2), ",", None, seed + x)
            g.c[y][x] = "P"
            keep.append((x, y, 3))
    for _ in range(rocks):
        x, y = rng.randrange(4, 52), rng.randrange(3, 37)
        if all(math.hypot(x - kx, y - ky) > r + 2 for kx, ky, r in keep):
            g.rect(x, y, rng.choice((2, 3)), 2, "m")
            g.c[y][x] = g.c[y + 1][x + 1] = "R"
            keep.append((x, y, 2))
    g.scatter(reefs, "x", "~", seed + 1, keep[:2])
    return {
        "map_id": map_id, "name": name, "tile_size": T, "width": 56, "height": 42,
        "arrival": at(6, 36), "spawn": at(6, 36), "center": at(28, 21),
        "tiles": SEA, "fish_locations": {"~": map_id, "x": map_id},
        "zones": [{"id": map_id, "name": name, "x": 0, "y": 0, "w": 56, "h": 42, "color": zone_color, "label_y": 38}],
        "buildings": [], "docks": [], "rows": g.rows(),
    }


def open_tiles(m):
    walk = {k for k, v in m["tiles"].items() if v["walkable"]}
    free = {(x, y) for y, r in enumerate(m["rows"]) for x, ch in enumerate(r) if ch in walk}
    start = (m["arrival"]["x"] // T, m["arrival"]["y"] // T)
    seen, todo = {start}, [start]
    while todo:
        x, y = todo.pop()
        for n in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if n in free and n not in seen:
                seen.add(n)
                todo.append(n)
    return free, seen, start in free


def seal(m, ch):
    """Ô đi được mà bị nhốt thì đổi thành ô chắn để không ai kẹt."""
    free, seen, ok = open_tiles(m)
    assert ok, m["map_id"]
    rows = [list(r) for r in m["rows"]]
    for x, y in free - seen:
        rows[y][x] = ch
    m["rows"] = ["".join(r) for r in rows]
    for b in m["buildings"]:
        assert (int(b["x"] + b["w"] / 2), b["y"] + b["h"]) in seen, b["name"]
    assert (m["center"]["x"] // T, m["center"]["y"] // T) in seen, m["map_id"]
    # Đồ trang trí chỉ đứng trên chỗ đi được (thuyền thì nằm dưới nước)
    if "props" in m:
        m["props"] = [p for p in m["props"] if p["type"] == "sampan" or (p["x"], p["y"]) in seen]


maps = [
    marsh(), harbor(),
    sea("sea_shore", "Ven Bờ Hải Đăng", 11, 26, 3, 3, "#6fb4d8"),
    sea("sea_bay", "Vịnh Ánh Trăng", 23, 34, 5, 4, "#8f9fe0"),
    sea("sea_deep", "Biển Xa", 37, 22, 4, 1, "#4f7fc0"),
    sea("sea_mist", "Quần Đảo Sương Đá", 51, 60, 14, 2, "#9aa8c4"),
]
for m in maps:
    seal(m, {"marsh": "y", "harbor": "T"}.get(m["map_id"], "x"))
text = json.dumps({"maps": maps}, ensure_ascii=False, indent=1)
OUT.write_text(text + "\n", encoding="utf-8")
for m in maps[:3]:
    print(m["name"])
    print("\n".join(m["rows"]))
