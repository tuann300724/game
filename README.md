# Đảo Kẹo Bông 🍬🏝️

Game mô phỏng đời sống chạy trên trình duyệt: thế giới đảo dễ thương, (sắp tới) câu cá, chặt cây, đào mỏ, làm nông, xây nhà, kiếm tiền.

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
  skills.json        kỹ năng (Câu cá, Làm nông) + đường cong exp kỹ năng
  environment.json   độ dài ngày, múi giờ, các pha ngày/đêm, xác suất mưa
  fish.json          cá (độ hiếm, địa điểm, khung giờ, thời tiết, giá), cần câu, minigame
  crops.json         cây trồng (giá hạt, giá bán, thời gian lớn, giai đoạn), luật tưới/héo
  shops.json         cửa hàng NPC gắn với tòa nhà trong làng (kể cả Xưởng Mộc bán nội thất)
  housing.json       mẫu nhà, luật nhà ở, bảng màu ngoại thất, sàn/giấy dán tường/ánh sáng, điểm độ đẹp
  furniture.json     46 món nội thất: danh mục, phong cách, độ hiếm, giá, kích thước, kiểu đặt
  realtime.json      WebSocket (tick, bán kính quan tâm, giới hạn gói), chat (từ cấm, tốc độ), bảng xếp hạng (cache)
  npcs.json          NPC: tên, màu, đường đi tuần, câu chào
  quests.json        nhiệm vụ hằng ngày theo NPC: sự kiện, bộ lọc, số lượng, phần thưởng, giờ reset
  achievements.json  thành tựu: bộ đếm, ngưỡng, phần thưởng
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
| POST | `/api/v1/fishing/cast` | Quăng cần `{x, y}` → `session_id`, thời gian chờ cá cắn, thông số minigame kèm `seed` |
| POST | `/api/v1/fishing/reel` | `{session_id, toggles: [tick...]}` → server **chạy lại minigame** từ seed để tự biết thắng/thua, rồi mới chọn loài cá |
| GET | `/api/v1/fishing/collection` | Sổ sưu tầm cá |
| POST | `/api/v1/fishing/rod/upgrade` | Nâng cần câu (đứng trước Tiệm Cá) |
| GET | `/api/v1/farm` | Các ô ruộng (đã quyết toán tăng trưởng tới hiện tại) |
| POST | `/api/v1/farm/till` · `/plant` · `/water` · `/harvest` | `{x, y, tile_x, tile_y[, crop_id]}` |
| POST | `/api/v1/shop/buy` · `/shop/sell` | `{x, y, shop_id, item_code, quantity}` |

### Quy tắc chính

- **Câu cá:** server hẹn giờ cá cắn (ngẫu nhiên theo cần câu) và cấp một `seed`. Minigame là mô phỏng **tất định**: bước cố định 60Hz, bộ sinh số mulberry32, viết giống hệt nhau ở `services/fishing_sim.py` và `systems/fishingSim.js`. Client chỉ gửi các tick bấm/thả. Server chạy lại đúng ván đó để quyết thắng/thua, và từ chối nếu kết quả cần nhiều thời gian chơi hơn thời gian thực đã trôi qua. Luật "dây chùng": không giữ liên tục quá `slack_seconds` (và trước lần giật cần đầu tiên) thì không tính tiến độ, nên ngồi im không thắng được. Server cũng từ chối nếu kéo trước lúc cá cắn, sớm hơn `min_reel_seconds` hoặc trễ hơn `max_reel_seconds`. Loài cá được quay theo trọng số: độ hiếm × thưởng cần câu × thưởng thời tiết ưa thích, lọc theo địa điểm, giờ trong game và cấp cần câu.
- **Làm nông:** cây lớn theo thời gian thực (kể cả khi offline). Đất ẩm trong `wet_duration_minutes` sau khi tưới. Mưa tự tưới, và đất còn ẩm thêm chừng ấy sau khi tạnh. Đất khô thì cây lớn chậm (`dry_growth_rate`); khô liên tục quá `wither_after_minutes` thì cây héo. Cây đã chín thì không héo.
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

