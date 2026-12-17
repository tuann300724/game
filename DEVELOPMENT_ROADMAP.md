# DEVELOPMENT ROADMAP: Đảo Kẹo Bông

> Lộ trình phát triển, viết ngày 11/12/2026 theo code ở commit `b3594db`.
> Đọc [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md) trước để hiểu game và cấu trúc dự án.

## Tóm tắt

- **Vòng chơi chính đã chạy được:** trồng cây, câu cá, buôn bán, nhà cửa, quần áo, nhiều người chơi.
- **Lỗi B1** (một người làm tê liệt realtime của mọi người) đã sửa. Việc kế tiếp: **P0-6**.
- **Thiếu lớn nhất:** lý do để chơi lâu. Sau cấp 10 không còn gì mới để mở.
- **Thứ tự đề xuất:** ổn định → cân bằng → khai thác và chế tạo → NPC và cốt truyện → xã hội → nội dung mùa → phát hành.
- **Cần chủ dự án quyết định:** 4 câu hỏi ở [mục 5](#5-câu-hỏi-cần-chủ-dự-án-quyết-định).

## Cách dùng tài liệu

1. Làm theo thứ tự Phase. Trong mỗi Phase, làm từ trên xuống.
2. Mỗi việc có mã (ví dụ `P0-1`) để ghi vào commit.
3. Chỉ đánh dấu `[x]` khi đạt đủ [tiêu chuẩn hoàn thành](#33-tiêu-chuẩn-hoàn-thành-một-việc).
4. Các Phase 1–6 là **đề xuất**, không phải tính năng đã có.

---

## 1. Đánh giá tiến độ hiện tại

### 1.1 Đã kiểm tra bằng cách nào

| Ký hiệu | Nghĩa |
|---|---|
| **T** | Test tự động đạt: 132/132 test backend, 33/33 ca giao diện (P0-4) |
| **C** | Chơi thử bản chạy thật ngày 11/12/2026, trên database tạm |
| **Đ** | Chỉ đọc code, chưa chạy thử |

**Chưa kiểm tra được:**

- Nhiều người chơi cùng lúc với số lượng lớn, PostgreSQL, Docker.
- Điện thoại thật: mới chỉ giả lập cỡ 375×812.

### 1.2 ✅ Chức năng đã hoàn thành

| Chức năng | Kiểm tra |
|---|---|
| Đăng ký, đăng nhập, khóa dò mật khẩu | T, C |
| Tạo nhân vật, ngoại hình | T (API); chưa thử giao diện |
| Di chuyển, chống gian lận vị trí | T |
| 3 bản đồ, thuyền, xe buýt, tàu | T; C: hiển thị 3 bản đồ |
| Ngày/đêm, mùa, thời tiết | T; C: mưa |
| Làm nông | T; C: cuốc, gieo |
| Câu cá | T; C: quăng cần và minigame (chưa thử ván thắng) |
| Túi đồ, balo, kho | T |
| Cửa hàng, giỏ, tồn kho, salon | T; C: vào Tạp Hóa Làng |
| Nhà nhiều phòng, nội thất, nâng cấp | T; C: vào nhà |
| Thể lực, thân nhiệt, bệnh, thuốc | T; C: thanh chỉ số |
| Quần áo, 6 ô lưu bộ đồ | T |
| Nhiệm vụ, thành tựu, realtime | T; C: hai kết nối thấy nhau |
| Trang quản trị | T |
| Hướng dẫn người mới, bản đồ nhỏ | C |
| Bảng xếp hạng, bạn bè, âm thanh | Đ |

Không có lỗi JavaScript nào trong console khi chơi thử. Game giữ 60 hình/giây ở Sảnh khi có một người chơi.

### 1.3 🟡 Chức năng hoàn thành một phần

| Chức năng | Đã có | Còn thiếu |
|---|---|---|
| Chặt cây, đào mỏ | Số liệu thể lực (5 và 6) | Toàn bộ gameplay |
| Thăm nhà người khác | Vào nhà theo quyền riêng tư (mặc định bạn bè), thấy nhau, chat, lưu bút, lượt thích | Lên đảo ngoài trời của bạn, danh sách nhà công khai để khám phá |
| Mua lô đất | Giao diện cũ | Không dùng nữa, nên gỡ |
| NPC | 3 NPC, nhiệm vụ ngày, câu chào | Tình cảm, hội thoại, cốt truyện |
| Lò Rèn, Bưu Điện, Thư Viện, Thú Cưng | Tòa nhà, chủ quán | Chức năng đúng với tên gọi |
| Nấu ăn | Nấu một nguyên liệu ở bếp | Công thức, món ăn |
| Bạn bè | Gửi lời mời, danh sách | Chat riêng, thư |
| Âm thanh | Hiệu ứng, tiếng mưa, nhạc nền ngày/đêm | Nhạc theo khu vực, tiếng gió/tuyết |
| Mùa | Thời tiết, nhiệt độ, giảm giá | Cây, cá, cảnh vật theo mùa |

### 1.4 ❌ Chức năng chưa triển khai

- Cốt truyện, chuỗi nhiệm vụ
- Chế tạo, nâng cấp dụng cụ (ngoài cần câu)
- Nuôi thú, chăn nuôi
- Giao dịch giữa người chơi
- Sự kiện
- Chiến đấu, quái vật
- Chạy, nhảy
- Quên mật khẩu
- Chạy nhiều process

### 1.5 🐞 Lỗi còn tồn tại

**Mức độ:** 🔴 nặng, 🟠 vừa, 🟡 nhẹ.

| Mã | Mức | Lỗi | Xác nhận |
|---|---|---|---|
| B1 | ✅ | Một gói tin `NaN` làm dừng realtime của mọi người | Đã sửa 11/12/2026, có test |
| B2 | ✅ | Nút chat đè lên nhãn nút hành động | Đã sửa 11/12/2026 |
| B3 | 🟠 | Một người mạng chậm có thể làm chậm cả server | Đọc code |
| B4 | ✅ | Laptop có màn cảm ứng bị coi là điện thoại | Đã sửa 11/12/2026 |
| B5 | ✅ | Trong nhà có khung chat nhưng gửi luôn bị từ chối | Đã sửa 11/12/2026 |
| B6 | ✅ | Biểu cảm ho, sốt, run, mệt nằm trong thanh biểu cảm | Đã sửa 11/12/2026 |
| B7 | ✅ | Phòng trong nhà hiển thị nhỏ trên máy tính | Đã sửa 11/12/2026 |

#### B1: Gói tin `NaN` làm tê liệt realtime ✅ đã sửa

- **Ở đâu:** `backend/app/websocket/hub.py`, hàm `on_scene` và `tick`.
- **Nguyên nhân:** khi vào nhà, `on_scene` nhận thẳng `x`, `y` từ client mà không kiểm tra. Giá trị `NaN` làm `tick()` báo lỗi ở mỗi nhịp.
- **Hậu quả:** không ai thấy ai di chuyển; việc gửi chỉ số, lưu vị trí định kỳ và ngắt kết nối treo cũng dừng. Server không tự gỡ được, chỉ hết khi người gây lỗi thoát.
- **Bằng chứng:** trong 6 giây, người chơi khác nhận 56 cập nhật trước khi gửi, 0 sau khi gửi, 56 khi kẻ gửi thoát.
- **Điều kiện:** cần tài khoản và gói tin cố ý. Chơi bình thường không gặp.
- **Cách sửa:** kiểm tra số hữu hạn và trong giới hạn ở `on_scene` như `on_move` đã làm; trong `tick`, bỏ qua người có tọa độ hỏng. Thêm test.

#### B2: Nút chat đè nhãn hành động ✅ đã sửa

- **Ở đâu:** `frontend/src/ui/styles.css`, `body.has-joystick .chat-wrap { right: 108px }`.
- **Nguyên nhân:** khoảng cách cố định, trong khi nhãn dài như "Vào Tạp Hóa Làng" rộng hơn. Xảy ra cả ở 375 px lẫn 1280 px khi có joystick.
- **Cách sửa:** đặt nút chat cao hơn nhãn, hoặc cắt ngắn nhãn.

#### B3: Người mạng chậm làm chậm cả server 🟠

- **Ở đâu:** `hub.send` và `hub.tick`.
- **Nguyên nhân:** gửi lần lượt từng người và chờ xong, không giới hạn thời gian.
- **Cách sửa:** hàng đợi gửi riêng cho mỗi người, hoặc giới hạn thời gian gửi rồi ngắt. Cần tái hiện trước khi sửa.

#### B4–B7 ✅ đã sửa

| Mã | Vị trí | Cách sửa |
|---|---|---|
| B4 | `joystick.js`, `isTouchDevice` | Ưu tiên `(pointer: coarse)`, không chỉ dựa `maxTouchPoints` |
| B5 | `HouseScene.js` / `hub.on_chat` | Ẩn chat trong nhà, trừ khi mở thăm nhà (P4-1) |
| B6 | `hud.js` lặp toàn bộ `EMOTES` | Chỉ lấy 7 biểu cảm xã giao |
| B7 | `HouseScene.fitCamera` | Làm tròn zoom mịn hơn hoặc bám nhân vật ở 2× |

### 1.6 ⚖️ Vấn đề cân bằng (tính từ số liệu trong `data/`)

**C1. Cây cấp cao không đáng trồng.** Lãi tính theo sản lượng trung bình, cho một ô:

| Cây | Cấp | Phút | Lãi (xu) | Lãi/phút |
|---|---|---|---|---|
| Lúa | 1 | 30 | 75 | **2,5** |
| Cà rốt | 1 | 20 | 47,5 | **2,4** |
| Dâu tây | 3 | 120 | 240 | 2,0 |
| Tulip | 1 | 60 | 97,5 | 1,6 |
| Cà chua | 2 | 90 | 140 | 1,6 |
| Hướng dương | 1 | 45 | 65 | 1,4 |
| Bí ngô | 4 | 240 | 240 | **1,0** |

Bí ngô là cây khó mở nhất nhưng lãi bằng dâu tây mà lâu gấp đôi.

**C2. Cấp 50 gần như không đạt được.** Tổng EXP cần:

| Tới cấp | 10 | 20 | 30 | 50 |
|---|---|---|---|---|
| EXP | 2.579 | 27.354 | 258.094 | **22.420.372** |

Một con cá chỉ cho khoảng 4–10 EXP nhân vật.

**C3. Không còn gì để mở sau cấp 10.** Cần câu cuối mở ở cấp câu 10, biệt thự ở cấp 10, cây cuối ở cấp nông 4.

**C4. Hai mẫu nhà đầu vô dụng** vì người mới được tặng nhà hai tầng. Món nâng cấp duy nhất là biệt thự, sau khi trừ tiền nhà cũ còn **33.000 xu**.

---

## 2. Lộ trình phát triển

| Phase | Tên | Mục tiêu | Phụ thuộc | Cỡ |
|---|---|---|---|---|
| **0** | Ổn định | Không lỗi nặng, có kiểm thử tự động | – | Nhỏ |
| **1** | Cân bằng | Lên cấp và kiếm tiền hợp lý | 0 | Nhỏ |
| **2** | Khai thác và chế tạo | Vòng chơi thứ ba | 1 | Lớn |
| **3** | NPC và cốt truyện | Có lý do quay lại | 1 (một phần cần 2) | Lớn |
| **4** | Xã hội | Chơi cùng bạn bè | 0 | Vừa |
| **5** | Mùa và thế giới | Nội dung thay đổi theo thời gian | 2, 3 | Vừa |
| **6** | Phát hành | Sẵn sàng cho người chơi thật | 0–5 | Vừa |

```text
Phase 0 ──► Phase 1 ──► Phase 2 ──► Phase 5 ──► Phase 6
   │            └─────► Phase 3 ──────┘            ▲
   └──────────► Phase 4 ───────────────────────────┘
```

---

### Phase 0: Ổn định nền tảng

**Mục tiêu:** sửa lỗi, dọn mã cũ, để các Phase sau xây trên nền chắc.

- [x] **P0-1** Sửa B1, thêm test gửi `NaN`, `Infinity` và chuỗi. *(xong 11/12/2026)*
- [x] **P0-2** Sửa B2. *(xong 11/12/2026)*
- [x] **P0-3** Sửa B4, B5, B6, B7. *(xong 11/12/2026)*
- [x] **P0-4** Cài Playwright (`backend/requirements-e2e.txt`), chạy 14 test giao diện, sửa nếu hỏng. *(xong 11/12/2026: 14 test, 33 ca đều đạt)*
- [ ] **P0-5** Đưa Phaser vào `frontend/` thay cho CDN.
- [ ] **P0-6** Tạo CI chạy `pytest` mỗi lần push. *(đã viết `.github/workflows/ci.yml` 11/12/2026, chờ push để chạy thử trên GitHub)*
- [ ] **P0-7** Gỡ luồng mua lô đất: `openLotPanel`, `openLot`, `/houses/lots`, `/houses/buy`.
- [ ] **P0-8** Cập nhật `README.md`.
- [ ] **P0-9** Tái hiện B3, sửa nếu đúng.

**Kết quả cần đạt:**

- Không còn lỗi 🔴 và 🟠.
- Test backend và giao diện đều đạt, CI xanh.
- Game chạy được khi không truy cập được CDN.

---

### Phase 1: Cân bằng và tận dụng

**Mục tiêu:** người chơi luôn có mục tiêu kế tiếp. Chủ yếu sửa `data/*.json`.

- [ ] **P1-1** Cân lại cây trồng (C1): cây cấp cao phải lãi hơn hoặc đỡ công hơn. File: `crops.json`.
- [ ] **P1-2** Hạ đường cong EXP hoặc cấp tối đa (C2). File: `leveling.json`, `skills.json`.
- [ ] **P1-3** Lập bảng mở khóa theo cấp 1–20 (C3), dùng vật phẩm đã có.
- [ ] **P1-4** Xử lý C4. File: `housing.json`. **Cần quyết định Q3.**
- [ ] **P1-5** Thêm mẫu nhiệm vụ ngày (hiện 12 mẫu, 6 việc/ngày nên lặp nhanh). File: `quests.json`.
- [ ] **P1-6** Thêm thành tựu cho nhà cửa, thời trang, câu cá (hiện 10).
- [ ] **P1-7** Chuyển giá dịch vụ từ `character_service.py` sang `data/`, theo đúng quy tắc của dự án.

**Kết quả cần đạt:**

- Không cây nào thua kém hoàn toàn cây khác.
- Mỗi cấp từ 1 tới 20 mở ít nhất một thứ.
- Có test kiểm tra tính hợp lý của số liệu.

---

### Phase 2: Khai thác và chế tạo

**Mục tiêu:** dùng Rừng Thì Thầm, Núi Mây Xám, Lò Rèn và Xưởng Mộc đang để trống.

- [ ] **P2-1** Thêm loại vật phẩm "nguyên liệu": gỗ, đá, quặng. Vẽ icon 24×24 trong `itemArt.js`.
- [ ] **P2-2** Chặt cây: điểm khai thác ở rừng, server lưu thời gian mọc lại theo từng người chơi.
- [ ] **P2-3** Đào mỏ ở núi, dùng chung khung với P2-2.
- [ ] **P2-4** Kỹ năng Khai thác, theo khuôn Câu cá và Làm nông.
- [ ] **P2-5** Hệ công thức dùng chung: `data/recipes.json` + một service.
- [ ] **P2-6** Xưởng Mộc chế nội thất, Lò Rèn nâng dụng cụ.
- [ ] **P2-7** Nấu ăn theo công thức ở bếp, dùng lại P2-5.

**Kết quả cần đạt:**

- Vòng chơi khai thác → chế tạo → dùng hoặc bán chạy trọn vẹn.
- Cá và nông sản có công dụng ngoài bán và nấu đơn giản.
- Không có công thức nào in tiền vô hạn, có test kiểm tra.

> Đặt điểm khai thác cố định trên bản đồ, **không** cho phá cây hay thay đổi địa hình. Bản đồ là lưới tĩnh dùng chung cho va chạm client và server.

---

### Phase 3: NPC và cốt truyện

**Mục tiêu:** người chơi gắn bó với nhân vật trong game.

- [ ] **P3-1** Độ thân thiết: trò chuyện hằng ngày, làm việc giúp. Bắt đầu với 3 NPC ở Sảnh.
- [ ] **P3-2** Hội thoại có lựa chọn, viết trong `data/`.
- [ ] **P3-3** Chuỗi nhiệm vụ nhiều bước, mở rộng `progress_service.py`.
- [ ] **P3-4** Cốt truyện mở đầu ngắn, thay phần hướng dẫn. **Cần quyết định Q1.**
- [ ] **P3-5** Tặng quà NPC, dùng cá, hoa, món ăn. *Món ăn cần P2-7.*
- [ ] **P3-6** Thêm 1–2 NPC ở thành phố (hiện chưa có NPC đi tuần ở đó).

**Kết quả cần đạt:**

- Mỗi NPC có ít nhất 3 mức thân thiết và 1 chuỗi nhiệm vụ.
- Người mới có lý do rõ ràng để rời đảo trong 10 phút đầu.

---

### Phase 4: Xã hội

**Mục tiêu:** chơi cùng bạn có ý nghĩa. Làm được ngay sau Phase 0.

- [x] **P4-1** Mở thăm nhà: sửa `can_view` theo quyền riêng tư, thêm lối vào từ danh sách bạn. **Cần quyết định Q2.** *(xong 17/12/2026)*
- [x] **P4-2** Bật lại sổ lưu bút và lượt thích (đã có sẵn). *(xong 17/12/2026)*
- [x] **P4-3** Trạng thái online trong danh sách bạn. *(xong 17/12/2026)*
- [ ] **P4-4** Bưu Điện: gửi thư, kèm quà sau khi có giới hạn chống lạm dụng.
- [ ] **P4-5** Chat riêng, dùng chung bộ lọc từ.
- [ ] **P4-6** Công cụ kiểm duyệt: báo cáo, chặn người chơi.

**Kết quả cần đạt:**

- Hai người bạn thăm nhà nhau và trò chuyện được ở đó.
- Nhà riêng tư vẫn không ai vào được, có test.

> Làm P4-6 **trước** P4-5.

---

### Phase 5: Mùa và thế giới sống động

**Mục tiêu:** game khác nhau theo mùa và có không khí.

- [ ] **P5-1** Cây và cá theo mùa (hệ mùa đã chạy).
- [ ] **P5-2** Cảnh vật đổi màu theo mùa trong `terrain.js`, `pixelProps.js`.
- [ ] **P5-3** Nhạc nền theo khu vực (đã xong ngày/đêm và nút tắt).
- [ ] **P5-4** Tiếng gió, sóng, chim.
- [ ] **P5-5** Thú cưng đi theo, dùng Tiệm Thú Cưng.
- [ ] **P5-6** Một sự kiện mẫu mỗi mùa, dùng chuỗi nhiệm vụ P3-3.

**Kết quả cần đạt:**

- Nhìn màn hình là biết mùa nào.
- Mỗi mùa (7 ngày) có nội dung riêng.

---

### Phase 6: Hoàn thiện và phát hành

**Mục tiêu:** an toàn cho người chơi thật.

- [ ] **P6-1** Quên mật khẩu (hiện không thu email nên cần chọn cách khôi phục).
- [ ] **P6-2** Sao lưu PostgreSQL tự động, **thử khôi phục**.
- [ ] **P6-3** Bật nén gzip: code JS khoảng 700 KB và dữ liệu game 103 KB đang gửi không nén.
- [ ] **P6-4** Đo tải với 50–100 người chơi giả lập. Chỉ làm Redis nếu kết quả cho thấy cần.
- [ ] **P6-5** Thử trên Android và iPhone thật.
- [ ] **P6-6** Theo dõi lỗi server và client.
- [ ] **P6-7** Xem lại giới hạn 8 kết nối/IP: trường học, quán net có thể vượt.
- [ ] **P6-8** Chơi thử với nhóm nhỏ, sửa theo góp ý.

**Kết quả cần đạt:**

- Biết chính xác server chịu được bao nhiêu người.
- Khôi phục được dữ liệu từ bản sao lưu.
- Không có lỗi 🔴 trong đợt chơi thử.

---

## 3. Ưu tiên phát triển

### 3.1 Mười việc làm trước

| # | Việc | Lý do |
|---|---|---|
| 1 | ~~P0-1 Sửa B1~~ ✅ | Một người phá được cả server |
| 2 | ~~P0-2 Sửa B2~~ ✅ | Mọi người chơi điện thoại đều gặp |
| 3 | ~~P0-4 Chạy test giao diện~~ ✅ | Biết còn lỗi nào chưa thấy |
| 4 | P0-6 CI | Bảo vệ mọi việc về sau |
| 5 | ~~P0-3 Sửa lỗi nhẹ~~ ✅ | Nhanh, cải thiện cảm nhận |
| 6 | P0-5 Phaser nội bộ | CDN hỏng thì game không mở được |
| 7 | P0-7 Gỡ mã cũ | Tránh AI/dev sau hiểu nhầm |
| 8 | P1-1, P1-2 Cân bằng | Chỉ sửa JSON, hiệu quả lớn |
| 9 | P1-3 Bảng mở khóa | Giữ chân người chơi |
| 10 | P2-1, P2-2 Chặt cây | Khởi đầu vòng chơi mới |

### 3.2 Phụ thuộc giữa các việc

| Muốn làm | Phải có trước |
|---|---|
| Chế tạo (P2-6) | Nguyên liệu (P2-1), công thức (P2-5) |
| Nấu ăn (P2-7) | Công thức (P2-5) |
| Tặng món ăn (P3-5) | Nấu ăn (P2-7) |
| Cốt truyện (P3-4), sự kiện (P5-6) | Chuỗi nhiệm vụ (P3-3) |
| Chat trong nhà (B5) | Thăm nhà (P4-1) |
| Chat riêng (P4-5) | Kiểm duyệt (P4-6) |
| Redis | Đo tải (P6-4) |

### 3.3 Tiêu chuẩn hoàn thành một việc

- [ ] Server kiểm tra và quyết định kết quả
- [ ] Số liệu nằm trong `data/`, có kiểm tra Pydantic
- [ ] Đổi database thì có migration
- [ ] Có test, toàn bộ `pytest` đạt
- [ ] Đã chơi thử ở cỡ máy tính và 375×812
- [ ] Không có lỗi trong console
- [ ] Cập nhật `PROJECT_OVERVIEW.md` và đánh dấu ở đây

### 3.4 Có thể làm sau

Thú cưng, sự kiện, chạy/nhảy, giao dịch người chơi, thêm bản đồ mới.

### 3.5 Không nên làm lúc này

| Việc | Lý do |
|---|---|
| Chiến đấu, quái vật | Không hợp phong cách, chưa có nền tảng nào |
| Thêm bản đồ | 3 bản đồ hiện tại còn khu bỏ trống |
| Thêm loại tiền tệ | Kinh tế một loại xu còn chưa cân |
| Redis, nhiều process | Chưa có số đo cho thấy cần |
| Đổi engine, thêm framework/bước build | Bản hiện tại chạy tốt |
| Chuyển sang đồ họa file ảnh | Phá vỡ phong cách vẽ bằng code |
| Sàn giao dịch người chơi | Dễ gian lận, cần kinh tế ổn định trước |

---

## 4. Định hướng hoàn thiện game

### 4.1 Gameplay

- **Hiện tại:** hai nghề (câu cá, làm nông) và trang trí.
- **Hướng đi:** ba nghề nối với nhau qua chế tạo. Giữ nhịp nhẹ nhàng, không phạt nặng.
- **Việc:** P1-1 → P1-3, P2-1 → P2-7.

### 4.2 Nhân vật và animation

- **Hiện tại:** đi, ngồi, nằm, 11 biểu cảm. Đi chỉ có 3 khung mỗi hướng.
- **Hướng đi:** thêm động tác theo nghề (cuốc, tưới, chặt, đào) trước; chạy và nhảy để sau.
- **Cách làm:** thêm khung trong `pixelChibi.js`, giữ 48×56 px, chân ở y=53. Tăng khung làm texture lớn hơn cho mọi người chơi, nên đo bộ nhớ.
- **Việc:** làm cùng P2-2, P2-3.

### 4.3 Pixel art và môi trường

- **Hiện tại:** đồng bộ, vẽ bằng code, có ngày/đêm và thời tiết.
- **Hướng đi:** cảnh vật theo mùa, sau đó mới thêm chi tiết.
- **Quy tắc:** ô 32 px, zoom ngoài trời 1/2/3, dùng `pixelKit.js`, màu pastel.
- **Việc:** P5-2.

### 4.4 Bản đồ và thế giới

- **Hiện tại:** 3 bản đồ, rừng và núi còn trống.
- **Hướng đi:** lấp đầy trước khi mở rộng.
- **Lưu ý:** sửa `data/world.json` ảnh hưởng va chạm, đường NPC và vị trí cửa, phải chơi thử lại.
- **Việc:** P2-2, P2-3, P3-6.

### 4.5 NPC, quái vật và nhiệm vụ

- **NPC:** thêm chiều sâu cho 3 NPC có sẵn trước khi thêm NPC mới.
- **Nhiệm vụ:** từ việc lặp hằng ngày lên chuỗi có câu chuyện.
- **Quái vật:** không đề xuất. Nếu muốn có, hướng hợp phong cách là sinh vật hiền để quan sát hoặc sưu tầm.
- **Việc:** P1-5, P3-1 → P3-6.

### 4.6 Vật phẩm, trang bị và kỹ năng

- **Hiện tại:** quần áo có tác dụng thật (ấm, chống nước, thoáng khí). Đây là điểm mạnh.
- **Hướng đi:** thêm nguyên liệu, dụng cụ nhiều cấp, kỹ năng Khai thác. Không thêm chỉ số tấn công/phòng thủ.
- **Việc:** P2-1, P2-4, P2-6.

### 4.7 UI/UX, âm thanh và hiệu ứng

- **UI/UX:** hết chồng nút trên điện thoại, phòng trong nhà to hơn trên máy tính.
- **Âm thanh:** nhạc nền là thiếu sót dễ nhận ra nhất. Có thể tổng hợp bằng Web Audio như hiện nay hoặc dùng file có bản quyền rõ ràng.
- **Hiệu ứng:** hiện đủ dùng.
- **Việc:** P0-2, P0-3, P5-3, P5-4.

### 4.8 Lưu tiến trình

- **Hiện tại:** tiền, đồ, nhà, cây lưu ngay vào database. Vị trí ghi định kỳ. Cây lớn khi offline.
- **Còn thiếu:** sao lưu tự động và khôi phục tài khoản.
- **Việc:** P6-1, P6-2.

### 4.9 Tối ưu hiệu năng

| Điểm | Hiện trạng | Hướng xử lý |
|---|---|---|
| Khung hình | 60 FPS với một người ở Sảnh | Đo lại với 50+ người |
| Tải trang | 80 file JS, khoảng 700 KB, không nén | P6-3 |
| Realtime | Gửi lần lượt từng người | P0-9 |
| Số process | Chỉ 1, vì trạng thái ở RAM | Giữ nguyên tới khi đo tải |
| File lớn | `HouseScene.js` 1.669 dòng | Tách dần khi phải sửa tới |

---

## 5. Câu hỏi cần chủ dự án quyết định

| Mã | Câu hỏi | Đề xuất | Ảnh hưởng |
|---|---|---|---|
| **Q1** | Cốt truyện theo hướng nào? | Nhẹ nhàng, khám phá đảo | P3-4 |
| **Q2** | Có cho thăm nhà người khác? | Có, mặc định chỉ bạn bè | P4-1, P4-2 |
| **Q3** | Giữ việc tặng nhà hai tầng? | Giữ, thêm bậc nâng cấp trên biệt thự | P1-4 |
| **Q4** | Có muốn quái vật/chiến đấu không? | Không | Nếu có, phải lập Phase riêng |

Phase 0 và P1-1 đến P1-3 **không cần chờ** các câu trả lời này.

## 6. Rủi ro cần theo dõi

| Rủi ro | Phòng tránh |
|---|---|
| Logic client và server lệch nhau | Sửa cả hai file trong cặp (PROJECT_OVERVIEW mục 8) |
| Cân bằng hỏng sau khi thêm chế tạo | Test không có vòng lặp in tiền |
| Vô tình chạy nhiều worker | Giữ 1 process, ghi rõ ở cấu hình triển khai |
| Mất dữ liệu khi đổi database | Sao lưu trước mỗi migration |
| Bot câu cá | Client nhận seed ván câu nên có thể tự tính đường thắng; theo dõi người thắng bất thường |
| Phình phạm vi | Xong Phase này mới sang Phase khác |

## 7. Nhật ký cập nhật

| Ngày | Thay đổi |
|---|---|
| 11/12/2026 | Bản đầu tiên, theo commit `b3594db` |
| 11/12/2026 | Xong P0-1: sửa B1, thêm test |
| 11/12/2026 | Xong P0-2: sửa B2, sửa khung chat tràn mép |
| 11/12/2026 | Xong P0-3: sửa B4, B5, B6, B7 |
| 11/12/2026 | Xong P0-4: cài Playwright, 14 test giao diện (33 ca) đều đạt |
| 11/12/2026 | P0-6: viết CI, chờ push để chạy thử |
