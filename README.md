# Đảo Kẹo Bông 🍬🏝️

Game mô phỏng đời sống chạy trên trình duyệt: thế giới đảo dễ thương, câu cá, làm nông, xây nhà, kiếm tiền.

- **Backend:** Python 3.11+, FastAPI, SQLAlchemy 2.0, Alembic, Pydantic, JWT + bcrypt. SQLite khi dev, PostgreSQL qua biến môi trường.
- **Frontend:** Phaser 3.80.1 (từ cdnjs), JavaScript module, được FastAPI phục vụ như file tĩnh — **một lệnh chạy cả game lẫn server**.
- Không có file ảnh/âm thanh ngoài: đồ họa vẽ bằng Canvas, âm thanh bằng Web Audio API.

## Chạy nhanh (Windows / macOS / Linux)

```bash
cd backend
python -m venv .venv
# Windows:  .venv\Scripts\activate      macOS/Linux:  source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

Mở http://localhost:8000. Database SQLite (`backend/game.db`) và migration được tạo tự động khi khởi động (`AUTO_MIGRATE=true`).

Tài liệu API tương tác: http://localhost:8000/docs (bấm **Authorize**, dán `access_token` nhận được khi đăng nhập).

### Cấu hình

Sao chép `.env.example` thành `.env` (ở thư mục gốc hoặc `backend/`) và chỉnh. Quan trọng nhất:

| Biến | Ý nghĩa |
|---|---|
| `SECRET_KEY` | Khóa ký JWT. **Bắt buộc đổi** khi `ENVIRONMENT=production`. |
| `DATABASE_URL` | Mặc định SQLite. PostgreSQL: `postgresql+psycopg://user:pass@host:5432/db` |
| `AUTO_MIGRATE` | `true` = tự `alembic upgrade head` khi khởi động. |

### Chạy bằng Docker (kèm PostgreSQL)

```bash
docker compose up --build
```

### Migration thủ công

```bash
cd backend
alembic upgrade head                     # cập nhật schema
alembic revision --autogenerate -m "..." # tạo migration mới sau khi sửa model
alembic check                            # kiểm tra model và migration có khớp không
```

## Chạy test

```bash
cd backend
pytest -q
```

Test giao diện trang trí nhà (Playwright, dùng Chrome/Edge có sẵn, database tạm; ảnh chụp ở `backend/e2e/screenshots/`):

```bash
cd backend
pip install -r requirements-e2e.txt
pytest e2e -q
```

## Cấu trúc thư mục

```
backend/app/
  main.py            khởi động FastAPI, xử lý lỗi, rate limit toàn cục, phục vụ frontend
  config.py          cấu hình từ biến môi trường
  database.py        engine + session
  models/            User, Character
  schemas/           Pydantic request/response
  routers/           /auth, /characters, /game-data, /health (+ deps.py: xác thực, rate limit)
  services/          nghiệp vụ: auth, nhân vật, chống gian lận vị trí, nạp data/, rate limiter
  websocket/         (giai đoạn nhiều người chơi)
backend/alembic/     migration
backend/tests/       pytest
frontend/
  index.html
  src/api/           gọi API, quản lý token
  src/scenes/        Boot, Login, CreateCharacter, World
  src/systems/       vẽ chibi, vẽ đảo, va chạm, input + joystick, tự lưu, kết nối, âm thanh
  src/ui/            HUD, form, toast, banner, CSS pastel
data/                số liệu cân bằng (JSON)
  world.json         bản đồ đảo dạng lưới ký tự + khu vực + nhà
  character.json     bảng màu, luật đặt tên, chỉ số khởi đầu, quà khởi đầu
  actions.json       tốc độ, cooldown, rate limit, tham số chống gian lận
  leveling.json      đường cong exp nhân vật
  skills.json        kỹ năng (Câu cá, Trồng cây & hoa): lợi ích theo cấp + đường cong exp
  environment.json   độ dài ngày, múi giờ, các pha ngày/đêm, 4 mùa và thời tiết theo mùa
  climate.json       nhiệt độ theo mùa/giờ/thời tiết, tốc độ ướt và khô (chỉ số trang phục nằm trong character.json)
  vitals.json        hồi thể lực, sức khỏe, giới hạn offline, ngất, chế độ thư giãn, câu nhắc
  stamina_costs.json thể lực tốn cho từng hành động
  illnesses.json     khả năng mắc bệnh, ủ bệnh, giai đoạn, biến chứng, đồ ấm giúp đỡ bệnh
  medicines.json     7 món ở Nhà Thuốc: trị bệnh nào, giãn cách liều, số liều mỗi ngày
  fish.json          cá (độ hiếm, điểm câu, độ sâu, giờ, mùa, thời tiết, mồi, cân nặng, giá), mồi, báu vật, độ tươi, minigame
  rods.json          6 bậc cần câu và phụ kiện (dây, phao, lưới, thùng đá)
  contests.json      giải câu cá hằng tuần
  crops.json         cây trồng (giá hạt, giá bán, thời gian lớn, giai đoạn), luật tưới/héo
  shops.json         cửa hàng NPC gắn với tòa nhà trong làng (kể cả Xưởng Mộc bán nội thất)
  house_templates.json 4 mẫu nhà: tầng, phòng, cửa, cầu thang, thiết bị cố định, giới hạn đồ, giá, cấp
  housing.json       luật nhà ở, bảng màu ngoại thất, sàn/giấy dán tường/ánh sáng, điểm độ đẹp
  furniture.json     60 món nội thất: danh mục, phong cách, độ hiếm, giá, kích thước, kiểu đặt
  realtime.json      WebSocket (tick, bán kính quan tâm, giới hạn gói), chat (từ cấm, tốc độ), bảng xếp hạng (cache)
  npcs.json          NPC: tên, màu, đường đi tuần, câu chào
  quests.json        nhiệm vụ hằng ngày theo NPC: sự kiện, bộ lọc, số lượng, phần thưởng, giờ reset
  achievements.json  thành tựu: bộ đếm, ngưỡng, phần thưởng
  profile.json       trang cá nhân: giới hạn chữ, số món khoe, màu thẻ, nền thẻ
deploy/              nginx.conf, dao-keo-bong.service (systemd) cho VPS
render.yaml          Blueprint triển khai lên Render (web + PostgreSQL)
```

## Nguyên tắc

1. **Server là nguồn sự thật.** Client chỉ gửi ý định (ví dụ "tôi đang đứng ở x,y"); server kiểm tra ô đi được, tốc độ tối đa, cooldown rồi mới lưu. Tiền/exp/cấp không bao giờ nhận từ client.
2. **Rate limit + cooldown phía server** cho mọi hành động (cấu hình trong `data/actions.json`).
3. **Số liệu nằm trong `data/`**, được validate bằng Pydantic khi khởi động — sai là server dừng với thông báo rõ ràng.

