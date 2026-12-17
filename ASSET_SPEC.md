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

# Hình cá, đồ câu và báu vật (Giai đoạn 8B)

Đã vẽ đủ bằng code, **không cần tự tạo ảnh nào**. Code ở `frontend/src/systems/itemArt.js` (cá, mồi, cần, phụ kiện, báu vật) và `furnitureArt.js` (nội thất cổ).

Muốn thay bằng PNG thì vẽ đúng tên và kích thước dưới đây: nền trong suốt, viền tối 1px, sáng từ trên trái, cá quay đầu sang phải. Một hình dùng cho cả biểu tượng túi đồ lẫn con cá cầm trên tay. Game **chưa** tự nạp các file này, cần thêm bước nạp.

| Tên | Kích thước (px) | Dùng cho |
|---|---|---|
| `fish_koi_ngu_sac` | 24×24 | Cá Koi Ngũ Sắc |
| `fish_tre_dam` | 24×24 | Cá Trê Đầm |
| `fish_luon_dam` | 24×24 | Lươn Đầm |
| `fish_chinh_dam` | 24×24 | Cá Chình Đầm |
| `fish_ech_ao` | 24×24 | Ếch Ao Mập |
| `fish_rua_dam` | 24×24 | Rùa Đầm |
| `fish_tom_dat` | 24×24 | Tôm Đất |
| `fish_oc_dam` | 24×24 | Ốc Đầm |
| `fish_bong_sen` | 24×24 | Cá Bống Sen |
| `fish_rua_vang` | 24×24 | Rùa Vàng Cổ |
| `fish_bac_ma` | 24×24 | Cá Bạc Má |
| `fish_muc_ong` | 24×24 | Mực Ống |
| `fish_tom_hum` | 24×24 | Tôm Hùm Đá |
| `fish_map_con` | 24×24 | Cá Mập Vây Nhỏ |
| `fish_muc_khong_lo` | 24×24 | Mực Khổng Lồ |
| `fish_sua_sang` | 24×24 | Sứa Phát Sáng |
| `fish_ca_trang` | 24×24 | Cá Trăng Đỏ |
| `fish_rua_bien` | 24×24 | Rùa Biển Cổ |
| `fish_thuy_quai` | 24×24 | Bé Sóng Ngầm Mộng Mơ |
| `bait_cricket` | 24×24 | Dế Đầm |
| `bait_lotus_seed` | 24×24 | Hạt Sen Ủ |
| `bait_squid_strip` | 24×24 | Mực Cắt Sợi |
| `bait_minnow` | 24×24 | Mồi Cá Nhỏ |
| `bait_lure` | 24×24 | Mồi Giả Lông Vũ |
| `bait_moonlight` | 24×24 | Mồi Ánh Trăng |
| `rod_1` | 24×24 | Cần Tre (cần lúc câu vẽ bằng code theo màu ở `RODS`) |
| `rod_2` | 24×24 | Cần Sợi Thủy Tinh (cần lúc câu vẽ bằng code theo màu ở `RODS`) |
| `rod_3` | 24×24 | Cần Carbon (cần lúc câu vẽ bằng code theo màu ở `RODS`) |
| `rod_4` | 24×24 | Cần Biển Sóng Xanh (cần lúc câu vẽ bằng code theo màu ở `RODS`) |
| `rod_5` | 24×24 | Cần Thủy Thủ Bạc (cần lúc câu vẽ bằng code theo màu ở `RODS`) |
| `rod_6` | 24×24 | Cần Rồng Nước (cần lúc câu vẽ bằng code theo màu ở `RODS`) |
| `tackle_line_1` | 24×24 | Dây Cước Bện |
| `tackle_line_2` | 24×24 | Dây Chịu Lực |
| `tackle_line_3` | 24×24 | Dây Tơ Rồng |
| `tackle_float_1` | 24×24 | Phao Lông Ngỗng |
| `tackle_float_2` | 24×24 | Phao Dạ Quang |
| `tackle_net_1` | 24×24 | Lưới Nhỏ |
| `tackle_cooler_1` | 24×24 | Thùng Đá Đeo Vai |
| `tackle_cooler_2` | 24×24 | Thùng Đá Tuyết |
| `treasure_old_chest` | 24×24 | Rương Cũ |
| `treasure_bottle` | 24×24 | Chai Thư |
| `treasure_coral` | 24×24 | San Hô Hồng |
| `treasure_pearl` | 24×24 | Ngọc Trai |
| `treasure_antique` | 24×24 | Đồ Cổ Chìm |
| `treasure_dragon_scale` | 24×24 | Vảy Rồng Nước |
| `furn_binh_gom_co` | 32×44 | Bình gốm cổ |
| `furn_mo_neo_co` | 32×44 | Mỏ neo cổ |
| `furn_den_vo_oc` | 32×42 | Đèn vỏ ốc |
| `furn_be_ca_canh` | 64×56 | Bể cá cảnh |

Áo phao (`life_vest`) theo quy cách ảnh quần áo ở đầu file. Động tác giơ cá khoe dùng lại khung "Nhảy mừng" 48×56, con cá là hình riêng đặt trên đầu nên không cần khung mới.
