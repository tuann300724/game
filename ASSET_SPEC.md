# Quy cách ảnh quần áo

## Thêm một món

1. Thêm một dòng vào `data/clothing.json`.
2. Thả PNG vào `frontend/assets/clothing/`, đúng tên ghi ở `layer`.
3. Khởi động lại server. Không cần sửa code.

Chưa có PNG thì game vẽ món đó bằng code theo `art`. Không có cả hai thì dùng dáng cơ bản.

## File PNG

Một file 144×168 px, nền trong suốt, gồm 9 khung 48×56:

| | Cột 1: đứng | Cột 2: bước 1 | Cột 3: bước 2 |
|---|---|---|---|
| **Hàng 1: nhìn xuống** | | | |
| **Hàng 2: nhìn trái** | | | |
| **Hàng 3: nhìn lên** | | | |

- Hướng phải là hàng 2 lật gương.
- Điểm ảnh có alpha từ 128 là đặc, dưới mức đó bị bỏ. Không khử răng cưa.
- Vẽ cho dáng người `normal`. Dáng khác được kéo ngang tự động, trừ đồ đội đầu.
- Không tự vẽ nhún người: game dịch áo, mũ, phụ kiện theo nhịp bước. Quần và giày thì không dịch, nên vẽ chân bước ở cột 2 và 3.
- Đáy bàn chân ở y = 53 trong mỗi khung.
- Xem mẫu: `beanie.png`, `scarf.png`, `backpack.png`.
- Chỉ dùng thiết kế và thương hiệu hư cấu, không dùng logo thật.

## Các trường trong `clothing.json`

| Trường | Ý nghĩa |
|---|---|
| `id` | Chữ thường và `_`, không trùng món khác, tối đa 16 ký tự |
| `type` | `outfit`, `bottom`, `shoes`, `headwear`, `accessory` |
| `shop` | Id tiệm trong `data/shops.json` |
| `gender` | `unisex`, `female`, `male` (gợi ý hiển thị) |
| `price`, `rarity`, `daily_stock` | Giá gốc, độ hiếm, số lượng mỗi ngày |
| `seasons` | Mùa bày bán; `[]` là quanh năm |
| `insulation`, `waterproof`, `breathability` | Giữ ấm, chống nước (%), thoáng mát |
| `weight_kg` | Khối lượng, chỉ để hiển thị |
| `icon`, `layer` | Emoji và tên file PNG |
| `art` | Cách vẽ khi chưa có PNG (bảng dưới) |

| Loại | `art` |
|---|---|
| `outfit` | `base`: `tee`, `hoodie`, `knit`, `puffer`, `raincoat`…; `accent`: màu viền. Màu áo theo màu người chơi chọn |
| `bottom` | `kind`: `pants`, `shorts`, `skirt`; `color`, `cuff`, `stripe`, `plaid` |
| `shoes` | `color`, `accent`, `tall` (bốt cao) |
| `accessory` | `over: "head"` để vẽ đè lên tóc |

# Quy cách hình trong nhà

Không có file PNG: mọi món vẽ bằng code, ô lưới 32×32px. Đồ đạc và thiết bị ở `frontend/src/systems/furnitureArt.js`; sàn, tường, cửa, lan can ở `roomArt.js`.

| Nhóm | Hình |
| --- | --- |
| Thiết bị cố định (3 kiểu màu mỗi loại) | bếp nấu, bồn rửa, bồn cầu, bồn rửa mặt, vòi sen, bồn tắm, cầu thang lên và xuống |
| Đồ bếp | tủ lạnh, tủ lạnh hồng, bàn bếp, kệ gia vị |
| Đồ phòng tắm | tủ gương, giá khăn, bồn tắm vịt |
| Ban công | ghế xếp, bàn xếp, chậu hoa |
| Kiến trúc | cửa phòng đóng/mở, khung trên cửa, lan can, tường gạch men, sàn gạch bếp, sàn gạch phòng tắm, sàn ban công |

# Hình của Đầm Sương Lam, Cảng Hải Đăng và biển (Giai đoạn 8A)

Đã vẽ đủ bằng code, **không cần tự tạo ảnh nào**. Ô lưới 32×32px, 1 điểm ảnh = 1 đơn vị bản đồ, lọc nearest, viền tối 1px, sáng từ trên trái, neo giữa cạnh đáy. Code ở `frontend/src/systems/zoneArt.js`; mặt nước và cầu gỗ ở `terrain.js`; cá ở `itemArt.js`.

Muốn thay bằng ảnh PNG sau này thì vẽ đúng tên và kích thước dưới đây, nền trong suốt. Game **chưa** tự nạp các file này, cần thêm bước nạp.

| Tên | Kích thước (px) | Ô trên bản đồ | Dùng cho |
|---|---|---|---|
| `bamboo_0`, `bamboo_1` | 44×84 | `b` 1×1 | Bụi tre |
| `reed_0`, `reed_1` | 36×46 | `e` 1×1 | Lau sậy |
| `lotus_0` … `lotus_4` | 34×30 | `l` 1×1 | Lá sen, hoa sen |
| `moss_rock_0`, `moss_rock_1` | 38×30 | `y` 1×1 | Đá rêu |
| `pavilion` | 120×116 | 3×2 | Đình Vọng Sương |
| `stilt_<tên>` | 140×114 | 4×2 | Nhà sàn, Bến Đò, Chợ Nổi |
| `prop_lantern` | 26×62 | 1×1 | Đèn lồng |
| `prop_sampan` | 78×34 | 2×1 | Xuồng mui lá |
| `lighthouse` | 116×214 | 3×3 | Hải đăng (chùm sáng quay vẽ riêng) |
| `prop_sea_board` | 60×62 | 1×1 | Bảng dự báo biển |
| `prop_ice_crate` | 36×32 | 1×1 | Thùng đá |
| `prop_barrel` | 28×36 | 1×1 | Thùng gỗ |
| `boat_rowboat` | 58×44 | – | Thuyền thúng (mọi hướng) |
| `boat_motorboat_side` · `_up` · `_down` | 82×48 · 40×70 · 40×70 | – | Thuyền máy (trái = lật ngang) |
| `boat_trawler_side` · `_up` · `_down` | 112×84 · 58×100 · 58×100 | – | Tàu lớn |
| `reef_0`, `reef_1` | 36×30 | `x` 1×1 | Đá ngầm |
| `sea_buoy` | 22×40 | – | Phao báo đàn cá |
| `fish_<id>` (18 loài mới) | 24×24 | – | Biểu tượng cá |

Ô nền vẽ liền mạch, không có file tileset: `=` cầu gỗ, `d` nước đục, `s` nước nông, `l` ao sen, `q` bến thuyền, `~` biển nông/sâu tự chuyển màu theo khoảng cách tới bờ, sóng vỗ bằng shader. NPC (Lão Ngư Sương, chủ tiệm mới) ghép từ bộ phận nhân vật 48×56 có sẵn.