## API giai đoạn 1

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/v1/health` | Kiểm tra server |
| GET | `/api/v1/game-data` | Bản đồ, bảng màu, tốc độ… cho client |
| POST | `/api/v1/auth/register` | Đăng ký `{username, password}` → token |
| POST | `/api/v1/auth/login` | Đăng nhập → token (sai quá 5 lần/5 phút thì tài khoản bị khóa đăng nhập 5 phút) |
| POST | `/api/v1/auth/logout` | Đăng xuất **mọi thiết bị**: tăng `token_version` → mọi JWT cũ (kể cả WebSocket) bị từ chối |
| GET | `/api/v1/auth/me` | Thông tin tài khoản |
| POST | `/api/v1/characters` | Tạo nhân vật `{name, hair_color, shirt_color}` |
| GET | `/api/v1/characters/me` | Thông tin nhân vật |
| PUT | `/api/v1/characters/me/position` | Lưu vị trí `{x, y}` (server kiểm tra hợp lệ) |

Lỗi luôn có dạng `{ok: false, error_code, message, details}` với `message` tiếng Việt.

## API giai đoạn 3 (câu cá, làm nông, cửa hàng)

Mọi hành động gửi kèm `x, y` hiện tại; server kiểm tra vị trí bằng đúng luật di chuyển rồi mới kiểm tra khoảng cách tới mục tiêu.

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/v1/world/environment` | Giờ trong game, ngày/đêm, thời tiết, dự báo (giống nhau cho mọi người) |
| GET | `/api/v1/inventory` | Túi đồ + thông tin nhân vật |
| POST | `/api/v1/fishing/cast` | Quăng cần `{x, y, facing, power, bait, request_id}` → server tính điểm phao rơi. Xuống nước: trừ 1 mồi, 1 độ bền, trả `session_id`, thời gian chờ cá cắn, thông số minigame kèm `seed`. Rơi trên đất: `landed: false`, không mất gì. Gửi lại cùng `request_id` thì nhận lại lượt cũ, không trừ lần nữa |
| POST | `/api/v1/fishing/reel` | `{session_id, toggles: [tick...]}` → server **chạy lại minigame** từ seed để tự biết thắng/thua, rồi mới báo loài cá, cân nặng |
| GET | `/api/v1/fishing/collection` | Sổ sưu tầm cá |
| POST | `/api/v1/fishing/rods/buy` · `/rods/repair` | `{x, y, level}` — mua, sửa cần (đứng trước Tiệm Cá) |
| POST | `/api/v1/fishing/bait/free` | Nhận mồi miễn phí khi hết mồi và không đủ xu, mỗi ngày một lần |
| POST | `/api/v1/fishing/equip` | `{rod_level?, bait?}` — đổi cần, mồi đang dùng |
| GET | `/api/v1/farm` | Các ô ruộng (đã quyết toán tăng trưởng tới hiện tại) |
| POST | `/api/v1/farm/till` · `/plant` · `/water` · `/harvest` | `{x, y, tile_x, tile_y[, crop_id]}` |
| POST | `/api/v1/shop/buy` · `/shop/sell` | `{x, y, shop_id, item_code, quantity}` |
| POST | `/api/v1/shop/sell-many` | Bán nhiều loại một lần `{x, y, shop_id, items: {mã: số lượng}}` |

### Quy tắc chính

- **Câu cá:** server hẹn giờ cá cắn (ngẫu nhiên theo cần câu) và cấp một `seed`. Minigame là mô phỏng **tất định**: bước cố định 60Hz, bộ sinh số mulberry32, viết giống hệt nhau ở `services/fishing_sim.py` và `systems/fishingSim.js`. Client chỉ gửi các tick bấm/thả. Server chạy lại đúng ván đó để quyết thắng/thua, và từ chối nếu kết quả cần nhiều thời gian chơi hơn thời gian thực đã trôi qua. Luật "dây chùng": không giữ liên tục quá `slack_seconds` (và trước lần giật cần đầu tiên) thì không tính tiến độ, nên ngồi im không thắng được. Server cũng từ chối nếu kéo trước lúc cá cắn, sớm hơn `min_reel_seconds` hoặc trễ hơn `max_reel_seconds`. Loài cá, kích thước, cân nặng do server quay **ngay lúc quăng cần** và giữ trong `fishing_sessions.plan`, không gửi cho client (xem Giai đoạn 8B).
- **Cần và mồi:** mỗi cần có tầm quăng, độ bền; mỗi mồi làm cá cắn nhanh hơn, tăng tỉ lệ cá hiếm. Mồi là vật phẩm trong túi (`bait_<id>`), cần đã mua nằm ở bảng `character_rods`, `characters.rod_level` là cần đang cầm. Giữ nút để lấy lực: quăng quá 70% tầm thì dễ gặp cá hiếm hơn, đúng 90–100% thì cá cắn nhanh hơn 15%. Mọi con số ở `data/fish.json` (`baits`, `casting`, `free_help`) và `data/rods.json`.
- **Làm nông:** cây lớn theo thời gian thực (kể cả khi offline). Đất ẩm trong `wet_duration_minutes` sau khi tưới. Mưa tự tưới, và đất còn ẩm thêm chừng ấy sau khi tạnh. Đất khô thì cây lớn chậm (`dry_growth_rate`); khô liên tục quá `wither_after_minutes` thì cây héo. Cây đã chín thì không héo.
- **Vũng nước:** đọng dần khi mưa, khô dần sau khi tạnh (`environment.json → puddles`, phút thật). Server trả đợt mưa gần nhất ở `rain` của `/world/environment` nên ai vào sau cũng thấy giống nhau; `systems/puddles.js` chỉ vẽ, không ảnh hưởng luật chơi.
- **Ngày/đêm & thời tiết:** tính từ đồng hồ server. `day_length_minutes = 1440` nghĩa là trùng giờ thực Việt Nam; đặt nhỏ hơn (ví dụ 48) để ngày trôi nhanh khi thử nghiệm.

## API giai đoạn 4 (nhà ở & nội thất)

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/v1/houses/lots` | Các lô đất: đang bán hoặc nhà của ai, ngoại thất, vườn |
| POST | `/api/v1/houses/buy` | `{x, y, lot_index, template_id}` — đủ tiền, đủ cấp, lô trống, chưa quá số nhà |
| POST | `/api/v1/houses/me/upgrade` | `{x, y, template_id}` — giữ nội thất, đồ không vừa vào kho |
| GET | `/api/v1/houses/me` | Nhà của tôi + kho nội thất + các slot bố cục |
| PUT | `/api/v1/houses/me/interior` | Lưu **nhiều thao tác** `{ops:[place/move/store...], floor_style, wallpaper, lighting, lights_on}` trong một transaction |
| PUT | `/api/v1/houses/me/exterior` | Màu tường/mái, hàng rào, hộp thư, biển tên, đồ vườn |
| PUT | `/api/v1/houses/me/access` | `private` / `friends` / `public` |
| PUT · POST | `/api/v1/houses/me/layouts/{slot}` · `/load` | Lưu / dùng bố cục (slot 1–3) |
| POST | `/api/v1/furniture/buy` | Mua nội thất ở Xưởng Mộc → vào kho |
| GET | `/api/v1/houses/{id}` | Tham quan (kiểm tra quyền truy cập) |
| GET · POST | `/api/v1/houses/{id}/guestbook` | Sổ lưu bút; `DELETE /api/v1/guestbook/{entry_id}` (tác giả hoặc chủ nhà) |
| PUT · DELETE | `/api/v1/houses/{id}/like` | Thích / bỏ thích |
| GET · POST · DELETE | `/api/v1/friends`, `/friends/requests`, `/friends/requests/{id}/accept`, `/friends/{character_id}` | Bạn bè tối giản (cho quyền "chỉ bạn bè") |

### Luật đặt nội thất (server kiểm tra, client chỉ xem trước)

- Mỗi tầng một lưới ô, chia thành các phòng; `wall_rows` hàng ô ngay trên mỗi phòng là mặt tường của phòng đó; vườn có `garden_slots` ô.
- Lớp: `rug` (thảm, đồ khác đặt lên được) · `floor` · `top` (đồ để bàn, phải nằm trọn trên mặt bàn/kệ có `surface`) · `wall` (đồ treo tường) · `garden`.
- Không ra ngoài phòng, không trùng ô trong cùng lớp, không chắn ô cửa, không xoay đồ không xoay được, không vượt `furniture_limit`, phải thật sự có món đồ trong kho.
- Một lần "Lưu" = một transaction: mọi thao tác được áp vào bản nháp trong bộ nhớ và kiểm tra toàn bộ trước khi ghi; sai một thao tác thì không có gì thay đổi.
- Điểm độ đẹp = điểm độ hiếm (đồ trùng giảm dần) + đa dạng danh mục/phong cách + hài hòa phong cách + tùy biến sàn/tường/ngoại thất + vườn + hạng nhà (xem `housing.json → beauty`).

## Giai đoạn 5: realtime, nhiệm vụ, thành tựu, bảng xếp hạng

### Luật di chuyển phía server (REST + WebSocket)

`services/movement.check_step` kiểm tra ba điều:
1. Ô đích đi được, và không phải thân nhà đã mua.
2. Quãng đường thẳng ≤ tốc độ × thời gian (có trần `max_elapsed_seconds`).
3. **Tồn tại đường đi** 4 hướng qua các ô đi được, dài trong giới hạn cho phép. Tìm bằng BFS có cắt nhánh, nên không nhảy qua mặt hồ hay xuyên tường nhà được, còn đi vòng hợp lệ (kể cả giữa hai lần autosave REST) vẫn được chấp nhận.

### WebSocket `/ws`

1. Client mở `ws(s)://<host>/ws`, gửi gói đầu `{"type":"auth","token":"<JWT>"}` trong 5 giây (token không nằm trên URL để khỏi lọt vào log).
2. Server trả `welcome` (vị trí của mình, số người online, phòng chat + lịch sử).
3. Client → server: `move {x, y, f, a}` (tối đa `client_send_hz` lần/giây, chỉ khi có thay đổi), `chat {text}`, `scene {scene: "island" | "house:<id>"}`, `ping`.
4. Server → client: `snapshot {t, players[], gone[]}` mỗi tick (chỉ người **cùng cảnh, trong bán kính quan tâm**, chỉ người có thay đổi), `chat`, `room`, `correct {x, y, reason}` (bị kéo về khi đi sai), `online`, `notify`, `error`.

