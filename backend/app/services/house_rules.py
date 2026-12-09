"""Luật thuần cho nhà ở: mặt bằng phòng, kiểm tra bố cục nội thất, dời đồ sang mẫu nhà khác, tính điểm độ đẹp.

Không đụng database — dùng chung cho lưu nội thất, nâng cấp nhà, tải bố cục và unit test.

Hệ tọa độ (đơn vị ô): mỗi tầng một lưới, gốc ở góc trên trái (xem data/house_templates.json).
- Phòng chiếm hình chữ nhật sàn; wall_rows hàng ô ngay phía trên là mặt tường của phòng đó (lớp wall dùng các ô này).
- Vườn: x = số thứ tự ô vườn (0..garden_slots-1), y = 0.
Lớp (layer): rug (thảm) | floor (đồ sàn) | top (đặt lên mặt đồ có surface) | wall | garden.
"""
from __future__ import annotations

from collections import Counter
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, replace

from app.services.game_data import BeautyConfig, FurnitureDef, HouseRoom, HouseTemplate

Cell = tuple[int, int]
CELL_PX = 32

# Lớp được phép theo kiểu đặt của món đồ
ALLOWED_LAYERS: dict[str, set[str]] = {
    "floor": {"floor"},
    "rug": {"rug"},
    "wall": {"wall"},
    "tabletop": {"top", "floor"},  # đồ để bàn đặt lên mặt bàn/kệ, hoặc để thẳng xuống sàn
    "garden": {"garden"},
}

_LAYER_HINT = {
    "floor": "phải đặt trên sàn",
    "rug": "là thảm, phải trải trên sàn",
    "wall": "phải treo lên tường",
    "tabletop": "phải đặt lên bàn/kệ hoặc trên sàn",
    "garden": "chỉ đặt được ngoài vườn",
}

ROOM_NAMES = {"studio": "phòng sinh hoạt", "living": "phòng khách", "kitchen": "bếp", "bathroom": "phòng tắm",
              "bedroom": "phòng ngủ", "hall": "sảnh", "study": "phòng đọc", "balcony": "ban công"}

# Đổi nhà: đồ ở loại phòng này thì tìm chỗ ở các loại phòng sau, theo thứ tự (cuối cùng mới tới phòng bất kỳ)
_SIMILAR = {
    "studio": ("studio", "living", "bedroom", "hall"),
    "living": ("living", "studio", "hall", "study", "bedroom"),
    "bedroom": ("bedroom", "studio", "living", "hall"),
    "hall": ("hall", "living", "study", "studio"),
    "study": ("study", "living", "hall", "bedroom", "studio"),
}
_BEDROOM_CATEGORIES = {"giuong", "tu"}


@dataclass(frozen=True)
class Spec:
    """Một món đồ đã/đang đặt. key: id trong DB hoặc id tạm của client."""

    key: int | str
    furniture_id: str
    floor: int
    layer: str
    x: int
    y: int
    rotation: int = 0


