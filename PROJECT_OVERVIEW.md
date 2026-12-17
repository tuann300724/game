# PROJECT OVERVIEW: Đảo Kẹo Bông

> Tài liệu bàn giao cho lập trình viên hoặc AI tiếp nhận dự án.
> Viết ngày 11/12/2026 dựa trên source code ở commit `b3594db` (nhánh `main`).
> Khi tài liệu này hoặc `README.md` khác với code thì **code và `data/*.json` là đúng**.

**Ký hiệu trạng thái**

- ✅ Hoàn thành: có đủ giao diện, xử lý phía server và dữ liệu.
- 🟡 Dở dang: chỉ có một phần, hoặc là mã cũ không còn dùng.
- ❌ Chưa có: không tìm thấy trong code.

## Đọc nhanh trong 1 phút

- Game mô phỏng đời sống 2D pixel chibi, nhiều người chơi trên trình duyệt, giao diện tiếng Việt.
- Người chơi câu cá, trồng cây, buôn bán, trang trí nhà, thay đồ, giữ sức khỏe và trò chuyện.
- **Không có chiến đấu, quái vật hay cốt truyện.**
- Backend Python/FastAPI. Frontend Phaser 3 và JavaScript thuần, không có bước build.
- Server quyết định mọi kết quả, client chỉ gửi ý định. Số liệu cân bằng nằm trong `data/*.json`.
- Trạng thái realtime nằm trong RAM nên **chỉ được chạy 1 process**.
- 288 test backend đạt khi chạy ngày 17/12/2026. Test giao diện có 85 ca, ca nào cũng đã đạt ở lần chạy gần nhất của nó.

## Mục lục