Chống gian lận và tối ưu:
- Mỗi gói `move` được kiểm tra bằng **cùng luật** với REST (`services/movement.check_step`): ô đi được, quãng đường ≤ tốc độ × thời gian (có trần).
- Gói đến quá dày bị bỏ qua. Vi phạm dồn dập (`violation_kick_threshold` trong cửa sổ thời gian) thì bị ngắt kết nối.
- Mỗi kết nối bị giới hạn kích thước gói và số gói/giây; mỗi IP tối đa `max_connections_per_ip` kết nối. Origin lạ bị chặn. Token đã thu hồi bị từ chối, và đăng xuất ngắt luôn kết nối đang mở.
- Vị trí ghi xuống DB mỗi `db_flush_seconds` và khi ngắt. API REST dùng vị trí "sống" từ hub nên không lệch.
- Client vẽ người chơi khác **trễ ~120ms và nội suy** giữa các snapshot nên chuyển động mượt. Rớt mạng thì tự kết nối lại theo backoff 1–10 giây.
- Chat theo khu vực (hoặc theo căn nhà): chuẩn hóa Unicode, bỏ ký tự điều khiển, lọc từ cấm theo từ/cụm từ, giới hạn tốc độ bằng token bucket. Chat chỉ được tính vào nhiệm vụ/thành tựu tối đa một lần mỗi `count_every_seconds`; "thăm nhà" chỉ tính một lần mỗi nhà mỗi ngày.

### REST

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/v1/quests` | Nhiệm vụ hôm nay (tự giao bộ mới khi qua ngày) + giờ reset |
| POST | `/api/v1/quests/{id}/accept` · `/claim` | Nhận việc / nhận thưởng — phải đứng gần NPC (server tự tính vị trí NPC) |
| GET | `/api/v1/achievements` | Thành tựu + tiến độ |
| GET | `/api/v1/leaderboards/{coins\|level\|fishing\|farming\|beauty}` | Top N (cache trong bộ nhớ) + hạng của bạn |
| GET | `/api/v1/online` | Danh sách người đang online (cache ngắn) |
| GET · PUT | `/api/v1/profiles/me` | Trang cá nhân của mình; sửa `{status, bio, theme, pattern, showcase, hidden}` |
| GET | `/api/v1/profiles/{character_id}` | Trang người khác, chỉ phần công khai (gọi với id của mình để xem thử) |

- **Nhiệm vụ hằng ngày:** mỗi NPC giao `per_npc_per_day` việc. Chọn tất định theo (ngày, nhân vật) nên tải lại không đổi. Ngày tính theo giờ địa phương của đảo (UTC+7) từ `reset_hour`. Việc ngày cũ tự hết hạn.
- **Bộ đếm & thành tựu:** mọi hoạt động (câu cá, gieo/thu hoạch, bán hàng, mua nội thất, mua nhà, thăm nhà, chat) ghi vào bảng `quest_progress`. Đạt ngưỡng thì tự mở khóa (`achievements`, mỗi thành tựu một lần) và nhận thưởng.
- **Trang cá nhân:** bảng `character_profiles` chỉ lưu phần người chơi tự viết và trang trí; thống kê, kỹ năng, thành tựu đọc từ bảng gốc. Người khác không nhận được tên đăng nhập, xu, sức khỏe, vị trí; phần bị ẩn (`stats`, `skills`, `achievements`) trả về `null`.
- **NPC đi tuần:** vị trí là hàm của thời gian thực (`npc_service.npc_position` = `npcs.js`), nên server kiểm tra được bạn có thật sự đứng cạnh NPC không.

## Nhà chia phòng

- **Mẫu nhà** nằm trong `data/house_templates.json`. `rect` của phòng là `[x, y, rộng, cao]` tính theo ô 32px. Tường suy ra từ các hình chữ nhật phòng; cặp phòng trong `open` thông nhau, không có tường. Sai mặt bằng (phòng đè nhau, cửa không nối hai phòng, lối đi bị chặn) thì server báo lỗi lúc khởi động.
- **Luật phòng:** món có `rooms` chỉ đặt đúng loại phòng; ban công chỉ nhận món có `outdoor`. Thiết bị cố định không dời, cất hay bán được, chỉ đổi kiểu.
- **Thiết bị:** vòi sen/bồn tắm làm khô và ấm người (chờ 10 phút), bếp hâm món ăn ấm có trong túi (3 phút), giường cộng thêm thể lực (10 phút). Thời gian chờ lưu ở server.
- **Ban công** là ngoài trời: mưa thì ướt.
- **Chuyển nhà cũ:** chạy một lần lúc khởi động server, sau migration 0017; mỗi nhà một transaction, đếm đủ đồ mới lưu, món không vừa thì vào kho.

| Method | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET | `/api/v1/houses/templates` | Danh sách mẫu nhà |
| GET | `/api/v1/houses/me/upgrade-preview?template_id=` | Món nào về phòng nào, món nào vào kho; chưa đổi gì |
| POST | `/api/v1/houses/me/floor` | Đổi tầng bằng cầu thang |
| POST | `/api/v1/houses/me/fixtures/{id}/use` | Dùng thiết bị |

## Giai đoạn 6A: sức khỏe, thời tiết và nhà thuốc

- **Server giữ mọi chỉ số** (bảng `character_vitals`, `status_effects`, migration 0013): thể lực, sức khỏe, thân nhiệt (35–39°C), độ ướt. Client không gửi chỉ số nào. Server tính tiếp từ lần cập nhật trước mỗi khi có yêu cầu và đẩy gói `vitals` qua WebSocket khoảng 10 giây một lần.
- **Thời tiết:** 4 mùa (mỗi mùa 7 ngày trong game), 16 kiểu thời tiết (sương mù, giông bão, cầu vồng, mưa hoa, bão tuyết...). Mưa, tuyết làm ướt; đứng dưới hiên hoặc vào nhà thì khô. Trang phục có độ giữ ấm, chống nước, thoáng.
- **Bệnh:** cảm lạnh → sốt → viêm phổi nếu để lâu. Bệnh ủ vài phút trước khi phát, nghỉ ấm kịp thì không ốm.
- **Chữa:** Dược Sĩ An ở Nhà Thuốc khám và gợi ý thuốc. Sai bệnh, uống quá sớm hoặc quá liều thì server từ chối và không trừ thuốc. Nằm giường, đồ ăn ấm, tắm nóng cũng giúp đỡ bệnh.
- **Không phạt nặng:** offline chỉ tính bệnh tối đa 30 phút và sức khỏe không xuống dưới 20. Ngất thì được đưa về chỗ an toàn, phí tối đa 30 xu. Chế độ thư giãn (Cài đặt): ít ốm, không ngất, không bị chậm.

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/v1/characters/me/vitals` | Chỉ số hiện tại |
| PUT | `/api/v1/characters/me/vitals/settings` | Bật/tắt chế độ thư giãn |
| POST | `/api/v1/characters/me/rest` | Ngồi `sit`, ngủ `sleep` (phải ở trong nhà có đặt giường), đứng dậy `idle` |
| POST | `/api/v1/characters/me/examine` | Khám bệnh ở Nhà Thuốc |
| POST | `/api/v1/characters/me/medicine` | Dùng thuốc trong túi |