class LayoutError(Exception):
    def __init__(self, code: str, message: str, key: int | str | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.key = key


def footprint(fdef: FurnitureDef, rotation: int) -> tuple[int, int]:
    w, h = fdef.size
    return (h, w) if rotation % 2 == 1 else (w, h)


def cells(spec: Spec, fdef: FurnitureDef) -> list[Cell]:
    w, h = footprint(fdef, spec.rotation)
    return [(spec.x + dx, spec.y + dy) for dy in range(h) for dx in range(w)]


# ---------- Mặt bằng ----------
class FloorPlan:
    """Mặt bằng một tầng: ô nào thuộc phòng nào, ô tường treo đồ, ô thiết bị, ô phải chừa lối đi."""

    def __init__(self, template: HouseTemplate, floor: int, wall_rows: int) -> None:
        spec = template.floors[floor]
        self.rooms = {r.id: r for r in spec.rooms}
        self.floor_cells: dict[Cell, HouseRoom] = {}
        self.wall_cells: dict[Cell, HouseRoom] = {}
        self.fixture_cells: dict[Cell, str] = {}
        self.clear: set[Cell] = set()
        self.front: set[Cell] = set()  # ô đứng trước thiết bị: người chơi đặt đồ được, nhưng máy tự xếp thì tránh
        self.joined = joined = {frozenset(pair) for pair in spec.open}
        gw, gh = spec.grid
        for r in spec.rooms:
            for c in r.cells():
                if c in self.floor_cells or not (0 <= c[0] < gw and 0 <= c[1] < gh):
                    raise ValueError(f"{template.id}/{r.id}: phòng đè nhau hoặc ra ngoài lưới ở ô {c}")
                self.floor_cells[c] = r
        for r in spec.rooms:
            x, y, w, _ = r.rect
            for cx in range(x, x + w):
                above = self.floor_cells.get((cx, y - 1))
                if above is not None and frozenset((above.id, r.id)) in joined:
                    continue
                for cy in range(y - wall_rows, y):
                    if cy < 0 or (cx, cy) in self.floor_cells or (cx, cy) in self.wall_cells:
                        raise ValueError(f"{template.id}/{r.id}: thiếu chỗ cho mặt tường ở ô {(cx, cy)}")
                    self.wall_cells[(cx, cy)] = r
        for f in spec.fixtures:
            w, h = template.fixture_size(f.type)
            for c in [(f.x + dx, f.y + dy) for dy in range(h) for dx in range(w)]:
                if c not in self.floor_cells or c in self.fixture_cells:
                    raise ValueError(f"{template.id}/{f.id}: thiết bị nằm sai chỗ ở ô {c}")
                self.fixture_cells[c] = f.id
            if f.type == "stairs":
                self.clear.add((f.x, f.y + h))
            else:
                self.front.update(c for dx in range(w) if (c := (f.x + dx, f.y + h)) in self.floor_cells)
        for d in spec.doors:
            sides = ((d.x - 1, d.y), (d.x, d.y)) if d.dir == "v" else ((d.x, d.y - wall_rows - 1), (d.x, d.y))
            rooms = [self.floor_cells.get(c) for c in sides]
            if None in rooms or rooms[0] is rooms[1]:
                raise ValueError(f"{template.id}: cửa ở {(d.x, d.y)} không nối hai phòng")
            self.clear.update(sides)
            if d.dir == "h":
                for cy in range(d.y - wall_rows, d.y):
                    del self.wall_cells[(d.x, cy)]
        if floor == 0:
            self.clear.add(template.exit)
        bad = [c for c in self.clear if c not in self.floor_cells or c in self.fixture_cells]
        if bad:
            raise ValueError(f"{template.id}: lối đi bị chặn ở ô {bad[0]}")

    def walkable(self, taken: set[Cell], room: HouseRoom, given_up: Iterable[Cell] = ()) -> bool:
        """Với các ô đã có đồ, từ một cửa của phòng còn đi tới mọi cửa, cầu thang, thiết bị trong phòng (và phòng thông với nó).

        given_up: các ô đã lỡ bị chắn từ trước, không xét nữa.
        """
        group, todo = {room.id}, [room.id]
        while todo:
            here = todo.pop()
            more = {i for pair in self.joined if here in pair for i in pair} - group
            group |= more
            todo += more
        free = {c for c, r in self.floor_cells.items() if r.id in group and c not in taken and c not in self.fixture_cells}
        goals = {c for c in self.clear | self.front if self.floor_cells[c].id in group and c not in self.fixture_cells}
        goals.difference_update(given_up)
        if not goals <= free:
            return False
        path = [next(iter(goals))] if goals else []
        seen = set(path)
        while path:
            x, y = path.pop()
            for c in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if c not in free or c in seen:
                    continue
                a, b = self.floor_cells[(x, y)], self.floor_cells[c]
                if a is b or frozenset((a.id, b.id)) in self.joined:
                    seen.add(c)
                    path.append(c)
        return goals <= seen


def plan_of(template: HouseTemplate, floor: int, wall_rows: int) -> FloorPlan:
    cache = template.plans
    if (floor, wall_rows) not in cache:
        cache[(floor, wall_rows)] = FloorPlan(template, floor, wall_rows)
    return cache[(floor, wall_rows)]


def room_of(spec: Spec, template: HouseTemplate, wall_rows: int) -> HouseRoom | None:
    """Phòng chứa món đồ (None với đồ ngoài vườn hoặc nằm sai chỗ)."""
    if spec.layer == "garden" or not 0 <= spec.floor < len(template.floors):
        return None
    plan = plan_of(template, spec.floor, wall_rows)
    return (plan.wall_cells if spec.layer == "wall" else plan.floor_cells).get((spec.x, spec.y))


def room_at(template: HouseTemplate, floor: int, x: float, y: float, wall_rows: int) -> HouseRoom | None:
    """Phòng tại điểm pixel (x, y) của một tầng."""
    if not 0 <= floor < len(template.floors):
        return None
    return plan_of(template, floor, wall_rows).floor_cells.get((int(x // CELL_PX), int(y // CELL_PX)))


# ---------- Kiểm tra bố cục ----------
class Board:
    """Bố cục đang dựng dần: add() ném LayoutError nếu món mới không hợp lệ."""

    def __init__(self, template: HouseTemplate, catalog: dict[str, FurnitureDef], wall_rows: int) -> None:
        self.template, self.catalog, self.wall_rows = template, catalog, wall_rows
        self.occupied: dict[tuple[int, str], dict[Cell, str]] = {}
        self.surfaces: dict[int, set[Cell]] = {}
        self.indoor = 0

    def check(self, spec: Spec) -> FurnitureDef:
        fdef = self.catalog.get(spec.furniture_id)
        if fdef is None:
            raise LayoutError("UNKNOWN_FURNITURE", "Món đồ không tồn tại.", spec.key)
        if spec.layer not in ALLOWED_LAYERS[fdef.placement]:
            raise LayoutError("WRONG_LAYER", f"{fdef.name} {_LAYER_HINT[fdef.placement]}.", spec.key)
        if spec.rotation not in (0, 1, 2, 3) or (spec.rotation != 0 and not fdef.rotatable):
            raise LayoutError("BAD_ROTATION", f"{fdef.name} không xoay được.", spec.key)
        grid = self.occupied.get((spec.floor, spec.layer), {})
        if spec.layer == "garden":
            if spec.floor != 0 or spec.y != 0 or not (0 <= spec.x < self.template.garden_slots):
                raise LayoutError("GARDEN_SLOT", "Ô vườn không hợp lệ.", spec.key)
            if (spec.x, 0) in grid:
                raise LayoutError("OVERLAP", f"{fdef.name} bị chồng lên {grid[(spec.x, 0)]}.", spec.key)
            return fdef
        if self.indoor >= self.template.furniture_limit:
            raise LayoutError(
                "FURNITURE_LIMIT", f"{self.template.name} chỉ chứa tối đa {self.template.furniture_limit} món nội thất.")
        if not (0 <= spec.floor < len(self.template.floors)):
            raise LayoutError("BAD_FLOOR", "Nhà không có tầng này.", spec.key)
        plan = plan_of(self.template, spec.floor, self.wall_rows)
        area = plan.wall_cells if spec.layer == "wall" else plan.floor_cells
        mine = cells(spec, fdef)
        rooms = [area.get(c) for c in mine]
        room = rooms[0]
        if room is None or None in rooms:
            raise LayoutError("OUT_OF_ROOM", f"{fdef.name} nằm ra ngoài phòng.", spec.key)
        if any(r is not room for r in rooms):
            raise LayoutError("CROSSES_WALL", f"{fdef.name} phải nằm gọn trong một phòng.", spec.key)
        if fdef.rooms and room.type not in fdef.rooms:
            names = " hoặc ".join(ROOM_NAMES[r] for r in fdef.rooms)
            raise LayoutError("WRONG_ROOM", f"{fdef.name} chỉ đặt được trong {names}.", spec.key)
        if room.type == "balcony" and not fdef.outdoor:
            raise LayoutError("INDOOR_ONLY", f"{fdef.name} không để ngoài trời được, ban công chỉ đặt cây và đồ ngoài trời.", spec.key)
        for c in mine:
            if spec.layer == "floor" and c in plan.fixture_cells:
                raise LayoutError("FIXTURE_HERE", f"{fdef.name} vướng thiết bị cố định.", spec.key)
            if spec.layer == "floor" and c in plan.clear:
                raise LayoutError("BLOCKS_DOOR", f"{fdef.name} chắn mất cửa hoặc cầu thang.", spec.key)
            if c in grid:
                raise LayoutError("OVERLAP", f"{fdef.name} bị chồng lên {grid[c]}.", spec.key)
        return fdef

    def check_top(self, spec: Spec, fdef: FurnitureDef) -> None:
        if spec.layer == "top" and not set(cells(spec, fdef)) <= self.surfaces.get(spec.floor, set()):
            raise LayoutError("NO_SURFACE", f"{fdef.name} phải đặt lên bàn hoặc kệ.", spec.key)

    def add(self, spec: Spec) -> None:
        fdef = self.check(spec)
        grid = self.occupied.setdefault((spec.floor, spec.layer), {})
        for c in cells(spec, fdef) if spec.layer != "garden" else [(spec.x, 0)]:
            grid[c] = fdef.name
        if spec.layer == "floor" and fdef.surface:
            self.surfaces.setdefault(spec.floor, set()).update(cells(spec, fdef))
        self.indoor += spec.layer != "garden"

    def try_add(self, spec: Spec) -> bool:
        try:
            self.check_top(spec, self.check(spec))
        except LayoutError:
            return False
        self.add(spec)
        return True


def validate_layout(
    items: Iterable[Spec],
    template: HouseTemplate,
    catalog: dict[str, FurnitureDef],
    wall_rows: int,
) -> None:
    """Kiểm tra toàn bộ bố cục. Hợp lệ thì trả về None, sai thì ném LayoutError (kèm key món gây lỗi)."""
    items = list(items)
    board = Board(template, catalog, wall_rows)
    for spec in items:
        board.add(spec)
    for spec in items:  # đồ đặt lên trên phải nằm trọn trên mặt bàn/kệ
        board.check_top(spec, catalog[spec.furniture_id])


# ---------- Dời đồ sang mẫu nhà khác ----------
@dataclass(frozen=True)
class Source:
    """Món đồ từng ở đâu: loại phòng, phòng thứ mấy của loại đó, tầng, và vị trí tính từ góc phòng."""

    type: str
    index: int
    floor: int
    dx: int
    dy: int


def _rooms(template: HouseTemplate) -> Iterator[tuple[int, HouseRoom]]:
    for floor, f in enumerate(template.floors):
        for r in f.rooms:
            yield floor, r


def source_of(spec: Spec, template: HouseTemplate, catalog: dict[str, FurnitureDef], wall_rows: int) -> Source:
    room = room_of(spec, template, wall_rows)
    if room is None:
        return Source("living", 0, spec.floor, 0, 0)
    same = [r for _, r in _rooms(template) if r.type == room.type]
    x, y = room.rect[0], room.rect[1] - (wall_rows if spec.layer == "wall" else 0)
    kind = room.type
    fdef = catalog.get(spec.furniture_id)
    if kind == "studio" and fdef and fdef.category in _BEDROOM_CATEGORIES:
        kind = "bedroom"  # nhà lớn hơn có phòng ngủ riêng
    return Source(kind, same.index(room), spec.floor, spec.x - x, spec.y - y)


def relocate(
    items: list[Spec],
    sources: dict[int | str, Source],
    template: HouseTemplate,
    catalog: dict[str, FurnitureDef],
    wall_rows: int,
) -> tuple[list[Spec], list[Spec]]:
    """Xếp đồ vào mẫu nhà: phòng cùng loại trước, giữ vị trí tính từ góc phòng, vướng thì ô trống gần nhất.

    Trả về (giữ lại, cất vào kho); mỗi món luôn nằm ở đúng một trong hai danh sách.
    Đồ có ngăn chứa được xếp trước vì bên trong có thể đang có hàng; đồ trên bàn đi theo bàn.
    """
    board = Board(template, catalog, wall_rows)
    rooms = list(_rooms(template))
    kept: list[Spec] = []
    stored: list[Spec] = []
    at = {(s.floor, c): s for s in items if s.layer == "floor" and s.furniture_id in catalog and catalog[s.furniture_id].surface
          for c in cells(s, catalog[s.furniture_id])}
    landed: dict[int | str, Spec] = {}

    def order(s: Spec) -> tuple[int, int, str]:
        fdef = catalog.get(s.furniture_id)
        rank = {"floor": 1, "top": 2, "wall": 3, "rug": 4}.get(s.layer, 5)
        if fdef and fdef.storage:
            rank = 0
        return rank, -(fdef.size[0] * fdef.size[1]) if fdef else 0, str(s.key).zfill(12)

    def spots(s: Spec, fdef: FurnitureDef) -> Iterator[Spec]:
        src = sources[s.key]
        likes = _SIMILAR.get(src.type, (src.type,))

        def score(entry: tuple[int, HouseRoom]) -> tuple[int, int, int]:
            floor, r = entry
            same = [x for _, x in rooms if x.type == r.type]
            return likes.index(r.type) if r.type in likes else 99, (same.index(r) - src.index) % len(same), abs(floor - src.floor)

        layers = ("top", "floor") if s.layer == "top" else (s.layer,)
        for layer in layers:
            for floor, r in sorted(rooms, key=score):
                x0, y0, w, h = r.rect
                if layer == "wall":
                    y0, h = y0 - wall_rows, wall_rows
                fw, fh = footprint(fdef, s.rotation)
                near = sorted(((x, y) for x in range(w - fw + 1) for y in range(h - fh + 1)),
                              key=lambda c: (abs(c[0] - src.dx) + abs(c[1] - src.dy), c[1], c[0]))
                for x, y in near:
                    yield replace(s, floor=floor, layer=layer, x=x0 + x, y=y0 + y)

    def roomy(s: Spec, fdef: FurnitureDef) -> bool:
        if s.layer != "floor":
            return True
        plan = plan_of(template, s.floor, wall_rows)
        room = plan.floor_cells.get((s.x, s.y))
        before = set(board.occupied.get((s.floor, "floor"), {}))
        return room is not None and plan.walkable({*before, *cells(s, fdef)}, room, before)

    def valid(s: Spec) -> bool:
        try:
            board.check_top(s, board.check(s))
        except LayoutError:
            return False
        return True

    for s in sorted(items, key=order):
        fdef = catalog.get(s.furniture_id)
        place = None
        if s.layer == "garden":
            place = s if board.try_add(s) else None
        elif fdef:
            table = at.get((s.floor, (s.x, s.y))) if s.layer == "top" else None
            moved = landed.get(table.key) if table else None
            if moved is not None:
                follow = replace(s, floor=moved.floor, x=moved.x + s.x - table.x, y=moved.y + s.y - table.y)
                place = follow if board.try_add(follow) else None
            if place is None and board.indoor < template.furniture_limit:
                # Ưu tiên chỗ không bít lối đi; hết chỗ như vậy mới đặt tạm vào ô hợp lệ bất kỳ
                fits = [c for c in spots(s, fdef) if valid(c)]
                place = next((c for c in fits if roomy(c, fdef)), fits[0] if fits else None)
                if place is not None:
                    board.add(place)
        if place is None:
            stored.append(s)
        else:
            landed[s.key] = place
            kept.append(place)
    return kept, stored


def fit_to_template(
    items: list[Spec],
    current: HouseTemplate,
    target: HouseTemplate,
    catalog: dict[str, FurnitureDef],
    wall_rows: int,
) -> tuple[list[Spec], list[Spec]]:
    """Dời nội thất từ mẫu nhà đang ở sang mẫu khác. Trả về (giữ lại, cất vào kho)."""
    sources = {s.key: source_of(s, current, catalog, wall_rows) for s in items}
    return relocate(items, sources, target, catalog, wall_rows)


def fit_legacy(
    items: list[Spec],
    template: HouseTemplate,
    catalog: dict[str, FurnitureDef],
    wall_rows: int,
) -> tuple[list[Spec], list[Spec]]:
    """Đồ theo tọa độ cũ (mỗi tầng một phòng chung, chưa chia phòng) → nhà có phòng.

    Tầng trệt cũ thành phòng khách, tầng trên thành các phòng ngủ xếp từ trái sang; giường, tủ áo luôn về phòng ngủ.
    """
    def legacy(s: Spec) -> Source:
        fdef = catalog.get(s.furniture_id)
        bedroom = s.floor > 0 or (fdef is not None and fdef.category in _BEDROOM_CATEGORIES)
        if not bedroom:
            return Source("living", 0, 0, s.x, s.y)
        x, index = s.x, 0
        for r in (r for _, r in _rooms(template) if r.type == "bedroom"):
            if s.floor == 0 or x < r.rect[2]:
                break
            x, index = x - r.rect[2], index + 1
        return Source("bedroom", index, s.floor, x, s.y)

    return relocate(items, {s.key: legacy(s) for s in items}, template, catalog, wall_rows)


def compute_beauty(
    items: list[Spec],
    catalog: dict[str, FurnitureDef],
    cfg: BeautyConfig,
    template: HouseTemplate,
    custom_floor: bool,
    custom_wallpaper: bool,
    custom_exterior: bool,
) -> int:
    """Điểm độ đẹp: độ hiếm (đồ trùng giảm dần) + đa dạng danh mục/phong cách + hài hòa phong cách + tùy biến."""
    defs = [catalog[s.furniture_id] for s in items if s.furniture_id in catalog]
    score = template.tier * cfg.template_tier_bonus
    seen: Counter[str] = Counter()
    for d in defs:
        score += cfg.rarity_points[d.rarity] * cfg.duplicate_decay ** seen[d.id]
        seen[d.id] += 1
    interior = [d for d in defs if d.placement != "garden"]
    score += len({d.category for d in interior}) * cfg.category_bonus
    styles = Counter(d.style for d in interior)
    score += len(styles) * cfg.style_bonus
    if len(interior) >= 5 and styles.most_common(1)[0][1] / len(interior) >= cfg.harmony_ratio:
        score += cfg.harmony_bonus
    score += sum(cfg.garden_item_bonus for d in defs if d.placement == "garden")
    score += cfg.custom_floor_bonus if custom_floor else 0
    score += cfg.custom_wallpaper_bonus if custom_wallpaper else 0
    score += cfg.exterior_custom_bonus if custom_exterior else 0
    return int(round(score))