- Sàn là lưới W×H ô của mẫu nhà (mỗi tầng một lưới); tường sau có `wall_rows` hàng ô; vườn có `garden_slots` ô.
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

- **Nhiệm vụ hằng ngày:** mỗi NPC giao `per_npc_per_day` việc. Chọn tất định theo (ngày, nhân vật) nên tải lại không đổi. Ngày tính theo giờ địa phương của đảo (UTC+7) từ `reset_hour`. Việc ngày cũ tự hết hạn.
- **Bộ đếm & thành tựu:** mọi hoạt động (câu cá, gieo/thu hoạch, bán hàng, mua nội thất, mua nhà, thăm nhà, chat) ghi vào bảng `quest_progress`. Đạt ngưỡng thì tự mở khóa (`achievements`, mỗi thành tựu một lần) và nhận thưởng.
- **NPC đi tuần:** vị trí là hàm của thời gian thực (`npc_service.npc_position` = `npcs.js`), nên server kiểm tra được bạn có thật sự đứng cạnh NPC không.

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
- Ô bản đồ `n` là đồi (các ô liền nhau thành một quả đồi chữ nhật), `P` là cây dừa, `^` là núi; cả ba đều chắn đường.

## Nhân vật pixel

- Vẽ hoàn toàn bằng code trên lưới 48×56 điểm ảnh (`frontend/src/systems/pixelChibi.js`), ghép lớp theo ảnh mẫu trong `model/`; game không tải ảnh ngoài.
- Lựa chọn nằm ở `data/character.json`: kiểu tóc, trang phục, màu, và `look_options` (khuôn mặt, màu mắt, quần/váy, giày, đội đầu, phụ kiện). Server chỉ nhận giá trị có trong file này, lưu ở cột `characters.look` (migration 0012).
- Thêm món mới: khai báo id trong `character.json` **và** vẽ id đó trong `pixelChibi.js` (bảng `HAIR`, `FACES`, `BOTTOMS`, `SHOES`, `drawTorso`, `drawHeadwear`…).
- Biểu cảm (nút 😊 hoặc phím **G**): khai báo ở `EMOTES` và thêm `e_<id>` vào `ANIMS` trong `websocket/hub.py`.

## Đảo riêng & Sảnh chính

- **Đảo riêng** (`data/home_island.json`, `map_id = home`): mỗi người chơi có một hòn đảo của riêng mình — căn nhà to được
  tặng sẵn (mẫu `housing.rules.starting_template`, mặc định *Nhà hai tầng*, còn trống để tự trang trí), vườn rau (ô `F`), ao cá (`w`),
  biển (`~`) và bến thuyền. Người mới xuất hiện ngay trước cửa nhà. Không ai khác lên được đảo hay vào nhà.
- **Sảnh chính** (`data/world.json`, `map_id = hub`): một thị trấn nhỏ — Làng Bông Gòn ở giữa, Phố Kẹo Ngọt và Phố Mây Hồng với dãy cửa hàng trang trí, đường lát đá (ô `r`), đèn đường sáng về đêm, ghế, bồn hoa (`world.props`), Công Viên Đồng Hoa; nơi gặp gỡ — chat, NPC nhiệm vụ, Tiệm Tạp Hóa / Tiệm Cá / Xưởng Mộc để
  **bán** nông sản, cá và **mua** hạt giống, nội thất, nâng cần câu. Hồ và biển ở Sảnh vẫn câu cá được.
- **Đi thuyền:** đứng ở bến (trong `rules.dock_reach_px`) và bấm nút ⛵ → `POST /travel {x, y, to}`. Server kiểm tra vị trí như mọi hành động,
  đổi bản đồ, đặt nhân vật ở `arrival` của bản đồ đích và cập nhật luôn trạng thái realtime.