`chop` và `mine` mới có số liệu, game chưa có tính năng chặt cây / đào mỏ. Biểu cảm ho, sốt, lạnh, mệt và clip ho, run, mệt vẽ bằng code trong `pixelChibi.js` (`MOODS`), không cần file PNG.

## Giai đoạn 6B: tủ đồ, khung cửa hàng và giỏ mua sắm

- **Tủ đồ** tách khỏi túi đồ. Mã món mặc là `<chỗ mặc>:<id>` (`hair_style`, `outfit`, `bottom`, `shoes`, `headwear`, `accessory`). Trong `data/character.json`: `starter` = ai cũng có sẵn (chỉ còn `none`; mọi món khác và mọi màu tóc đều phải mua), `one_piece` = chiếm cả áo và quần, `seasons` = mùa hợp mặc. Server chỉ cho mặc đồ đã có.
- **Thay đồ chỉ ở nhà** (đảo của mình hoặc trong nhà mình): chạm món trong Túi đồ → Quần áo, hoặc mở tủ quần áo trong nhà (`interact: "wardrobe"`). **Tóc chỉ đổi ở Kéo Vàng Salon**: kiểu mới mất xu, kiểu và màu đã có thì đổi miễn phí ở tab "Tóc của tôi" (`POST /api/v1/shops/salon/hair`). Khuôn mặt, mắt và màu áo chọn lúc tạo nhân vật.
- Nhân vật mới được tặng bộ chọn lúc tạo. Nhân vật cũ giữ bộ đang mặc, kiểu và màu tóc đang dùng và các bộ đã lưu (migration `0014`, `0018`).
- **Cửa hàng** khai báo trong `data/shops.json`: `categories`, `catalog` (`price`, `daily_stock`), `discounts` theo mùa, `fitting_room`. Tồn kho dùng chung cả server, đầy lại mỗi ngày trong game. Thêm tiệm mới chỉ cần thêm dữ liệu (và một căn nhà trong `world.json`).
- **Giỏ** là phiên trên server: giá chốt lúc bỏ vào giỏ, hạn 15 phút, tối đa 30 món. Thanh toán trừ xu, trừ kho và giao hàng trong một transaction. Rời tiệm hoặc tải lại trang thì giỏ bị hủy.
- **Vật cầm tay** (`basket`, `bag_small`, `bag_large`) vẽ trong `pixelChibi.js` → `HELD`, gắn vào tay phải (`armR`); ngưỡng số món ở `shops.json` → `basket.carry`.

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/v1/shops/{id}` | Kệ hàng: giá hôm nay, tồn kho, giỏ hiện tại |
| PUT | `/api/v1/shops/{id}/basket` | Đặt số lượng một món `{x, y, item_code, quantity}` (0 = bỏ ra) |
| DELETE | `/api/v1/shops/basket` | Hủy giỏ |
| POST | `/api/v1/shops/{id}/checkout` | Thanh toán `{x, y}` |
| POST | `/api/v1/shops/{id}/try-on` | Thử đồ `{x, y, item_codes}`, không trừ xu |
| GET | `/api/v1/wardrobe` | Đồ đã có, đồ đang mặc, chỉ số, bộ đã lưu |
| POST | `/api/v1/wardrobe/wear` | Mặc đồ `{item_codes}` |
| PUT / DELETE | `/api/v1/wardrobe/presets/{slot}` | Lưu bộ đang mặc `{name}` / xóa (6 ô) |
| POST | `/api/v1/wardrobe/presets/{slot}/wear` | Mặc bộ đã lưu |

## Giai đoạn 6C: khối lượng mang theo và kho đồ ở nhà

- **Khối lượng** của từng món, cỡ balo, mức nặng và phí giao nằm trong `data/items.json`. Mỗi ô chứa tối đa 50 món cùng loại. Từ 70% sức chứa: đi chậm còn 0,75, tốn thể lực gấp 1,5 (chế độ thư giãn thì không chậm). Đầy thì không nhận thêm (`BAG_FULL`).
- **Tủ kho** là nội thất có `storage` (`data/furniture.json`, mua ở Xưởng Mộc). Nhà lớn hơn thì chứa nhiều hơn (`storage_mult` trong `data/housing.json`). Tủ còn đồ thì không dọn đi được. Chỉ chủ nhà, khi đang ở trong nhà, mới chuyển được đồ.
- **Gửi về nhà**: phí 10 xu + 2 xu/kg. Kho không đủ chỗ thì cả đơn bị hủy, xu và giỏ còn nguyên.
- **Dáng đi nặng**: `chibi.js` → `walkPose`. Migration: `0015`.

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/v1/storage` | Các ngăn kho của mình |
| POST | `/api/v1/storage/{id}/transfer` | Chuyển đồ `{direction: store/take, item_code, quantity}` |
| POST | `/api/v1/storage/{id}/store-all` | Cất tất cả |
| POST | `/api/v1/inventory/bag/upgrade` | Đổi balo lớn hơn ở Tạp Hóa Làng `{x, y}` |
| POST | `/api/v1/shops/{id}/checkout`, `/api/v1/shop/buy` | Thêm `deliver: true` để gửi về nhà |

## Giai đoạn 7: Thành phố Mây Xanh và tiệm thời trang

