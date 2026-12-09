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