- **Ngắm đảo (chỉ xem):** ở Sảnh, đứng gần người khác (≤ `rules.view_reach_px`) sẽ có nút 🏝️ → `GET /islands/{character_id}` trả ảnh chụp
  ruộng + ngoại thất nhà (không có nội thất). Mỗi đảo được tính một lần/ngày cho nhiệm vụ "Ngắm đảo của một cư dân khác".
- **Server chặn đúng chỗ:** làm nông, nâng cấp/trang trí ngoài nhà chỉ trên đảo riêng; mua/bán, nội thất, nhận/trả nhiệm vụ chỉ ở Sảnh
  (lỗi `WRONG_MAP`). Realtime: người ở đảo riêng nằm trong "không gian" riêng, không ai thấy; chat chỉ có ở Sảnh.
- **Nâng cấp dữ liệu cũ (migration 0008):** mọi người chơi chuyển về trước cửa nhà trên đảo riêng; luống ruộng cũ được dời nguyên vẹn
  sang vườn rau của đảo (cùng hình khối, lệch −16, −15 ô); nhà cũ giữ nội thất và được nâng miễn phí lên mẫu tặng nếu nhỏ hơn.
  Không còn mua lô đất (`POST /houses/buy` trả `HOUSE_INCLUDED`, `/houses/lots` trả rỗng); nhà luôn riêng tư.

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
cộng / trừ kinh nghiệm (đủ EXP tự lên cấp theo `data/leveling.json`, trừ thì không tụt cấp) hoặc đặt thẳng cấp,
xóa vĩnh viễn (phải gõ đúng tên tài khoản). Mọi thao tác ghi vào bảng `admin_audit` (tab **Nhật ký**; không bao giờ ghi mật khẩu).
Admin không thể tự khóa / tự xóa / tự gỡ quyền của mình. API: `GET /admin/stats`, `GET /admin/users`, `GET /admin/users/{id}`,
`POST /admin/users/{id}/ban|logout|admin|password|coins|exp|level|delete`, `GET /admin/audit` (tiền tố `/api/v1`, chỉ tài khoản `is_admin`, rate limit `actions.json → rate_limits.admin`).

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
| `CORS_ORIGINS` | để trống nếu game và API chung tên miền (khuyên dùng) |

### Render (đơn giản nhất, có HTTPS + WSS sẵn)

1. Đẩy mã lên GitHub/GitLab.
2. Render → **New → Blueprint** → chọn repo. Render đọc `render.yaml` và tạo web service (Docker) + PostgreSQL, tự sinh `SECRET_KEY` và gắn `DATABASE_URL`.
3. Mở `https://<tên-dịch-vụ>.onrender.com`. Migration tự chạy khi khởi động; WebSocket dùng `wss://` tự động.
4. Giữ `numInstances: 1` và dùng gói không ngủ (gói free ngủ sau 15 phút, làm rớt WebSocket).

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

- Máy tính: **WASD** hoặc **phím mũi tên** để đi, **E / Space** để hành động (cuốc, gieo, tưới, thu hoạch, câu cá, vào tiệm), **I** túi đồ, **B** sổ cá, **Esc** đóng cửa sổ.
- Điện thoại / màn hẹp (≤ 900px): **joystick ảo** (chạm nửa dưới bên trái rồi kéo) + **nút hành động** tròn góc dưới phải. Bật/tắt trong ⚙️ Cài đặt → *Joystick ảo: Tự động / Luôn hiện / Ẩn* (chuột kéo cũng điều khiển được).
- Minigame câu cá: giữ chuột / chạm / Space để kéo vùng xanh lên, giữ cá trong vùng xanh đến khi đầy thanh.
- **Enter** mở ô chat (Esc để thoát), **Q** nhiệm vụ, nút 🏆 bảng xếp hạng, ⚙️ cài đặt (âm lượng, bong bóng chat, tên người chơi, xem lại hướng dẫn, đăng xuất).
- Trong nhà (chế độ trang trí): chọn đồ trong kho rồi bấm vào phòng để đặt, kéo đồ để di chuyển, **R** xoay, **Delete** cất, **Esc** bỏ món đang cầm, **Ctrl+Z / Ctrl+Y** hoàn tác/làm lại.