- **Đi lại**: mua vé xe buýt hoặc tàu ở Trạm Xe Làng (Sảnh) và Ga Mây Xanh. Giá, thời gian đi, hạn vé nằm trong `data/travel.json`. Vé lưu ở `travel_tickets` (migration `0016`), tiền vé ghi vào `currency_transactions` (`travel_ticket`). Đang ở thành phố mà không đủ tiền thì xe buýt về làng miễn phí.
- **Bản đồ**: `data/city.json` (`map_id = city`). Cả thành phố là một phòng `thanh_pho`: mọi người thấy nhau và chat chung. Thời tiết, mùa chung với 6A; nhiệt độ lệch theo `data/climate.json → zone_offset`.
- **Tiệm** (`data/shops.json`): `seasonal` lọc hàng theo mùa, `daily_items` là số món luân phiên mỗi ngày, `salon` thì thanh toán xong là đổi tóc luôn. Giá và tồn kho do server tính.
- **Quần áo**: `data/clothing.json`. Thêm món = thêm một dòng JSON + thả PNG vào `frontend/assets/clothing/`; quy cách ảnh ở [ASSET_SPEC.md](ASSET_SPEC.md).
- **Màu nhuộm**: `data/character.json → hair_dyes`, chỉ dùng được khi đã mua ở salon. 10 màu cơ bản vẫn miễn phí.

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/v1/transport` | Trạm, tuyến, giá và vé còn hạn của mình |
| POST | `/api/v1/transport/tickets` | Mua vé `{x, y, line: bus/train}` |
| POST | `/api/v1/transport/ride` | Lên xe `{x, y, ticket_id}` |
| GET | `/api/v1/shops` | Danh sách tiệm, số món hôm nay, giảm giá theo mùa |
| GET / PUT / POST | `/api/v1/shops/{id}`, `/basket`, `/try-on`, `/checkout` | API giỏ hàng của 6B, dùng cho cả salon |

## Giai đoạn 8: Thành phố Mây Xanh mở rộng và việc làm

- **Bản đồ**: `data/city.json` rộng 80×60, mở về phía đông và nam nên cửa hàng cũ giữ nguyên tọa độ. Đường phố (`roads`), 15 nhà cao tầng (`towers`), quầy ăn (`stalls`),
  dây đèn lồng (`lanterns`) và màn hình quảng cáo (`ad_screen`) đều nằm trong file này. Nhân vật đứng sau nhà thì nhà mờ đi.
- **Xe và người đi đường**: `data/city_life.json`. Vị trí tính từ giờ server nên máy nào cũng thấy gần giống nhau, không gửi qua mạng và không chặn nhân vật.
  Xe dừng đèn đỏ và nhường người. Giờ bật đèn cửa sổ (`windows`) và giờ bắn pháo hoa ở Tháp Mây (`tower.fireworks`) cũng ở đây.
- **Việc làm**: `data/jobs.json`. Giao hàng ở Bưu Cục Mây, pha trà sữa ở Tiệm Trà Mây, mỗi việc 5 lượt một ngày. Server giao việc, tính giờ, chấm và trả lương
  (`jobs_service.py`, bảng `job_shifts` và `job_progress`, migration `0022`). Nhận việc là tính một lượt, kể cả khi trễ giờ. Lên bậc thì được tặng đồng phục
  (món trong `clothing.json` không có `shop`). `tests/test_jobs.py` giữ cho thu nhập mỗi giờ không vượt câu cá; đổi lương thì chạy lại file này.
- **Tháp Mây**: thang máy lên sân thượng ngắm toàn cảnh và bắn pháo hoa (`TowerScene.js`).

## Giai đoạn 8A: Đầm Sương Lam và ra khơi

- **Bản đồ** nằm trong `data/zone_maps.json` (đầm, cảng, bốn vùng biển), dựng bằng `python tools/make_zone_maps.py` hoặc sửa tay. Mỗi vùng biển là một bản đồ, nên luật di chuyển, WebSocket và lưu vị trí dùng chung với các khu cũ.
- **`data/zones.json`**: khu vực (điều kiện mở, thời lượng, thể lực, giờ có sương) và `fishing_spots` (đàn cá: cắn nhanh, dễ gặp cá hiếm, vơi rồi đầy lại).
- **`data/sea.json`**: thuyền, thùng đá, trạng thái biển theo từng kiểu thời tiết, say sóng.
- **Vé**: `data/travel.json → lines[].between` nối hai trạm bất kỳ. Trạm nào cũng phải có tuyến về Sảnh.
- **Nước nông** (ô `s`, `l`) lội được: `speed` đi chậm, `soak` ướt thêm mỗi phút. Nước sâu, lau sậy, bến thuyền không vào được.
- **Ra khơi**: server kiểm tra giấy phép, cấp câu cá, cần, thuyền, thời tiết, khối lượng, thể lực, xu. Phải thả neo mới câu được. Cá vào thùng đá trước, hết chỗ mới vào túi.
- **Bão**: không cho đi nếu đang bão hoặc bão tới trong 3 phút. Đang ở biển thì có 90 giây để quay về, quá hạn thuyền được kéo về cảng. Hết giờ, ngất hay thoát game cũng về cảng, **không mất đồ**.
- **Say sóng**: tăng theo sóng và loại thuyền; từ 60 điểm thì mất thể lực dần. Viên chống say sóng bán ở mọi nhà thuốc.

| Phương thức | Đường dẫn | Mô tả |
|---|---|---|
| GET | `/api/v1/zones` | Mọi khu câu cá: đã mở chưa, sương mù, đàn cá từng điểm câu |
| GET | `/api/v1/sea/weather` | Dự báo sóng gió |
| GET | `/api/v1/sea` | Quầy ở bến: dự báo, vùng, thuyền, cá chờ nhận, chuyến đang đi |
| POST | `/api/v1/sea/zones/{id}/unlock` | Mua giấy phép vùng biển |
| POST | `/api/v1/sea/boats/{id}/buy` | Mua thuyền |
| POST | `/api/v1/sea/trips` | Thuê (hoặc dùng thuyền của mình) và ra khơi: `zone`, `boat`, `ice_box` |
| GET | `/api/v1/sea/trip` | Chuyến đang đi: giờ còn lại, sóng, lúc bão tới, thùng đá |
| POST | `/api/v1/sea/trip/anchor` · `/return` | Thả/kéo neo · quay về bến |
| POST | `/api/v1/sea/hold/claim` | Nhận cá chuyến vừa về: `sell`, `bag` hoặc `home` |

WebSocket: gói `snapshot` có thêm `b` (loại thuyền, chỉ ở biển); `trip_ended` báo chuyến đi bị khép lại.

## Giai đoạn 8B: Loài cá, đồ câu, độ tươi và giải đấu

- **Loài cá** (`data/fish.json → fish`): 64 loài, có `depth` (độ sâu), `seasons`, `baits` (mồi ưa thích), `difficulty`, `kg`, `needs_fog`. Trọng số = độ hiếm × cần × mồi × đúng mồi × mùa × thời tiết × đàn cá × bảo hiểm xui (`config.pity`, tối đa ×2), lọc theo điểm câu, giờ và độ sâu cần với tới. Không có loài nào với tới thì báo `NO_FISH_HERE`, không trừ mồi.
- **Khu trong sổ** là `areas`. Đủ bộ một khu thì ghi thống kê `set_<khu>` để mở thành tựu.
- **Báu vật** (`treasures`): rương xu, chai thư, san hô, ngọc trai, đồ cổ. Túi đầy thì vào hộp quà, không mất.
- **Cần** (`data/rods.json → rods`): `water`, `pull_kg`, `sensitivity`, `max_depth`, `reel_speed`. Cần cấp 6 chỉ chế tạo (`craft`). **Phụ kiện** (`tackle`): dây, phao, lưới, thùng đá; món tốt nhất mỗi loại tự được dùng.
- **Căng dây** (`fish.json → tension`): cá nặng hơn 45% sức cần thì có pha vùng. Giữ lúc cá vùng là dây căng, đầy thì đứt (`snapped`). Không đứt dây nếu đồ đủ khỏe.
- **Độ tươi** (`freshness`): cá trong túi ươn sau 120 phút, thùng đá chậm hơn nhiều. Giá = giá gốc × cỡ (0,8–1,4) × độ tươi (0,8–1,2) × hệ số tiệm. Mỗi con là một dòng `fish_catches`; bán thì lấy con kém tươi trước. Cá cất tủ ở nhà được giữ ở mức "Còn tươi".
- **Cân nặng thật** tính vào túi; cá từ 3 kg xếp 10 con một ô, từ 7 kg xếp 4 (`items.json → big_fish_stacks`).
- **Tiệm** (`data/shops.json`): `sells_rods` mở bảng đồ câu; `buy_mult` giá thu mua theo nước ngọt/mặn; `price_swing` giá lên xuống theo ngày; `daily_items` + `rotating` hàng đổi mỗi ngày; `wanted` món nhà hàng cần hôm nay.
- **Giải tuần** (`data/contests.json`): ghi danh 50 xu, tính con nặng nhất câu được sau khi ghi danh. Tuần mới thì tự chốt, quà vào hộp quà.
- Migration `0027`: `fish_catches`, `character_tackle`, `fishing_records`, `weekly_contests`, `contest_entries`. Mồi vẫn là `bait_*` trong `inventory_items`, độ bền cần vẫn ở `character_rods`.

| Phương thức | Đường dẫn | Mô tả |
|---|---|---|
| GET | `/api/v1/shops/{id}/shelf` | Hàng bày, giá, số còn lại hôm nay; hệ số thu mua từng loại đang có; món nhà hàng cần |
| POST | `/api/v1/fishing/rods/craft` | `{x, y, level}` chế cần huyền thoại |
| POST | `/api/v1/fishing/tackle/buy` | `{x, y, tackle}` mua dây, phao, lưới, thùng đá |
| GET | `/api/v1/fishing/contest` | Giải tuần: bảng xếp hạng, giải thưởng, kết quả tuần trước |
| POST | `/api/v1/fishing/contest/join` | Ghi danh |

Thêm một loài cá: thêm một dòng vào `fish.json → fish`. Chưa có hình riêng trong `itemArt.js` thì game dùng dáng cá thường với màu của loài. `tests/test_angling.py` có bài giữ thu nhập câu cá không vọt quá làm ruộng; đổi giá thì chạy lại file này.

## Dịch chuyển nhanh

- Nút cổng xoáy (phím **T**) có ở mọi màn hình: về nhà, Sảnh Chính (miễn phí) Thành phố Mây Xanh (40 xu), Cảng Hải Đăng (45 xu) hoặc Đầm Sương Lam (50 xu). Luôn tới khu trung tâm, là `center` trong
  `home_island.json`, `world.json`, `city.json`. Giá, thời gian hồi và độ tản khi nhiều người tới cùng lúc ở `data/travel.json` → `teleport`.
- `GET /api/v1/teleport` trả ba nơi đến kèm giá, thời tiết, số người. `POST /api/v1/teleport {to}` chỉ nhận nơi đến; server tự chọn chỗ đứng, trừ xu, đổi chỗ và ghi
  giờ hồi trong một giao dịch (`teleport_service.py`, cột `characters.teleported_at`, migration `0023`).
- Đang giao hàng thì phải giao xong hoặc hủy việc: `POST /api/v1/jobs/shifts/{id}/cancel` (không có lương, vẫn tính một lượt).
- Gói vị trí gửi từ trước khi dịch chuyển mà tới trễ thì bị bỏ: WebSocket so số `w`, REST so `teleport_ready_at` (lỗi `STALE_POSITION`).
- Hiệu ứng: `systems/warpFx.js`; luồng đi và xử lý mất mạng: `systems/teleport.js`; nút và bảng: `ui/teleportPanel.js`.

## Ba loại kinh nghiệm

- **Tổng** ⭐ (cấp nhân vật, `data/leveling.json`), **Câu cá** 🎣 và **Trồng cây & hoa** 🌱 (mã `farming`, `data/skills.json`). Câu được cá cộng Tổng + Câu cá;
  thu hoạch cộng Tổng + Trồng cây & hoa. Tên, màu, biểu tượng dùng chung cho HUD, Túi đồ → Cấp độ, trang cá nhân và bảng xếp hạng.
- **Lợi ích theo cấp** (`perks`): mỗi dòng `[cấp, mức giảm]` là một mốc, cấp ở giữa tính tăng đều. Mọi nơi đều lấy qua `progression.benefits()`.
  Cấp Tổng 1 chưa được gì, từ cấp 2 mỗi cấp bớt 1% thể lực đi bộ, tối đa 20% ở cấp 21.
- `vitals.work` gửi kèm thể lực và số giây của từng thao tác. Server chờ và client chạy hoạt ảnh theo cùng số này (`stamina_costs.json` nối thao tác với kỹ năng và thời gian chờ).
- Cá cắn: cần × mồi × quăng hoàn hảo × cấp câu cá, chốt lúc quăng, không dưới `fish.json → casting.min_bite_seconds`. Thể lực lưu số thực nên giữ được phần lẻ.

## Bảo mật đã áp dụng

- **Mật khẩu:** bcrypt; tài khoản mới tối thiểu 8 ký tự.
- **Chống dò mật khẩu:** rate limit theo IP, cộng thêm khóa tạm theo tài khoản (`actions.json → login_protection`).
- **JWT:** có `ver` (token_version); `/auth/logout` thu hồi mọi phiên. Server từ chối khởi động nếu dùng `SECRET_KEY` mặc định ngoài môi trường dev/test, hoặc secret production ngắn hơn 32 ký tự.
- **Sau reverse proxy:** IP thật lấy từ phần tử **cuối** của `X-Forwarded-For` (do proxy tin cậy thêm vào), chỉ khi bật `TRUST_PROXY_HEADERS`. Phần tử đầu do client tự khai nên không dùng.
- **Dữ liệu người dùng** (chat, lưu bút, tên) luôn hiển thị bằng text node, không dùng `innerHTML`. `/docs` tự tắt khi production.
- **`/game-data`** có ETag và trả 304 khi không đổi. `/houses/lots` gom truy vấn (không N+1). Hub realtime dùng lưới không gian để tìm người chơi gần.

## Đồ họa pixel của thế giới

- Mọi hình đều vẽ bằng code, 1 điểm ảnh = 1 đơn vị bản đồ. Bộ công cụ chung: `frontend/src/systems/pixelKit.js`.
- `terrain.js`: mặt đất, biển, vách đá. `pixelProps.js`: cây, đá, núi, đồi, đồ ngoài phố. `houseArt.js`: nhà và cửa tiệm. `yardArt.js`: sân nhà. `roomArt.js`: sàn, giấy dán tường.
- `itemArt.js`: cá (mỗi loài một hình), nông sản, túi hạt, thuốc, cần câu, lưới 24×24. Cá mới chưa có hình riêng thì dùng dáng cá thường theo `color`.
- Ô bản đồ `n` là đồi (các ô liền nhau thành một quả đồi chữ nhật), `P` là cây dừa, `^` là núi; cả ba đều chắn đường.
- Bên trong cửa hàng ở Sảnh: `scenes/ShopScene.js` (đi lại, gặp chủ quán), `systems/shopRooms.js` (chủ quán, lời thoại, đồ bày của từng tiệm), `systems/shopArt.js` (quầy, kệ). Cảnh này chỉ có ở client; với server, nhân vật vẫn đứng trước cửa tiệm.

## Nhân vật pixel

- Vẽ hoàn toàn bằng code trên lưới 48×56 điểm ảnh (`frontend/src/systems/pixelChibi.js`), ghép lớp theo ảnh mẫu trong `model/`. Chỉ quần áo trong `data/clothing.json` có thể dùng lớp PNG (xem [ASSET_SPEC.md](ASSET_SPEC.md)).
- Lựa chọn nằm ở `data/character.json`: kiểu tóc, trang phục, màu, và `look_options` (khuôn mặt, màu mắt, quần/váy, giày, đội đầu, phụ kiện). Server chỉ nhận giá trị có trong file này, lưu ở cột `characters.look` (migration 0012).
- Thêm món mới: khai báo id trong `character.json` **và** vẽ id đó trong `pixelChibi.js` (bảng `HAIR`, `FACES`, `BOTTOMS`, `SHOES`, `drawTorso`, `drawHeadwear`…).
- Biểu cảm (nút 😊 hoặc phím **G**): khai báo ở `EMOTES` và thêm `e_<id>` vào `ANIMS` trong `websocket/hub.py`.

## Đảo riêng & Sảnh chính

- **Đảo riêng** (`data/home_island.json`, `map_id = home`): mỗi người chơi có một hòn đảo của riêng mình — căn nhà to được
  tặng sẵn (mẫu `housing.rules.starting_template`, mặc định *Nhà hai tầng*, bày sẵn nội thất cơ bản theo `housing.starting_furniture`), vườn rau (ô `F`), ao cá (`w`),
  biển (`~`) và bến thuyền. Người mới xuất hiện ngay trước cửa nhà. Không ai khác lên được đảo hay vào nhà.
- **Sảnh chính** (`data/world.json`, `map_id = hub`): một thị trấn nhỏ — Làng Bông Gòn ở giữa, Phố Kẹo Ngọt và Phố Mây Hồng với dãy cửa hàng vào được bên trong, đường lát đá (ô `r`), đèn đường sáng về đêm, ghế, bồn hoa (`world.props`), Công Viên Đồng Hoa; nơi gặp gỡ — chat, NPC nhiệm vụ, Tạp Hóa Làng / Tiệm Cá / Xưởng Mộc để
  **bán** nông sản, cá và **mua** hạt giống, quần áo, nội thất, nâng cần câu. Câu cá ở hồ và biển của Sảnh hoặc bờ biển đảo nhà; ao nhà chỉ để nuôi cá.
- **Đi thuyền:** đứng ở bến (trong `rules.dock_reach_px`) và bấm nút ⛵ → `POST /travel {x, y, to}`. Server kiểm tra vị trí như mọi hành động,
  đổi bản đồ, đặt nhân vật ở `arrival` của bản đồ đích và cập nhật luôn trạng thái realtime.
- **Ngắm đảo (chỉ xem):** ở Sảnh, đứng gần người khác (≤ `rules.view_reach_px`) sẽ có nút 🏝️ → `GET /islands/{character_id}` trả ảnh chụp
  ruộng + ngoại thất nhà (không có nội thất). Mỗi đảo được tính một lần/ngày cho nhiệm vụ "Ngắm đảo của một cư dân khác".
- **Server chặn đúng chỗ:** làm nông, nâng cấp/trang trí ngoài nhà chỉ trên đảo riêng; mua/bán, nội thất, nhận/trả nhiệm vụ chỉ ở Sảnh
  (lỗi `WRONG_MAP`). Realtime: người ở đảo riêng nằm trong "không gian" riêng, không ai thấy; chat chỉ có ở Sảnh.
- **Nâng cấp dữ liệu cũ (migration 0008):** mọi người chơi chuyển về trước cửa nhà trên đảo riêng; luống ruộng cũ được dời nguyên vẹn
  sang vườn rau của đảo (cùng hình khối, lệch −16, −15 ô); nhà cũ giữ nội thất và được nâng miễn phí lên mẫu tặng nếu nhỏ hơn.
  Không còn mua lô đất (`POST /houses/buy` trả `HOUSE_INCLUDED`, `/houses/lots` trả rỗng); chủ nhà chọn ai được vào (`PUT /houses/me/access`: `private`, `friends` mặc định, `public`).

## Quản trị (`/admin`)

**Tạo tài khoản admin** (chọn một cách):

```bash
# 1) Bằng lệnh — hỏi mật khẩu, không hiện khi gõ
cd backend
python -m app.cli create-admin admin
python -m app.cli promote ten_tai_khoan   # cấp quyền cho tài khoản có sẵn
python -m app.cli demote ten_tai_khoan    # gỡ quyền

