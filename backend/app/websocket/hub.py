"""Hub realtime: quản lý kết nối WebSocket, đồng bộ vị trí, chat theo khu vực.

Thiết kế:
- Server là nguồn sự thật: mỗi gói "move" được kiểm tra tần suất + tốc độ bằng services/movement.check_step.
  Sai thì gửi "correct" kéo client về vị trí hợp lệ; vi phạm dồn dập thì ngắt kết nối.
- Không phát từng gói: vòng tick (tick_hz) gom thay đổi và chỉ gửi người chơi trong bán kính quan tâm
  (interest_radius_px) và cùng cảnh (ngoài đảo hoặc cùng một căn nhà).
- Hai loại bản đồ: Sảnh chính (hub, mọi người thấy nhau) và đảo riêng (home, mỗi người một "không gian" riêng,
  không ai khác thấy). Chat chỉ có ở Sảnh: theo khu vực (village, lake...). Có lọc từ cấm + token bucket.
- Vị trí được ghi xuống DB định kỳ (db_flush_seconds) và khi ngắt kết nối.

Lưu ý: trạng thái nằm trong bộ nhớ một tiến trình — chạy nhiều worker cần chuyển sang Redis pub/sub.
"""
from __future__ import annotations

import asyncio
import json
import logging
import math
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from fastapi import WebSocket
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import Character
from app.services import clock
from app.services.chat_filter import clean_text, filter_text
from app.services.game_data import HUB_MAP, get_game_data
from app.services.movement import check_step

logger = logging.getLogger("game.ws")

FACINGS = {"up", "down", "left", "right"}
# e_*: hành động biểu cảm (khớp EMOTES trong frontend/src/systems/pixelChibi.js)
ANIMS = {"idle", "walk", "sit", "sleep", "fish",
         "e_wave", "e_cheer", "e_love", "e_laugh", "e_sad", "e_angry", "e_wow"}


@dataclass
class Peer:
    ws: WebSocket
    character_id: int
    name: str
    hair: str
    shirt: str
    level: int
    x: float
    y: float
    last_move: float  # time.monotonic() của lần di chuyển được chấp nhận gần nhất
    last_move_wall: datetime
    user_id: int = 0
    ip: str = ""
    gender: str = "neutral"
    body_type: str = "normal"
    hair_style: str = "classic"
    outfit: str = "tee"
    look: dict[str, str] = field(default_factory=dict)
    facing: str = "down"
    anim: str = "idle"
    map_id: str = "home"  # bản đồ ngoài trời đang đứng: "hub" (Sảnh chính) hoặc "home" (đảo riêng)
    scene: str = "island"  # "island" = ngoài trời; "house:<id>" = trong nhà
    island_pos: tuple[float, float] | None = None
    zone: str = "wild"
    dirty: bool = True
    db_dirty: bool = False
    visible: set[int] = field(default_factory=set)
    last_move_msg: float = 0.0
    chat_tokens: float = 0.0
    chat_updated: float = 0.0
    violations: deque = field(default_factory=deque)
    last_seen: float = field(default_factory=time.monotonic)
    last_chat_counted: float = -1e9
    send_lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    def public(self) -> dict[str, Any]:
        return {"id": self.character_id, "name": self.name, "hair": self.hair, "shirt": self.shirt, "level": self.level,
                "gender": self.gender, "body_type": self.body_type, "hair_style": self.hair_style, "outfit": self.outfit,
                "look": self.look,
                "x": round(self.x, 1), "y": round(self.y, 1), "f": self.facing, "a": self.anim}

    @property
    def in_hub(self) -> bool:
        return self.map_id == HUB_MAP and self.scene == "island"

    @property
    def space(self) -> str:
        """Không gian nhìn thấy nhau: cả Sảnh là một; mỗi đảo riêng / mỗi căn nhà là một không gian riêng."""
        if self.scene != "island":
            return self.scene
        return HUB_MAP if self.map_id == HUB_MAP else f"home:{self.character_id}"

    @property
    def chat_room(self) -> str:
        return f"zone:{self.zone}" if self.in_hub else self.space

    @property
    def room_name(self) -> str:
        if self.scene != "island":
            return "Trong nhà"
        if self.map_id != HUB_MAP:
            return "Đảo nhà"
        return zone_name(self.zone)