1. [Tổng quan](#1-tổng-quan)
2. [Gameplay](#2-gameplay)
3. [Nhân vật](#3-nhân-vật)
4. [Thế giới game](#4-thế-giới-game)
5. [Hệ thống chức năng](#5-hệ-thống-chức-năng)
6. [Đồ họa và âm thanh](#6-đồ-họa-và-âm-thanh)
7. [Công nghệ](#7-công-nghệ)
8. [Cấu trúc dự án](#8-cấu-trúc-dự-án)
9. [Tiến độ](#9-tiến-độ)
10. [Định hướng phát triển](#10-định-hướng-phát-triển)

---

## 1. Tổng quan

| Mục | Nội dung |
|---|---|
| Tên | **Đảo Kẹo Bông** |
| Thể loại | Mô phỏng đời sống và nông trại, 2D nhìn từ trên xuống, nhiều người chơi realtime |
| Nền tảng | Trình duyệt máy tính và điện thoại |
| Phong cách | Pixel chibi, màu pastel |
| Ngôn ngữ | Tiếng Việt |

**Ý tưởng.** Mỗi người có một hòn đảo riêng với nhà, vườn và ao cá. Mọi người gặp nhau ở Sảnh Chính và Thành phố Mây Xanh để mua bán, nhận việc và trò chuyện.

**Bối cảnh.** Quần đảo kẹo ngọt gồm đảo nhà của từng người, Sảnh Chính (có Làng Bông Gòn) và Thành phố Mây Xanh.

**Cốt truyện.** ❌ Chưa có. Chỉ có vài câu chào của NPC và phần hướng dẫn 6 bước cho người mới.

**Mục tiêu.** Game mở, không có điểm thắng hay kết thúc. Người chơi tự theo đuổi:

- kiếm xu, lên cấp nhân vật và kỹ năng;
- sưu tầm đủ 45 loài cá;
- nâng cấp nhà, tăng điểm độ đẹp;
- mở 10 thành tựu và lên bảng xếp hạng.

---

## 2. Gameplay

### 2.1 Vòng lặp chính

1. Trồng cây, câu cá để lấy nông sản và cá.
2. Mang tới tiệm ở Sảnh để bán lấy xu.
3. Dùng xu mua hạt giống, cần câu, balo, quần áo, nội thất hoặc nâng cấp nhà.
4. Lên cấp để mở cây, cần câu và mẫu nhà tốt hơn.

Song song, người chơi làm nhiệm vụ hằng ngày và giữ thể lực, thân nhiệt, sức khỏe.

### 2.2 Điều khiển

| Phím | Tác dụng |
|---|---|
| WASD / mũi tên | Di chuyển |
| E / Space | Hành động theo ngữ cảnh |
| I | Túi đồ |
| B | Sổ sưu tầm cá |
| Q | Nhiệm vụ |
| P | Trang cá nhân |
| M | Bản đồ lớn |
| R | Ngồi / đứng |
| G | Biểu cảm |
| Enter | Chat |
| Esc | Đóng cửa sổ |

- **Khi trang trí nhà:** R xoay, Delete cất vào kho, Ctrl+Z / Ctrl+Y hoàn tác và làm lại, kéo thả để đặt, lăn chuột hoặc chụm hai ngón để zoom.
- **Điện thoại:** joystick ảo và nút hành động tròn.

Thứ tự ưu tiên của nút hành động (`WorldScene.findAction`): cửa tiệm sát bên → NPC → bến thuyền → ruộng, nhà, cửa, nước → ngắm đảo người khác.

### 2.3 Di chuyển

- Tốc độ gốc 150 px/giây, hộp va chạm 14×8 px, ô bản đồ 32 px.
- Đi chậm hơn khi thể lực thấp hoặc mang nặng.
- Chỉ có đi bộ, **không có chạy hay nhảy**.
- Bản đồ lớn vẽ đường chỉ dẫn nhưng nhân vật không tự đi.

### 2.4 Chiến đấu

❌ Không có vũ khí, máu kẻ địch, quái vật hay PvP. "Sức khỏe" chỉ phục vụ hệ thống bệnh và sinh tồn nhẹ.

### 2.5 Hoạt động hiện có

| Hoạt động | Nơi thực hiện |
|---|---|
| Làm nông | Vườn rau ở đảo nhà |
| Câu cá | Mép hồ hoặc biển |
| Mua bán, ăn uống, dịch vụ | Các tiệm ở Sảnh và thành phố |
| Nhận và trả nhiệm vụ | 3 NPC ở Sảnh |
| Trang trí, nấu ăn, tắm, ngủ | Trong nhà |
| Mua quần áo, làm tóc | Thành phố |
| Thay quần áo | Ở nhà |
| Chat | Sảnh và thành phố |
| Ngắm đảo người khác (chỉ xem) | Sảnh, khi đứng gần họ |
| Thăm nhà người khác | Nút "Thăm nhà" ở danh sách bạn bè và trang cá nhân |

---

## 3. Nhân vật

### 3.1 Nhân vật người chơi ✅

Mỗi tài khoản có một nhân vật, tên duy nhất 3–16 ký tự.

**Khởi đầu:** 500 xu, cấp 1, 6 hạt cà rốt, 3 hạt hướng dương, cần câu cấp 1 và một căn nhà hai tầng được tặng.

**Ngoại hình:**

| Thành phần | Số lựa chọn |
|---|---|
| Giới tính | 3 |
| Thể trạng | 4 (gầy, thường, thể thao, mũm mĩm) |
| Kiểu tóc | 22 |
| Màu tóc | 10 cơ bản + 6 màu nhuộm |
| Màu áo | 13 |
| Trang phục (áo / áo liền) | 24 |
| Khuôn mặt / màu mắt | 14 / 6 |
| Quần váy / giày | 14 / 7 |
| Đồ đội đầu / phụ kiện | 11 / 6 (gồm "không đeo") |

`data/clothing.json` bổ sung thêm 13 món. Không phải món nào cũng có sẵn, nhiều món phải mua.

### 3.2 Cấp độ và kỹ năng ✅

| Loại | Cấp tối đa | EXP cấp đầu | Hệ số mỗi cấp |
|---|---|---|---|
| Nhân vật | 50 | 100 | ×1,25 |
| Câu cá | 20 | 60 | ×1,3 |
| Trồng cây & hoa | 20 | 60 | ×1,3 |

Chỉ có hai kỹ năng này. ❌ Không có cây kỹ năng hay kỹ năng chủ động.

### 3.3 Chỉ số sống ✅

| Chỉ số | Khoảng | Ảnh hưởng |
|---|---|---|
| Thể lực | 0–100 | Tốn khi làm việc và đi lại |
| Sức khỏe | 0–100 | Về 0 thì ngất |
| Thân nhiệt | 35–39 °C | Lạnh lâu dễ bệnh |
| Độ ướt | 0–100 | Tăng khi mưa, tuyết |
| Bệnh | Cảm lạnh → sốt → viêm phổi | Giảm sức khỏe, hạn chế hoạt động |

- **Thể lực tốn mỗi lần:** câu 3, cuốc 3, tưới 2, gieo 1, gặt 1.
- **Thể lực hồi mỗi phút:** đứng 4, ngồi 15, ngủ 45.
- **Dưới 20:** tốc độ ×0,82. **Dưới 3:** kiệt sức, tốc độ ×0,65 và không làm việc được.
- **Ngất:** mất tối đa 30 xu, tỉnh lại với 40 sức khỏe và thể lực, ở nhà thuốc hoặc trước cửa nhà.
- **Khi offline:** bệnh chỉ tính tối đa 30 phút và không kéo sức khỏe xuống dưới 20.
- **Chế độ thư giãn:** tùy chọn cho người không muốn lo sinh tồn.

### 3.4 Trang phục ✅

- Quần áo có chỉ số giữ ấm, chống nước, thoáng khí, ảnh hưởng trực tiếp tới thân nhiệt và độ ướt.
- Áo liền chiếm luôn ô quần.
- Thay đồ chỉ được khi ở nhà. Có 6 ô lưu bộ đồ.
- Tóc chỉ đổi ở Kéo Vàng Salon. Kiểu và màu đã mở thì đổi lại miễn phí.

### 3.5 NPC

**NPC đi tuần, giao nhiệm vụ** (chỉ ở Sảnh, vị trí là hàm của thời gian nên client và server luôn khớp):

| NPC | Vai trò |
|---|---|
| Ông Mây Trắng | Trưởng làng |
| Bác Cần Câu | Ngư dân lão làng |
| Cô Hoa Nắng | Chủ Ruộng Nắng |

**Chủ quán** (đứng trong tiệm, chỉ có ở client, định nghĩa trong `frontend/src/systems/shopRooms.js`):

- *Sảnh:* Cô Thư Ký Mai, Bà Tám Tạp Hóa, Anh Ba Lưới, Chú Thợ Mộc Tùng, Bác Rèn Lửa, Chị Trang Giấy, Bé Bông, Anh Tí Nị, Chú Mì Sợi, Em Trân Châu, Cô Bơ Sữa, Chị Hướng Dương, Anh Đưa Thư Gió, Ông Cú Mọt Sách, Bé Vani, Bếp Trưởng Sò, Dược Sĩ An, Cô Mây Ngủ.
- *Thành phố:* Bạn Nắng Mai, Anh Sóng Âm, Chị Hạ Vy, Anh Đỉnh Gió, Thợ Cả Kim, Dược Sĩ Minh.

❌ NPC chưa có độ thân thiết, hội thoại phân nhánh hay cốt truyện.

### 3.6 Quái vật

❌ Không có.

### 3.7 Animation ✅

Sinh bằng code lúc chạy trong `pixelChibi.js` và `chibi.js`, khung 48×56 px:

| Hoạt ảnh | Chi tiết |
|---|---|
| Đứng, đi | 4 hướng × 3 khung, 8 khung/giây (5 khi mang nặng) |
| Ngồi | 4 hướng |
| Nằm ngủ | 1 khung |
| Biểu cảm | 11 loại: 7 xã giao (vẫy, mừng, thích, cười, buồn, giận, ngạc nhiên) và 4 sức khỏe (ho, sốt, run, mệt) |
| Vật cầm tay | Giỏ hàng, túi nhỏ, túi lớn |

🟡 Bốn biểu cảm sức khỏe hiện cũng xuất hiện trong thanh biểu cảm của người chơi.

---

## 4. Thế giới game

Có **9 bản đồ ngoài trời**, dạng lưới ký tự trong JSON:

| Mã | Tên | File | Kích thước (ô) | Kiểu |
|---|---|---|---|---|
| `home` | Đảo nhà | `home_island.json` | 44×32 | Riêng từng người |
| `hub` | Sảnh Chính Đảo Kẹo Bông | `world.json` | 64×48 | Chung |
| `city` | Thành phố Mây Xanh | `city.json` | 80×60 | Chung |
| `marsh` | Đầm Sương Lam | `zone_maps.json` | 56×42 | Chung |
| `harbor` | Cảng Hải Đăng | `zone_maps.json` | 56×40 | Chung |
| `sea_shore`, `sea_bay`, `sea_mist`, `sea_deep` | Ven Bờ, Vịnh Ánh Trăng, Quần Đảo Sương Đá, Biển Xa | `zone_maps.json` | 56×42 | Chung, chỉ thấy thuyền của nhau |

### 4.1 Đảo nhà

Nhà chính, Vườn rau (39 ô ruộng), Ao cá, Bến thuyền. Người mới bắt đầu ở đây.

### 4.2 Sảnh Chính

- **Khu vực:** Làng Bông Gòn, Phố Kẹo Ngọt, Phố Mây Hồng, Hồ Ánh Trăng, Rừng Thì Thầm, Núi Mây Xám, Công Viên Đồng Hoa, Bến Thuyền.
- **19 tòa nhà:** Trạm Xe Làng, Nhà Trưởng Làng, Tạp Hóa Làng, Tiệm Cá, Xưởng Mộc, Lò Rèn, Tiệm Sách, Tiệm Thú Cưng, Tiệm Bánh Ngọt, Quán Trà Sữa, Bưu Điện, Thư Viện, Tiệm Đồ Chơi, Quán Mì, Tiệm Hoa, Quán Kem, Khách Sạn Mây, Nhà Hàng Biển, Nhà Thuốc.
- 🟡 Rừng và núi chỉ là cảnh, chưa khai thác được.

### 4.3 Thành phố Mây Xanh

- **Khu vực:** Ga Mây Xanh, Quảng Trường Mây, Công Viên Lá Xanh, Ngõ Kéo Vàng, Phố Mua Sắm, Trung Tâm Mây, Phố Ẩm Thực, Khu Dân Cư, Bờ Sông.
- **Tòa nhà:** Ga Mây Xanh, Lumi Basic, Nova Street, Hana Mode, Atlas Outdoor, Kéo Vàng Salon, Nhà Thuốc Mây Xanh, Bưu Cục Mây (giao hàng), Tiệm Trà Mây (pha trà sữa), Tháp Mây (lên sân thượng ngắm cảnh), cùng 14 nhà cao tầng.

### 4.3b Đầm Sương Lam và biển (Giai đoạn 8A)

- **Đầm:** ao sen, bờ lau, hố sâu giữa đầm, bến đò; chợ nổi, đình, nhà sàn. Lão Ngư Sương giao nhiệm vụ và chỉ mẹo câu. Sương sáng sớm và đêm làm minigame khó hơn một chút. Nước nông lội được nhưng chậm và ướt.
- **Cảng:** Bến Thuê Thuyền, Tiệm Cần Câu, Nhà Thuốc, Quán Gió Biển, bảng dự báo, hải đăng.
- **Biển:** thuê hoặc mua thuyền, chọn vùng, lái tới điểm có phao, thả neo rồi câu. Chi tiết và API: mục "Giai đoạn 8A" trong README.

### 4.4 Cách đi lại

```text
Đảo nhà ◄── thuyền, miễn phí ──► Sảnh Chính ◄── xe buýt 15 xu / tàu 35 xu ──► Thành phố
                                   │  └── đò 25 xu ──► Đầm Sương Lam           │
                                   └── xe ven biển 20 xu ──► Cảng Hải Đăng ◄── tàu 30 xu ──┘
                                                                └── thuyền ──► bốn vùng biển
```

- Không đi thẳng từ đảo nhà tới thành phố.
- Vé hạn 10 phút. Cảnh đi xe buýt 6 giây, tàu 3 giây, bấm để bỏ qua.
- Hết tiền ở nơi nào thì chuyến rẻ nhất về làng cũng miễn phí.
- **Dịch chuyển nhanh** (nút cổng xoáy, phím T): ở đâu cũng bấm được, tới giữa đảo nhà, Sảnh (miễn phí) thành phố (40 xu), cảng (45 xu) hoặc đầm (50 xu), hồi 20 giây. Đang ở ngoài khơi thì không dùng được.

### 4.5 Không gian trong nhà

| Scene | Vai trò |
|---|---|
| `HouseScene` | Trong nhà mình: nhiều tầng, nhiều phòng, có ban công |
| `ShopScene` | Trong tiệm, phòng 10×7 ô. Với server, nhân vật vẫn đứng trước cửa |
| `IslandViewScene` | Xem đảo người khác |
| `RideScene` | Chuyển cảnh xe buýt, tàu |

### 4.6 Thời gian và thời tiết ✅

- Giờ trong game bằng **giờ Việt Nam thực** (UTC+7). Có đêm, bình minh 5–7h, ngày, hoàng hôn 17–19h.
- 4 mùa, mỗi mùa 7 ngày. Nhiệt độ nền: xuân 23 °C, hạ 30, thu 21, đông 8.
- Thời tiết đổi theo khung 60 phút, gồm 4 loại gốc dùng cho luật chơi (nắng, mưa, tuyết, gió lạnh) và 16 kiểu cụ thể:
  - Nắng: nắng đẹp, trời sao, nhiều mây, gió mát, sương mù, nắng gắt (hạ), mưa hoa (xuân), lá vàng bay (thu), sao băng (đêm).
  - Mưa: mưa, mưa phùn, giông bão, mưa cầu vồng. Tuyết: tuyết, bão tuyết. Gió lạnh.
- Kiểu cụ thể chỉ đổi hình ảnh, âm thanh, nhiệt độ và tốc độ bị ướt; ruộng và cá vẫn tính theo loại gốc. Thêm kiểu mới: `data/environment.json` + bảng `KINDS` trong `weatherFx.js`.
- Cây, cỏ, hoa, cây trồng đung đưa theo sức gió của thời tiết (`breeze.js`); có bướm, chim, đom đóm, lá rơi (`wildlife.js`). Máy bật "giảm chuyển động" thì các phần này tắt.
- Tất cả tính từ thời gian và seed nên mọi người thấy giống nhau, không cần lưu database.

---

## 5. Hệ thống chức năng

Mọi mục dưới đây là ✅ trừ khi ghi khác.

### 5.1 Nguyên tắc chung

1. Client gửi ý định kèm vị trí `x, y`.
2. `interaction.begin_action` khóa nhân vật, kiểm tra bản đồ, tốc độ, đường đi và cooldown.
3. Service kiểm tra khoảng cách, tiền, đồ, cấp rồi ghi database.
4. Server trả kết quả, client chỉ hiển thị.

Đồ đi qua `inventory_service`. Tiền đi qua `change_coins`, có ghi sổ cái `currency_transactions`.

### 5.2 Tài khoản

- Đăng ký, đăng nhập, đăng xuất khỏi mọi thiết bị.
- JWT hạn 7 ngày, thu hồi bằng `token_version`. Sai mật khẩu 5 lần thì khóa 5 phút.
- Xác minh email bằng mã 6 số lúc đăng ký và lúc đăng nhập trên máy lạ (`verify_service.py`, `mailer.py`).
- ❌ Chưa có quên mật khẩu và refresh token.

### 5.3 Câu cá

- 64 loài: 27 thường, 21 hiếm, 5 rất hiếm, 11 huyền thoại. Lọc theo điểm câu, giờ, sương và độ sâu cần với tới; mùa, thời tiết, đúng mồi làm dễ gặp hơn.
- Minigame tất định 60 Hz: client gửi nhịp bấm, **server chạy lại cả ván** để biết thắng thua. Cá lớn có pha vùng mạnh: giữ cần lúc đó thì dây căng và có thể đứt.
- Cá có cân nặng và độ tươi riêng, ảnh hưởng giá và chỗ trong túi. Túi không chứa nổi thì cá được thả.
- Thỉnh thoảng vớt được báu vật: rương xu, chai thư, san hô, ngọc trai, nội thất cổ.
- Sổ cá chia 4 khu, có kỷ lục cá nhân và kỷ lục đảo. Giải câu cá nặng nhất chốt mỗi tuần.

| Cần câu | Giá (xu) | Cấp câu cần | Nước | Lực kéo | Sâu | Bán ở |
|---|---|---|---|---|---|---|
| Tre | 0 | – | cả hai | 4 kg | 5 m | có sẵn |
| Sợi Thủy Tinh | 800 | 3 | ngọt | 9 kg | 15 m | Tiệm Cá, Chợ Nổi |
| Carbon | 3.000 | 6 | cả hai | 18 kg | 30 m | Tiệm Cá, Chợ Nổi, Cảng |
| Biển Sóng Xanh | 10.000 | 10 | mặn | 35 kg | 60 m | Cảng |
| Thủy Thủ Bạc | 26.000 | 13 | cả hai | 60 kg | 120 m | Cảng |
| Rồng Nước | chế: 20.000 + vật liệu | 15 | cả hai | 120 kg | 300 m | chế ở Cảng |

Cần gãy thì sửa lại được, không bao giờ mất.

### 5.4 Trồng cây & hoa

| Cây | Thời gian (phút) | Giá hạt | Giá bán | Cấp nông |
|---|---|---|---|---|
| Cà rốt | 20 | 20 | 45 | 1 |
| Lúa | 30 | 15 | 30 | 1 |
| Hướng dương | 45 | 25 | 60 | 1 |
| Tulip hồng | 60 | 30 | 85 | 1 |
| Cà chua | 90 | 35 | 70 | 2 |
| Dâu tây | 120 | 60 | 75 | 3 |
| Bí ngô | 240 | 80 | 320 | 4 |

Giá bán tính cho một đơn vị.

- Quy trình: cuốc → gieo → tưới → gặt. Cây vẫn lớn khi offline.
- Đất ẩm 180 phút sau khi tưới. Đất khô thì lớn chậm còn ×0,35, khô 480 phút thì héo. Mưa tự tưới.
- Cây không phụ thuộc mùa.

### 5.5 Túi đồ và kho

| Balo | Ô | Khối lượng | Giá nâng (xu) |
|---|---|---|---|
| Cấp 1 | 16 | 20 kg | – |
| Cấp 2 | 24 | 40 kg | 600 |
| Cấp 3 | 36 | 80 kg | 2.500 |

- Mỗi ô xếp 50 món. Từ 70% khối lượng là "nặng": tốc độ ×0,75, tốn thể lực ×1,5.
- Nội thất loại tủ (4 loại) dùng làm kho ở nhà.
- Gửi hàng về kho: 10 xu + 2 xu/kg.

### 5.6 Cửa hàng và dịch vụ

- **10 cửa hàng:** tạp hóa, tiệm cá, nội thất, hai nhà thuốc, Lumi, Nova, Hana, Atlas, salon.
- Giỏ hàng giữ giá 15 phút, tối đa 30 món. Rời tiệm thì giỏ bị hủy.
- Tồn kho hằng ngày dùng chung cho mọi người. Có giảm giá theo mùa, hàng luân phiên và phòng thử đồ.
- **19 dịch vụ** ở các quán: đồ ăn uống, khách sạn, hộp quà may mắn...

Một số tòa nhà có tên lớn nhưng chức năng nhỏ 🟡: Lò Rèn chỉ đánh bóng cần câu, Tiệm Thú Cưng chỉ vuốt ve, Bưu Điện không gửi thư, Thư Viện và Tiệm Sách chỉ để tra cứu.

### 5.7 Ăn uống, thuốc, nghỉ ngơi

- Ăn nông sản hồi thể lực. Nấu nông sản hoặc cá ở bếp hồi nhiều hơn và làm ấm người, mỗi lần một nguyên liệu. ❌ Không có công thức.
- 7 loại thuốc giá 10–35 xu, có giới hạn liều. Khám miễn phí.
- Ngồi ghế, nằm giường để hồi thể lực. Vòi sen và bồn tắm dùng được.

### 5.8 Nhà ở

| Mẫu nhà | Giá (xu) | Cấp | Giới hạn nội thất |
|---|---|---|---|
| Nhà gỗ nhỏ | 1.000 | 1 | 25 |
| Nhà cấp 4 | 5.000 | 3 | 45 |
| Nhà hai tầng | Tặng sẵn (niêm yết 14.000) | 6 | 80 |
| Biệt thự | 40.000 | 10 | 160 |

Vì được tặng nhà hai tầng, lựa chọn nâng cấp thực tế duy nhất hiện nay là **biệt thự**.

- 60 món nội thất, 18 danh mục, 4 phong cách, 4 độ hiếm.
- Đổi sàn, giấy tường, ánh sáng, màu tường, mái, hàng rào, hộp thư, biển tên.
- Hoàn tác/làm lại, 3 ô lưu bố cục, bán lại 50% giá, xem trước khi nâng cấp.
- Điểm độ đẹp dùng cho thành tựu và bảng xếp hạng.
- Thiết bị cố định có 7 loại; tương tác được gồm bếp, vòi sen, bồn tắm và cầu thang.
- **Ai vào được nhà** do chủ nhà chọn: riêng tư, chỉ bạn bè (mặc định) hoặc công khai (`house_service.can_view`). Khách thấy nhau theo tầng, chat, thả tim, viết lưu bút; không mở kho, không dời đồ. Đổi quyền hoặc hủy kết bạn thì khách được đưa ra ngoài ngay (`hub.evict`).

### 5.9 Nhiệm vụ và thành tựu

Mỗi NPC giao 2 việc/ngày, chọn từ 20 mẫu, làm mới lúc 0h. Phải gặp NPC để nhận việc và nhận thưởng.

| Nhóm nhiệm vụ | Nội dung |
|---|---|
| Câu cá | Cá bất kỳ, cá hồ, cá biển, cá hiếm; cá đầm, ếch, ao sen; gần bờ, biển xa; ra khơi; vớt báu vật |
| Làm nông | Gieo 4 hạt; thu 5 nông sản; thu 3 cà rốt |
| Kinh tế | Bán 5 nông sản; kiếm 300 xu; mua 1 nội thất |
| Xã hội | Ngắm 1 đảo; gửi 3 tin nhắn |

18 thành tựu, gồm 4 thành tựu đủ bộ cá từng khu, Tay săn báu vật, Con cá để đời, Cần thủ tập sự, Ngư dân lão luyện, Truyền thuyết mặt hồ, Nhà sưu tầm, Bàn tay xanh, Phú ông, Có nhà có cửa, Kiến trúc sư tí hon, Người thân thiện, Người được việc.

5 bảng xếp hạng: xu, Tổng, Câu cá, Trồng cây & hoa, độ đẹp nhà.

### 5.10 Realtime và xã hội

- WebSocket `/ws`, 20 Hz. Chỉ gửi người trong bán kính 640 px. Nội suy 60 ms.
- Di chuyển sai luật bị kéo về, vi phạm nhiều thì bị ngắt kết nối.
- Chat theo khu vực ở Sảnh, chung toàn thành phố. Không chat được ở đảo nhà. Có lọc từ cấm và chống spam.
- Bạn bè: gửi lời mời theo tên, chấp nhận, xóa. ❌ Chưa có chat riêng.
- Trang cá nhân (`profile_service.py`, `profilePanel.js`, số liệu ở `data/profile.json`): nhân vật xoay được, trạng thái, lời giới thiệu, màu và nền thẻ, góc khoe 4 món (thành tựu hoặc cá), thống kê, kỹ năng, thành tựu; ẩn được từng phần. Mở bằng ảnh đại diện, phím P, menu điện thoại, hoặc bấm tên trong danh sách online, bạn bè, xếp hạng, hoặc chạm vào người chơi khác.

### 5.11 Quản trị

- Trang `/admin`: thống kê, khóa tài khoản, sửa xu/EXP/cấp (từng loại kinh nghiệm), đổi mật khẩu, xóa, tặng quà, đăng thông báo, nhật ký.
- **Thông báo và hộp quà:** bảng ở Sảnh, nút 📢 (phím N) và khung chat; quà chờ tới khi người chơi bấm nhận.
- Dòng lệnh: `python -m app.cli` (chạy trong `backend/`).

---

## 6. Đồ họa và âm thanh

### 6.1 Đồ họa

- **Gần như toàn bộ hình vẽ bằng code** trên lưới pixel lúc chạy, không dùng tileset ảnh.
- Chỉ có 3 ảnh PNG trong game: `frontend/assets/clothing/{backpack,beanie,scarf}.png`.
- `model/` có 2 ảnh tham khảo phong cách, game **không** nạp. Ảnh có động tác chạy và nhảy nhưng game chưa có.

| Loại hình | File (trong `frontend/src/systems/`) |
|---|---|
| Công cụ vẽ pixel | `pixelKit.js` |
| Nhân vật | `pixelChibi.js`, `chibi.js` |
| Mặt đất, cây, đá | `terrain.js`, `pixelProps.js` |
| Nhà, sân, phòng | `houseArt.js`, `yardArt.js`, `roomArt.js` |
| Nội thất | `furnitureArt.js` |
| Tiệm, thành phố | `shopArt.js`, `cityArt.js` |
| Vật phẩm, cây trồng, nút | `itemArt.js`, `cropTextures.js`, `uiIcons.js` |

**Hiệu ứng:** bụi chân, nước bắn, chữ nổi, vung dụng cụ, lớp phủ ngày/đêm, mưa, tuyết, gió, đèn đêm.

**Giao diện:** DOM + CSS phủ trên canvas (`frontend/src/ui/styles.css`), hỗ trợ điện thoại.

### 6.2 Âm thanh

- `audio.js` tổng hợp hiệu ứng bằng Web Audio: bước chân, cuốc, tưới, gặt, câu cá, xu, lên cấp, tiếng mưa...
- `songs.js` + `music.js`: nhạc nền viết riêng, phát bằng Web Audio. Bài ban ngày (bossa nova) và bài chiều tối/đêm (hát ru), tự đổi theo giờ trong game; bật/tắt và chỉnh âm lượng trong Cài đặt.
- ❌ Không có file âm thanh, chưa có tiếng gió/tuyết.

---

## 7. Công nghệ

| Phần | Công nghệ |
|---|---|
| Ngôn ngữ | Python 3.11+, JavaScript (ES modules), HTML, CSS |
| Game engine | Phaser 3.80.1, tải từ CDN (**cần mạng**) |
| Backend | FastAPI 0.115.6, Uvicorn 0.32.1 |
| Database | SQLite (dev), PostgreSQL 16 (production) |
| ORM / migration | SQLAlchemy 2.0.36, Alembic 1.14.0 |
| Kiểm tra dữ liệu | Pydantic 2.10.3 |
| Bảo mật | PyJWT 2.10.1, bcrypt 4.2.1 |
| Kiểm thử | pytest 8.3.4, httpx 0.28.1, Playwright 1.65.3 |
| Triển khai | Docker, docker-compose, Render, Nginx + systemd |

### Chạy game

- **Windows:** mở `ChayGame.bat`, sau đó vào `http://localhost:8000`.
- **Lập trình viên:** xem `README.md`. Một lệnh chạy cả backend lẫn frontend, database tự migrate khi khởi động.
- **Test:** trong `backend/`, chạy `.venv\Scripts\python.exe -m pytest`.
- **Cấu hình:** qua biến môi trường hoặc `.env`. Production bắt buộc đặt `SECRET_KEY` từ 32 ký tự. Không commit `.env`.

---

## 8. Cấu trúc dự án

```text
gamesimulator online/
├── backend/
│   ├── app/
│   │   ├── main.py         # Khởi động FastAPI, phục vụ frontend
│   │   ├── config.py       # Cấu hình từ biến môi trường
│   │   ├── database.py     # Kết nối database
│   │   ├── cli.py          # Lệnh quản trị
│   │   ├── models/         # Bảng database (29 bảng)
│   │   ├── schemas/        # Kiểu dữ liệu vào/ra API
│   │   ├── routers/        # Endpoint REST /api/v1
│   │   ├── services/       # LUẬT CHƠI, sửa gameplay ở đây
│   │   └── websocket/      # hub.py: realtime, chat
│   ├── alembic/            # 18 migration
│   ├── tests/              # Test backend
│   └── e2e/                # Test giao diện Playwright
├── data/                   # 26 JSON: bản đồ, số liệu, vật phẩm
├── frontend/
│   ├── index.html, admin.html
│   ├── assets/clothing/    # 3 ảnh quần áo
│   └── src/
│       ├── main.js
│       ├── api/client.js   # Gọi REST
│       ├── scenes/         # 8 scene Phaser
│       ├── systems/        # Vẽ hình, va chạm, mạng, âm thanh
│       ├── ui/             # Cửa sổ, HUD, CSS
│       └── admin/          # Trang quản trị
├── deploy/                 # Nginx, systemd
├── model/                  # Ảnh tham khảo
├── ChayGame.bat            # Chạy nhanh trên Windows
├── Dockerfile, docker-compose.yml, render.yaml
├── ASSET_SPEC.md           # Quy cách ảnh PNG quần áo
└── README.md
```

### Muốn sửa gì thì tìm ở đâu

| Việc | File chính |
|---|---|
| Chỉnh giá, tốc độ, tỉ lệ | `data/*.json` (kiểm tra bởi `services/game_data.py`) |
| Câu cá | `fishing_service.py`, `systems/fishing.js` |
| Làm nông | `farming_service.py`, `systems/farmView.js` |
| Nhà, nội thất | `house_service.py`, `scenes/HouseScene.js` |
| Sức khỏe, bệnh | `vitals_sim.py`, `vitals_service.py` |
| Cửa hàng | `basket_service.py`, `shop_service.py`, `ui/storePanel.js` |
| Nhiệm vụ | `progress_service.py`, `data/quests.json` |
| Thế giới ngoài trời | `scenes/WorldScene.js`, `systems/worldRenderer.js` |
| Realtime, chat | `websocket/hub.py`, `systems/net.js` |

### Các cặp file phải sửa đồng bộ

| Backend | Frontend | Hậu quả nếu lệch |
|---|---|---|
| `fishing_sim.py` | `fishingSim.js` | Client thấy thắng, server tính thua |
| `house_rules.py` | `houseRules.js` | Đặt nội thất bị từ chối |
| `npc_service.py` | `npcs.js` | Không nói chuyện được với NPC |
| `movement.py` | `collision.js` | Nhân vật bị kéo lùi |

---

## 9. Tiến độ

### 9.1 ✅ Hoàn thành

- Tài khoản, nhân vật, ngoại hình, cấp độ và kỹ năng
- 9 bản đồ, đi lại, đầm lầy và chuyến ra khơi, ngày/đêm, mùa, thời tiết
- Câu cá, làm nông, túi đồ, kho, mua bán
- Nhà nhiều phòng, nội thất, trang trí
- Thể lực, thân nhiệt, bệnh, thuốc
- Quần áo, phòng thử đồ, salon
- Nhiệm vụ hằng ngày, thành tựu, bảng xếp hạng
- Nhiều người chơi realtime, chat, bạn bè, ngắm đảo
- Trang quản trị, triển khai, giao diện điện thoại

### 9.2 🟡 Dở dang hoặc mã cũ

| Hạng mục | Hiện trạng |
|---|---|
| Chặt cây, đào mỏ | Chỉ có số liệu thể lực (5 và 6), chưa có gameplay |
| Mua lô đất | Mã cũ: giao diện `openLotPanel` còn, server luôn trả `HOUSE_INCLUDED` và không có lô |
| Lò Rèn, Thú Cưng, Bưu Điện, Thư Viện | Có tòa nhà, chức năng rất nhỏ (mục 5.6) |
| Biểu cảm sức khỏe | Lẫn trong thanh biểu cảm người chơi |
| README | Có chỗ lỗi thời: màu tóc cơ bản miễn phí, nội suy 120 ms, cấu trúc thư mục giai đoạn 1 |

### 9.3 ❌ Chưa có

- Cốt truyện, tình cảm NPC, hội thoại phân nhánh
- Chiến đấu, quái vật
- Chế tạo, công thức nấu ăn
- Nuôi thú, chăn nuôi
- Giao dịch giữa người chơi, gửi thư, chat riêng
- Sự kiện theo mùa, cây theo mùa
- Chạy và nhảy
- Quên mật khẩu
- Chạy nhiều process, chơi không cần mạng

---

## 10. Định hướng phát triển

> Đây là **đề xuất**, không phải tính năng đã có hay kế hoạch đã được chủ dự án duyệt.

### Ưu tiên 1: Dọn nền tảng

1. ~~Quyết định số phận tính năng thăm nhà.~~ Đã mở theo quyền chủ nhà chọn (17/12/2026).
2. Gỡ luồng mua lô đất.
3. Cập nhật `README.md` cho khớp code.
4. Đưa Phaser vào dự án để không phụ thuộc CDN.
5. Tách 4 biểu cảm sức khỏe khỏi thanh biểu cảm.

### Ưu tiên 2: Dùng những gì đã có sẵn

1. **Chặt cây, đào mỏ** ở Rừng Thì Thầm và Núi Mây Xám: đã có khu vực và số liệu thể lực.
2. **Chế tạo, công thức nấu ăn:** đã có Lò Rèn, Xưởng Mộc và bếp.
3. **Cây theo mùa:** hệ thống mùa đã chạy.
4. **Bưu Điện gửi thư, chat riêng:** đã có danh sách bạn bè.
5. **Nuôi thú cưng:** đã có tiệm.

### Ưu tiên 3: Chiều sâu nội dung

1. Độ thân thiết và chuỗi nhiệm vụ cho 3 NPC, thêm NPC ở thành phố.
2. Cốt truyện mở đầu.
3. Nhạc nền riêng cho từng khu vực và thời tiết (đã có theo ngày/đêm).
4. Cân bằng lại nhà: người mới đã có nhà hai tầng nên hai mẫu nhà đầu không có tác dụng.

### Ưu tiên 4: Mở rộng

1. Chuyển rate limit, cooldown và realtime sang Redis để chạy nhiều process.
2. Tách các file lớn: `HouseScene.js` (1.669 dòng), `game_data.py` (1.526), `WorldScene.js` (1.252).
3. Quên mật khẩu.

### Quy tắc khi làm tiếp

- Luôn để server quyết định kết quả.
- Số liệu cân bằng đặt trong `data/`, không viết cứng trong code.
- Đổi bảng database phải thêm migration Alembic.
- Sửa một bên của cặp file đồng bộ thì sửa cả bên kia.
- Chạy `pytest` trước khi commit, chạy đúng 1 process.