# 2) Bằng biến môi trường (.env hoặc trên Render/VPS): tạo lúc khởi động nếu chưa có
ADMIN_USERNAME=admin
ADMIN_PASSWORD=mat-khau-dai-it-nhat-8-ky-tu
```

Tài khoản đã tồn tại thì khởi động lại chỉ đảm bảo còn quyền admin — **không** ghi đè mật khẩu.

**Dùng:** mở `http://localhost:8000/admin` và đăng nhập (admin cũng vào game bình thường, HUD có nút 🛡️ mở trang quản trị).
Trang có: thống kê (tài khoản, online, bị khóa, tổng xu…), tìm theo tên tài khoản / tên nhân vật / ID, lọc trạng thái, và với từng người:
khóa / mở khóa (kèm lý do, đá khỏi game ngay), đăng xuất mọi nơi, cấp / gỡ quyền admin, đặt lại mật khẩu, cộng / trừ xu (ghi sổ cái `admin_adjust`, không cho âm),
cộng / trừ kinh nghiệm hoặc đặt thẳng cấp của từng loại Tổng / Câu cá / Trồng cây & hoa (đủ EXP tự lên cấp, trừ thì không tụt cấp), tặng quà,
xóa vĩnh viễn (phải gõ đúng tên tài khoản). Mọi thao tác ghi vào bảng `admin_audit` (tab **Nhật ký**; không bao giờ ghi mật khẩu).
Admin không thể tự khóa / tự xóa / tự gỡ quyền của mình. API: `GET /admin/stats`, `GET /admin/users`, `GET /admin/users/{id}`,
`POST /admin/users/{id}/ban|logout|admin|password|coins|exp|level|gift|delete`, `POST /admin/gifts`, `GET|POST /admin/announcements`, `GET /admin/audit` (tiền tố `/api/v1`, chỉ tài khoản `is_admin`, rate limit `actions.json → rate_limits.admin`).

