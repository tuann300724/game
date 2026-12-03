"""Luật thuần cho nhà ở: kiểm tra bố cục nội thất, xếp lại khi đổi mẫu nhà, tính điểm độ đẹp.

Không đụng database — dùng chung cho lưu nội thất, nâng cấp nhà, tải bố cục và unit test.

Hệ tọa độ (đơn vị ô):
- Sàn: W × H ô của mẫu nhà, mỗi tầng một lưới. Ô cửa ra vào là (W // 2, H - 1) ở tầng 0.
- Tường: W × wall_rows ô ở bức tường phía sau.
- Vườn: x = số thứ tự ô vườn (0..garden_slots-1), y = 0.
Lớp (layer): rug (thảm) | floor (đồ sàn) | top (đặt lên mặt đồ có surface) | wall | garden.
"""
from __future__ import annotations

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, replace

from app.services.game_data import BeautyConfig, FurnitureDef, HouseTemplate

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


def cells(spec: Spec, fdef: FurnitureDef) -> list[tuple[int, int]]:
    w, h = footprint(fdef, spec.rotation)
    return [(spec.x + dx, spec.y + dy) for dy in range(h) for dx in range(w)]


def door_cell(template: HouseTemplate) -> tuple[int, int]:
    w, h = template.room
    return w // 2, h - 1


def _check_item(spec: Spec, fdef: FurnitureDef | None, template: HouseTemplate, wall_rows: int) -> FurnitureDef:
    if fdef is None:
        raise LayoutError("UNKNOWN_FURNITURE", "Món đồ không tồn tại.", spec.key)
    if spec.layer not in ALLOWED_LAYERS[fdef.placement]:
        raise LayoutError("WRONG_LAYER", f"{fdef.name} {_LAYER_HINT[fdef.placement]}.", spec.key)
    if spec.rotation not in (0, 1, 2, 3) or (spec.rotation != 0 and not fdef.rotatable):
        raise LayoutError("BAD_ROTATION", f"{fdef.name} không xoay được.", spec.key)

    if spec.layer == "garden":
        if spec.floor != 0 or spec.y != 0 or not (0 <= spec.x < template.garden_slots):
            raise LayoutError("GARDEN_SLOT", "Ô vườn không hợp lệ.", spec.key)
        return fdef

    if not (0 <= spec.floor < template.floors):
        raise LayoutError("BAD_FLOOR", "Nhà không có tầng này.", spec.key)
    room_w, room_h = template.room
    limit_h = wall_rows if spec.layer == "wall" else room_h
    w, h = footprint(fdef, spec.rotation)
    if spec.x < 0 or spec.y < 0 or spec.x + w > room_w or spec.y + h > limit_h:
        raise LayoutError("OUT_OF_ROOM", f"{fdef.name} nằm ra ngoài phòng.", spec.key)
    return fdef


def validate_layout(
    items: Iterable[Spec],
    template: HouseTemplate,
    catalog: dict[str, FurnitureDef],
    wall_rows: int,
) -> None:
    """Kiểm tra toàn bộ bố cục. Hợp lệ thì trả về None, sai thì ném LayoutError (kèm key món gây lỗi)."""
    items = list(items)
    interior = [s for s in items if s.layer != "garden"]
    if len(interior) > template.furniture_limit:
        raise LayoutError(
            "FURNITURE_LIMIT",
            f"{template.name} chỉ chứa tối đa {template.furniture_limit} món nội thất.",
        )

    occupied: dict[tuple[int, str], dict[tuple[int, int], int | str]] = {}
    surfaces: dict[int, set[tuple[int, int]]] = {}
    defs: dict[int | str, FurnitureDef] = {}
    door = door_cell(template)

    # Lượt 1: kiểm tra từng món + chiếm ô + ghi lại mặt để đồ (surface)
    for spec in items:
        fdef = _check_item(spec, catalog.get(spec.furniture_id), template, wall_rows)
        defs[spec.key] = fdef
        grid = occupied.setdefault((spec.floor, spec.layer), {})
        for cell in cells(spec, fdef) if spec.layer != "garden" else [(spec.x, 0)]:
            other = grid.get(cell)
            if other is not None:
                other_name = defs[other].name
                raise LayoutError("OVERLAP", f"{fdef.name} bị chồng lên {other_name}.", spec.key)
            grid[cell] = spec.key
            if spec.layer == "floor" and spec.floor == 0 and cell == door:
                raise LayoutError("BLOCKS_DOOR", f"{fdef.name} chắn mất cửa ra vào.", spec.key)
        if spec.layer == "floor" and fdef.surface:
            surfaces.setdefault(spec.floor, set()).update(cells(spec, fdef))

    # Lượt 2: đồ đặt lên trên phải nằm trọn trên mặt bàn/kệ
    for spec in items:
        if spec.layer == "top":
            fdef = defs[spec.key]
            if not set(cells(spec, fdef)) <= surfaces.get(spec.floor, set()):
                raise LayoutError("NO_SURFACE", f"{fdef.name} phải đặt lên bàn hoặc kệ.", spec.key)


def fit_to_template(
    items: list[Spec],
    template: HouseTemplate,
    catalog: dict[str, FurnitureDef],
    wall_rows: int,
) -> tuple[list[Spec], list[Spec]]:
    """Giữ lại tối đa đồ vừa với mẫu nhà mới; phần không vừa (ra ngoài phòng, mất tầng, vượt giới hạn) cất vào kho.

    Đồ có mặt để đồ được xét trước để đồ đặt trên chúng vẫn hợp lệ.
    """
    order = {"rug": 0, "floor": 1, "wall": 2, "garden": 3, "top": 4}
    kept: list[Spec] = []
    stored: list[Spec] = []
    for spec in sorted(items, key=lambda s: (order.get(s.layer, 9), str(s.key))):
        if spec.layer == "garden":
            # Vườn không bị tính vào giới hạn nội thất, chỉ cần ô vườn còn tồn tại
            if spec.x < template.garden_slots:
                kept.append(spec)
            else:
                stored.append(spec)
            continue
        try:
            validate_layout([*kept, spec], template, catalog, wall_rows)
            kept.append(spec)
        except LayoutError:
            stored.append(spec)
    return kept, stored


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


def moved(spec: Spec, **changes: int | str) -> Spec:
    return replace(spec, **changes)