def zone_of(x: float, y: float, map_id: str = HUB_MAP) -> str:
    data = get_game_data()
    world = data.map(map_id) or data.world
    zone = world.zone_at(x, y)
    return zone["id"] if zone else "wild"


def zone_name(zone_id: str) -> str:
    if zone_id.startswith("house:"):
        return "Trong nhà"
    for z in get_game_data().world.zones:
        if z["id"] == zone_id:
            return z["name"]
    return "Sảnh chính"


class Hub:
    def __init__(self) -> None:
        self.peers: dict[int, Peer] = {}
        self.history: dict[str, deque] = {}
        self.session_factory: Callable[[], Session] = SessionLocal
        self._task: asyncio.Task | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._last_flush = 0.0
        self._last_online = 0.0

    # ---------- Vòng đời ----------
    def start(self) -> None:
        self._loop = asyncio.get_running_loop()
        if self._task is None or self._task.done():
            self._task = self._loop.create_task(self._run())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None
        await self.flush_positions(force=True)

    async def _run(self) -> None:
        while True:
            cfg = get_game_data().realtime.websocket
            started = time.monotonic()
            try:
                await self.tick()
            except Exception:  # một lỗi tick không được làm chết vòng lặp
                logger.exception("Lỗi trong vòng tick realtime")
            await asyncio.sleep(max(0.0, 1 / cfg.tick_hz - (time.monotonic() - started)))

    # ---------- Tiện ích ----------
    def live_position(self, character_id: int, map_id: str | None = None) -> tuple[float, float, datetime] | None:
        """Vị trí ngoài trời mới nhất (đã kiểm tra) của người chơi đang online — REST dùng để khỏi lệch với WS.

        map_id: chỉ trả về nếu người chơi đang ở đúng bản đồ này (tránh dùng tọa độ của bản đồ khác).
        """
        peer = self.peers.get(character_id)
        if peer is None or (map_id is not None and peer.map_id != map_id):
            return None
        if peer.scene == "island":
            return peer.x, peer.y, peer.last_move_wall
        if peer.island_pos:
            return peer.island_pos[0], peer.island_pos[1], peer.last_move_wall
        return None

    async def send(self, peer: Peer, payload: dict[str, Any]) -> None:
        try:
            async with peer.send_lock:
                await peer.ws.send_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
        except Exception:
            # Kết nối đã hỏng: vòng nhận sẽ tự dọn khi socket đóng
            pass

    async def close(self, peer: Peer, code: int, reason: str) -> None:
        await self.send(peer, {"type": "error", "code": code, "message": reason})
        try:
            await peer.ws.close(code=code, reason=reason[:120])
        except Exception:
            pass

    def online(self) -> list[dict[str, Any]]:
        return sorted(
            ({"id": p.character_id, "name": p.name, "level": p.level, "zone": p.room_name}
             for p in self.peers.values()),
            key=lambda e: e["name"].casefold(),
        )

    def kick_character_of_user(self, user_id: int) -> None:
        """Ngắt kết nối realtime của một tài khoản (gọi được từ thread của route REST, vd. khi đăng xuất)."""
        loop = self._loop
        if loop is None:
            return
        for peer in list(self.peers.values()):
            if peer.user_id == user_id:
                asyncio.run_coroutine_threadsafe(self.close(peer, 4001, "Phiên đăng nhập đã kết thúc."), loop)

    def teleport(self, character_id: int, map_id: str, x: float, y: float, at: datetime) -> None:
        """Đổi bản đồ cho người chơi đang online (gọi từ thread REST sau khi đi thuyền đã ghi DB).

        Gán trực tiếp (các thao tác đơn giản, an toàn với GIL) để vòng ghi DB không đè vị trí cũ lên vị trí mới;
        rồi báo client phòng chat mới trên event loop.
        """
        peer = self.peers.get(character_id)
        if peer is None:
            return
        peer.map_id = map_id
        peer.scene = "island"
        peer.island_pos = None
        peer.x, peer.y = x, y
        peer.zone = zone_of(x, y, map_id)
        peer.last_move = time.monotonic()
        peer.last_move_wall = at
        peer.db_dirty = False
        peer.dirty = True
        loop = self._loop
        if loop is not None:
            asyncio.run_coroutine_threadsafe(self._send_room(peer), loop)

    async def _send_room(self, peer: Peer) -> None:
        await self.send(peer, {"type": "room", "room": peer.chat_room, "room_name": peer.room_name,
                               "history": list(self.history.get(peer.chat_room, deque())) if peer.in_hub else []})

    def connections_from(self, ip: str) -> int:
        return sum(1 for p in self.peers.values() if p.ip == ip)

    # ---------- Vào / ra ----------
    async def join(self, peer: Peer) -> None:
        old = self.peers.get(peer.character_id)
        if old is not None:
            await self.close(old, 4000, "Tài khoản vừa đăng nhập ở nơi khác.")
            await self.leave(old)
        peer.zone = zone_of(peer.x, peer.y, peer.map_id)
        self.peers[peer.character_id] = peer
        cfg = get_game_data().realtime
        await self.send(peer, {
            "type": "welcome",
            "you": peer.public(),
            "server_time": clock.utcnow().isoformat() + "Z",
            "online": len(self.peers),
            "room": peer.chat_room,
            "room_name": peer.room_name,
            "map_id": peer.map_id,
            "history": list(self.history.get(peer.chat_room, deque()))[-cfg.chat.history_size:] if peer.in_hub else [],
        })

    def update_look(self, character: Any) -> None:
        """Nhân vật vừa thay đồ: cập nhật diện mạo của kết nối đang mở và đánh dấu gửi lại cho người xung quanh."""
        peer = self.peers.get(character.id)
        if peer is None:
            return
        peer.hair, peer.shirt = character.hair_color, character.shirt_color
        peer.hair_style, peer.outfit = character.hair_style, character.outfit
        peer.look = dict(character.look or {})
        peer.dirty = True

    async def leave(self, peer: Peer) -> None:
        if self.peers.get(peer.character_id) is not peer:
            return
        del self.peers[peer.character_id]
        for other in self.peers.values():
            if peer.character_id in other.visible:
                other.visible.discard(peer.character_id)
                await self.send(other, {"type": "gone", "ids": [peer.character_id]})
        await self._flush([peer])

    # ---------- Xử lý gói tin ----------
    async def handle(self, peer: Peer, msg: dict[str, Any]) -> None:
        peer.last_seen = time.monotonic()
        kind = msg.get("type")
        if kind == "move":
            await self.on_move(peer, msg)
        elif kind == "chat":
            await self.on_chat(peer, msg)
        elif kind == "scene":
            await self.on_scene(peer, msg)
        elif kind == "ping":
            await self.send(peer, {"type": "pong", "t": msg.get("t"), "server_time": clock.utcnow().isoformat() + "Z"})

    async def on_move(self, peer: Peer, msg: dict[str, Any]) -> None:
        data = get_game_data()
        cfg = data.realtime.websocket
        now = time.monotonic()
        # Giới hạn tần suất gói vị trí: gói đến quá dày bị bỏ qua (client gửi tối đa client_send_hz)
        if now - peer.last_move_msg < 0.8 / cfg.max_move_hz:
            return
        peer.last_move_msg = now
        try:
            x, y = float(msg["x"]), float(msg["y"])
        except (KeyError, TypeError, ValueError):
            return
        facing = msg.get("f") if msg.get("f") in FACINGS else peer.facing
        anim = msg.get("a") if msg.get("a") in ANIMS else "idle"

        if peer.scene == "island":
            world = data.map(peer.map_id) or data.home
            reason = check_step((peer.x, peer.y), (x, y), now - peer.last_move, data.actions.movement, world)
            if reason is not None:
                await self.violation(peer, reason)
                return
            new_zone = zone_of(x, y, peer.map_id)
            if new_zone != peer.zone:
                peer.zone = new_zone
                if peer.in_hub:
                    await self._send_room(peer)
            peer.db_dirty = True
            peer.last_move_wall = clock.utcnow()
        elif not (math.isfinite(x) and math.isfinite(y) and -200 <= x <= 2000 and -200 <= y <= 2000):
            return  # trong nhà: chỉ chặn số vô lý (không ảnh hưởng tiền/vật phẩm)
        if (x, y, facing, anim) != (peer.x, peer.y, peer.facing, peer.anim):
            peer.dirty = True
        peer.x, peer.y, peer.facing, peer.anim = x, y, facing, anim
        peer.last_move = now

    async def violation(self, peer: Peer, reason: str) -> None:
        cfg = get_game_data().realtime.websocket
        now = time.monotonic()
        peer.violations.append(now)
        while peer.violations and now - peer.violations[0] > cfg.violation_window_seconds:
            peer.violations.popleft()
        await self.send(peer, {"type": "correct", "x": peer.x, "y": peer.y, "reason": reason})
        if len(peer.violations) >= cfg.violation_kick_threshold:
            logger.warning("Ngắt kết nối nhân vật %s vì di chuyển bất thường", peer.character_id)
            await self.close(peer, 4003, "Phát hiện di chuyển bất thường.")

    async def on_scene(self, peer: Peer, msg: dict[str, Any]) -> None:
        scene = str(msg.get("scene", ""))
        if scene == peer.scene:
            return
        if scene.startswith("house:"):
            try:
                house_id = int(scene.split(":", 1)[1])
            except ValueError:
                return
            if not await asyncio.to_thread(self._can_view_house, peer.character_id, house_id):
                return
            if peer.scene == "island":
                peer.island_pos = (peer.x, peer.y)
            peer.scene = scene
            peer.x, peer.y = float(msg.get("x", 0)), float(msg.get("y", 0))
        elif scene == "island":
            if peer.island_pos is None:
                return
            peer.scene = "island"
            peer.x, peer.y = peer.island_pos
            peer.last_move = time.monotonic()
        else:
            return
        peer.dirty = True
        # Người cũ không còn nhìn thấy nhau sẽ nhận "gone" ở tick kế tiếp
        await self._send_room(peer)

    def _can_view_house(self, character_id: int, house_id: int) -> bool:
        from app.models import House
        from app.services.house_service import can_view

        with self.session_factory() as db:
            house = db.get(House, house_id)
            return house is not None and can_view(db, character_id, house)

    async def on_chat(self, peer: Peer, msg: dict[str, Any]) -> None:
        chat = get_game_data().realtime.chat
        text = clean_text(str(msg.get("text", "")), chat.max_length)
        if not text:
            return
        if not peer.in_hub:
            await self.send(peer, {"type": "chat_error", "message": "Đảo nhà chỉ có mình bạn — ra Sảnh chính để trò chuyện nhé!"})
            return
        now = time.monotonic()
        peer.chat_tokens = min(chat.rate_capacity, peer.chat_tokens + (now - peer.chat_updated) * chat.rate_refill_per_second)
        peer.chat_updated = now
        if peer.chat_tokens < 1:
            await self.send(peer, {"type": "chat_error", "message": "Bạn nhắn nhanh quá, chờ chút nhé!"})
            return
        peer.chat_tokens -= 1
        text, flagged = filter_text(text, chat.banned_words, chat.replacement)
        room = peer.chat_room
        entry = {"type": "chat", "from": peer.character_id, "name": peer.name, "text": text, "room": room,
                 "t": clock.utcnow().isoformat() + "Z"}
        hist = self.history.setdefault(room, deque(maxlen=chat.history_size))
        hist.append(entry)
        for other in list(self.peers.values()):
            if other.chat_room == room:
                await self.send(other, entry)
        if flagged:
            await self.send(peer, {"type": "chat_error", "message": "Một số từ không phù hợp đã bị ẩn."})
        # Chỉ tính chat vào nhiệm vụ/thành tựu thưa thớt — spam chat không cày được thưởng
        if now - peer.last_chat_counted >= chat.count_every_seconds:
            peer.last_chat_counted = now
            notices = await asyncio.to_thread(self._record_chat, peer.character_id)
            if notices:
                await self.send(peer, {"type": "notify", "notifications": notices})

    def _record_chat(self, character_id: int) -> list[dict[str, Any]]:
        from app.services.progress_service import record

        with self.session_factory() as db:
            notices = record(db, character_id, "chat_sent", 1)
            db.commit()
            return notices

    # ---------- Tick ----------
    async def tick(self) -> None:
        cfg = get_game_data().realtime.websocket
        radius = cfg.interest_radius_px
        radius2 = radius ** 2
        peers = list(self.peers.values())
        now_ms = int(time.time() * 1000)
        # Lưới không gian: ô cạnh = bán kính quan tâm → mỗi người chỉ cần xét 9 ô lân cận (thay vì mọi người)
        grid: dict[tuple[str, int, int], list[Peer]] = {}
        for p in peers:
            grid.setdefault((p.space, int(p.x // radius), int(p.y // radius)), []).append(p)
        for viewer in peers:
            cx, cy = int(viewer.x // radius), int(viewer.y // radius)
            near = {
                p.character_id: p
                for dx in (-1, 0, 1) for dy in (-1, 0, 1)
                for p in grid.get((viewer.space, cx + dx, cy + dy), ())
                if p is not viewer and (p.x - viewer.x) ** 2 + (p.y - viewer.y) ** 2 <= radius2
            }
            states = [p.public() for cid, p in near.items() if p.dirty or cid not in viewer.visible]
            gone = [cid for cid in viewer.visible if cid not in near]
            viewer.visible = set(near)
            if states or gone:
                await self.send(viewer, {"type": "snapshot", "t": now_ms, "players": states, "gone": gone})
        for p in peers:
            p.dirty = False

        mono = time.monotonic()
        if mono - self._last_online > 5:
            self._last_online = mono
            count = len(self.peers)
            for p in peers:
                await self.send(p, {"type": "online", "count": count})
        for p in peers:
            if mono - p.last_seen > cfg.idle_timeout_seconds:
                await self.close(p, 4002, "Mất kết nối quá lâu.")
        await self.flush_positions()

    async def flush_positions(self, force: bool = False) -> None:
        interval = get_game_data().realtime.websocket.db_flush_seconds
        now = time.monotonic()
        if not force and now - self._last_flush < interval:
            return
        self._last_flush = now
        dirty = [p for p in self.peers.values() if p.db_dirty]
        await self._flush(dirty)

    async def _flush(self, peers: list[Peer]) -> None:
        rows = []
        for p in peers:
            pos = (p.x, p.y) if p.scene == "island" else p.island_pos
            if pos and p.db_dirty:
                rows.append((p.character_id, round(pos[0], 2), round(pos[1], 2), p.last_move_wall))
                p.db_dirty = False
        if rows:
            try:
                await asyncio.to_thread(self._write_positions, rows)
            except Exception:
                logger.exception("Không ghi được vị trí xuống database")

    def _write_positions(self, rows: list[tuple[int, float, float, datetime]]) -> None:
        with self.session_factory() as db:
            for cid, x, y, at in rows:
                # Chỉ ghi nếu không có vị trí mới hơn từ REST (vd. vừa đi thuyền sang bản đồ khác)
                db.execute(update(Character).where(Character.id == cid, Character.pos_updated_at <= at)
                           .values(pos_x=x, pos_y=y, pos_updated_at=at))
            db.commit()


hub = Hub()


def load_peer_state(db: Session, user_id: int, token_version: int = 0) -> dict[str, Any] | None:
    """Đọc nhân vật để tạo Peer (chạy trong thread). Token đã bị thu hồi (sai version) → None."""
    from sqlalchemy import select

    from app.models import User

    user = db.get(User, user_id)
    if user is None or not user.is_active or user.token_version != token_version:
        return None
    c = db.scalar(select(Character).where(Character.user_id == user_id))
    if c is None:
        return None
    age = max(0.0, (clock.utcnow() - c.pos_updated_at).total_seconds())
    data = get_game_data()
    world = data.map(c.map_id)
    if world is None or not world.is_walkable(c.pos_x, c.pos_y):
        # Vị trí hỏng (bản đồ vừa đổi): về trước cửa nhà trên đảo riêng, giống character_service.get_character
        c.map_id, c.pos_x, c.pos_y, c.pos_updated_at = "home", data.home.spawn.x, data.home.spawn.y, clock.utcnow()
        db.commit()
    return {"character_id": c.id, "name": c.name, "hair": c.hair_color, "shirt": c.shirt_color,
            "gender": c.gender, "body_type": c.body_type, "hair_style": c.hair_style, "outfit": c.outfit,
            "look": c.look or {}, "level": c.level,
            "map_id": c.map_id, "x": c.pos_x, "y": c.pos_y, "age": age, "last_move_wall": c.pos_updated_at or clock.utcnow() - timedelta(seconds=age)}