**Tặng quà** (tab 🎁, hoặc trong “Quản lý” của một người): xu, đồ trong túi, nội thất, quần áo, gửi cho một người, mọi người hoặc chỉ người đang online.
Quà nằm ở bảng `gifts` tới khi người chơi bấm nhận trong cửa sổ 📢 Thông báo; túi không đủ chỗ thì nhận phần vừa, phần còn lại được giữ. Xu ghi sổ cái `admin_gift`.

**Thông báo** (tab 📢): loại (thông báo / sự kiện / cập nhật), tiêu đề, nội dung, số ngày hiện, nơi hiện (bảng ở Sảnh, khung chat). Người đang online thấy ngay.
Trong game: bảng gỗ cạnh đài phun nước ở Sảnh, nút 📢 (phím N) có số tin chưa đọc + quà chưa nhận, và hai tin mới nhất trong khung chat. API người chơi: `GET /news`, `POST /news/gifts/{id}/claim`.

## Xác minh email

- **Đăng ký**: nhập email, nhận mã 6 số, nhập đúng thì tài khoản mới được tạo.
- **Đăng nhập**: máy lạ phải nhập mã. Máy đã nhập đúng được nhớ `TRUSTED_DEVICE_DAYS` ngày (30; đặt `0` để lần nào cũng hỏi).
- **Tài khoản cũ** chưa có email: lần đăng nhập sau được hỏi email rồi nhập mã. Trang `/admin` cũng vậy.
- Tự bật khi `ENVIRONMENT=production` hoặc khi đã điền `SMTP_HOST`. Ép bật/tắt bằng `EMAIL_VERIFICATION=true|false`. Bật mà chưa có SMTP trên máy mình thì mã in ra cửa sổ server.
- Hạn mã, số lần thử, thời gian chờ gửi lại: `data/actions.json → email_verification`. Mỗi địa chỉ nhận tối đa vài mail một lúc (`rate_limits.mail_to`).
- Mã và khóa nhớ thiết bị chỉ lưu dạng băm. Email đã có chủ thì màn hình không báo, chỉ chủ email nhận được thư.

| Method | Path | Mô tả |
|---|---|---|
| GET | `/api/v1/auth/config` | `email_verification`: có phải hỏi email không |
| POST | `/api/v1/auth/register` · `/login` | Trả `access_token`, hoặc `challenge` nếu còn phải nhập mã |
| POST | `/api/v1/auth/verify` | `{challenge, code}` → `access_token` + `device_token` |
| POST | `/api/v1/auth/verify/email` · `/verify/resend` | Đặt email cho tài khoản cũ · gửi lại mã |

### Gửi email

Trên Windows: mở `CaiDatMail.bat`, nhập Gmail và mật khẩu ứng dụng, file tự lưu và gửi thử. Cách khác: điền vào `.env` (máy mình, VPS) hoặc mục Environment (Render):

| Biến | Gmail | Brevo |
|---|---|---|
| `SMTP_HOST` | `smtp.gmail.com` | `smtp-relay.brevo.com` |
| `SMTP_PORT` | `587` | `587` |
| `SMTP_USERNAME` | địa chỉ Gmail gửi đi | tên đăng nhập SMTP trong trang Brevo |
| `SMTP_PASSWORD` | **mật khẩu ứng dụng** 16 ký tự | khóa SMTP |
| `MAIL_FROM` | để trống | email đã xác minh với Brevo |

Gmail: bật xác minh 2 bước rồi tạo mật khẩu ứng dụng ở https://myaccount.google.com/apppasswords. Gmail giới hạn số thư mỗi ngày, đông người thì dùng dịch vụ gửi mail và tên miền riêng.
Thử: `cd backend && .venv\Scripts\python -m app.cli test-mail ban@gmail.com`.

## Mở game ra Internet

### Thử nhanh với bạn bè (miễn phí, chạy trên máy mình)

1. Cài một lần: `winget install Cloudflare.cloudflared`.
2. Mở `ChayGame-Online.bat`, gửi địa chỉ `https://….trycloudflare.com` hiện ở cửa sổ thứ hai.

Tắt máy là game tắt, địa chỉ đổi mỗi lần mở. File này tự tạo `SECRET_KEY` riêng trong `.env`, nên mọi người phải đăng nhập lại lần đầu.

### Chạy thật

Dùng Render hoặc VPS ở mục dưới. Dữ liệu bắt đầu từ trống: người chơi trong `game.db` trên máy không tự chuyển lên.

## Ảnh đại diện

- Trang cá nhân → **Đổi ảnh đại diện**: chọn ảnh JPG/PNG/WebP, kéo và phóng để cắt vuông. Máy người chơi thu ảnh về 256×256 rồi mới gửi.
- Server (`avatar_service.py`) chỉ nhận JPEG đúng cỡ, tối đa 80 KB, và bỏ mọi thông tin kèm theo như vị trí chụp. Ảnh nằm trong database (`character_avatars`).
- `PUT|DELETE /api/v1/profiles/me/avatar` đổi/gỡ; `GET /api/v1/avatars/{token}` xem ảnh, địa chỉ ngẫu nhiên và đổi theo mỗi lần tải lên.
- Ảnh không phù hợp: trang `/admin` → mở người chơi → **Gỡ ảnh**.

## Khu vườn ở đảo nhà

Số liệu ở `data/garden.json`, luật ở `garden_service.py` và `farming_service.py`, hình ở `gardenArt.js`.

- **Quầy Vườn Nhỏ** cạnh cổng vườn: mỗi `restock_minutes` phút nhập một đợt hạt giống và dụng cụ. Ai cũng thấy cùng đợt hàng, mỗi người có phần mua riêng. Hạt càng đắt càng hiếm.
- **Cây lớn theo giờ server**, kể cả khi thoát game. Cây có `harvests` > 1 (việt quất, nho, thanh long…) hái xong lại ra quả, mỗi lứa cách nhau `regrow_minutes`.
- **Đột biến**: mỗi cây có một số ngẫu nhiên riêng chỉ server biết (`farm_plots.roll`). Màu (`gold`, `rainbow`) bốc lúc gieo và lộ ra khi lớn nửa chặng. Đột biến thời tiết xét từng khung giờ, vắng mặt thì xét tối đa `lookback_hours` giờ cuối. Giá = 1 + tổng phần tăng thêm của hai loại.
- **Trái to dần** (`size`): chín mà chưa hái thì to lên theo thời gian, dừng ở `max_scale` riêng của từng cây. Qua mốc `tiers` thì giá và cân nặng tăng.
- **Nông sản đột biến là vật phẩm riêng**: `crop_tomato__gold__starry__giant`, xếp chung ô túi với cây thường cùng loại.
- **Dụng cụ** (`gear`): `grow` bón một lần, `gold` xịt vàng, `water` vòi phun và `luck` chong chóng đặt xuống đất, phủ các ô cách tối đa `radius`.
- **Luống mua thêm** (`beds`): ô `F` trong `home_island.json`, mở lần lượt.

| Phương thức | Đường dẫn | Mô tả |
|---|---|---|
| GET | `/api/v1/garden` | Đợt hàng hiện tại, giờ nhập đợt sau, số luống đã mở |
| POST | `/api/v1/garden/buy` · `/sell` · `/expand` | Mua · bán nông sản · mở luống kế tiếp |
| POST | `/api/v1/garden/use` | `{x, y, tile_x, tile_y, gear}` dùng hoặc đặt dụng cụ |

Thêm cây: thêm dòng vào `crops.json`, `garden.json → seeds` và `items.json → weights_kg`. `tests/test_garden.py` giữ cho cây siêu lời chỉ có vài hạt mỗi ngày.

## Triển khai (deploy)

> Server giữ hub realtime, rate limit và cooldown **trong bộ nhớ** → chạy **đúng 1 tiến trình/1 instance**. Muốn scale ngang cần chuyển các phần này sang Redis (pub/sub + bucket).

Biến môi trường quan trọng:

| Biến | Production |
|---|---|
| `ENVIRONMENT` | `production` (bắt buộc đặt `SECRET_KEY`, tự tắt `/docs`) |
| `SECRET_KEY` | chuỗi ngẫu nhiên ≥ 48 ký tự: `python -c "import secrets; print(secrets.token_urlsafe(48))"` |
| `DATABASE_URL` | PostgreSQL. Chấp nhận cả `postgres://…` (tự đổi sang `postgresql+psycopg://`) |
| `AUTO_MIGRATE` | `true` để tự `alembic upgrade head` khi khởi động (hoặc `false` rồi chạy migrate thủ công) |
| `TRUST_PROXY_HEADERS` | `true` khi đứng sau nginx/Render (để rate limit theo IP thật) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `MAIL_FROM` | gửi mã xác minh, xem [Gửi email](#gửi-email). Thiếu `SMTP_HOST` thì server báo lỗi và không chạy |
| `CORS_ORIGINS` | để trống nếu game và API chung tên miền (khuyên dùng) |

### Render (đơn giản nhất, có HTTPS + WSS sẵn)

1. Đẩy mã lên GitHub/GitLab.
2. Render → **New → Blueprint** → chọn repo. Render đọc `render.yaml` và tạo web service (Docker) + PostgreSQL, tự sinh `SECRET_KEY` và gắn `DATABASE_URL`. Render hỏi `SMTP_*` lúc này: điền theo mục [Gửi email](#gửi-email).
3. Mở `https://<tên-dịch-vụ>.onrender.com`. Migration tự chạy khi khởi động; WebSocket dùng `wss://` tự động.
4. Giữ `numInstances: 1` và dùng gói không ngủ (gói free ngủ sau 15 phút, làm rớt WebSocket, và chặn cổng SMTP nên không gửi được mã).

### VPS (Ubuntu 22.04+, nginx, PostgreSQL, HTTPS bằng Let's Encrypt)

```bash
# 1. Gói hệ thống
sudo apt update && sudo apt install -y python3.11-venv postgresql nginx certbot python3-certbot-nginx git
sudo adduser --system --group game

# 2. Database
sudo -u postgres psql -c "CREATE USER game WITH PASSWORD 'doi-mat-khau-nay';"
sudo -u postgres psql -c "CREATE DATABASE daokeobong OWNER game;"

# 3. Mã nguồn + môi trường Python
sudo git clone <repo> /opt/dao-keo-bong && sudo chown -R game:game /opt/dao-keo-bong
cd /opt/dao-keo-bong/backend
sudo -u game python3.11 -m venv .venv && sudo -u game .venv/bin/pip install -r requirements.txt

# 4. Biến môi trường (chmod 600 vì chứa bí mật)
sudo -u game tee /opt/dao-keo-bong/.env > /dev/null <<'ENV'
ENVIRONMENT=production
SECRET_KEY=<chuỗi ngẫu nhiên dài>
DATABASE_URL=postgresql+psycopg://game:doi-mat-khau-nay@127.0.0.1:5432/daokeobong
AUTO_MIGRATE=true
TRUST_PROXY_HEADERS=true
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USERNAME=<email gửi đi>
SMTP_PASSWORD=<mật khẩu ứng dụng>
ENV
sudo chmod 600 /opt/dao-keo-bong/.env

# 5. Dịch vụ systemd
sudo cp /opt/dao-keo-bong/deploy/dao-keo-bong.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now dao-keo-bong

# 6. nginx + HTTPS (sửa server_name trong file trước)
sudo cp /opt/dao-keo-bong/deploy/nginx.conf /etc/nginx/sites-available/dao-keo-bong
sudo ln -s /etc/nginx/sites-available/dao-keo-bong /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d game.example.com   # tự cấu hình HTTPS + gia hạn
```

Kiểm tra: `curl https://game.example.com/api/v1/health`. Xem log: `journalctl -u dao-keo-bong -f`. Cập nhật phiên bản: `git pull && .venv/bin/pip install -r requirements.txt && sudo systemctl restart dao-keo-bong`.

Sao lưu PostgreSQL hằng ngày (cron): `pg_dump -Fc daokeobong > /backup/dkb-$(date +%F).dump`.

### Docker Compose (VPS có Docker)

`docker compose up -d --build` chạy app + PostgreSQL. Đặt `SECRET_KEY`, `ENVIRONMENT=production` trong `.env`, rồi đặt nginx (file `deploy/nginx.conf`) phía trước để có HTTPS.

## Điều khiển

- Máy tính: **WASD** hoặc **phím mũi tên** để đi, **E / Space** để hành động (cuốc, gieo, tưới, thu hoạch, câu cá, vào tiệm), **I** túi đồ, **B** sổ cá, **R** ngồi nghỉ / đứng dậy, **Esc** đóng cửa sổ.
- Điện thoại / màn hẹp (≤ 900px): **joystick ảo** (chạm nửa dưới bên trái rồi kéo) + **nút hành động** tròn góc dưới phải. Bật/tắt trong ⚙️ Cài đặt → *Joystick ảo: Tự động / Luôn hiện / Ẩn* (chuột kéo cũng điều khiển được).
- Minigame câu cá: giữ chuột / chạm / Space để kéo vùng xanh lên, giữ cá trong vùng xanh đến khi đầy thanh.
- **Enter** mở ô chat (Esc để thoát), **Q** nhiệm vụ, **T** dịch chuyển, nút 🏆 bảng xếp hạng, ⚙️ cài đặt (âm lượng, bong bóng chat, tên người chơi, xem lại hướng dẫn, đăng xuất).
- Trong nhà (chế độ trang trí): chạm để chọn, kéo (hoặc nhấn giữ 0,4 giây) để di chuyển, kéo chỗ trống để dời khung nhìn, chụm hai ngón / lăn chuột để phóng. **R** xoay, **Delete** cất, **Esc** bỏ chọn, **Ctrl+Z / Ctrl+Y** hoàn tác/làm lại. Bán nội thất được `furniture_sell_ratio` (data/housing.json) giá mua, tính khi bấm Lưu.
