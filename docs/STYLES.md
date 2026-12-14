# Style trình bày lời giải

Nam chốt ngày 2026-12-15: bài lời văn cho chọn nhiều style trình bày
khác nhau cho thú vị, dựa trên cách học sinh Việt Nam, Mỹ, Trung Quốc
và Nhật Bản trình bày thật. Mỗi style giữ link tham chiếu tới vài URL
công khai có lời giải phù hợp với tên style. Style chỉ đổi cách trình
bày; số, phương trình và kết luận vẫn lấy từ vết lời giải của script,
LLM không được đổi nội dung toán khi đổi style.

## 1. `vn-sgk` — Việt Nam chuẩn sách giáo khoa

Cấu trúc: **Lời giải:** Gọi x (đơn vị) là đại lượng cần tìm, kèm điều
kiện của ẩn. Biểu diễn các đại lượng còn lại theo x. "Theo đề bài, ta
có phương trình:" rồi giải bằng chuỗi biến đổi tương đương `⇔`. Đối
chiếu điều kiện, ghi "(thỏa mãn)" hoặc loại. Kết bằng "Vậy:" hoặc
"Đáp số:" kèm đơn vị. Đây là khuôn 3 bước lập phương trình, giải
phương trình, trả lời của chương trình lớp 8.

Tham chiếu:

- https://Vietjack.com/toan-lop-8/bai-6-7-giai-bai-toan-bang-cach-lap-phuong-trinh.jsp
- https://lop8.net/giao-an-dai-so-lop-8-tiet-50-bai-6-giai-toan-bang-cach-lap-phuong-trinh-dang-truong-giang-30390/

## 2. `vn-bang` — Việt Nam lập bảng phân tích

Cấu trúc: trước lời giải có bảng phân tích các đại lượng theo trạng
thái, ví dụ cột "trước kia / sau khi thêm", "vận tốc / thời gian /
quãng đường", điền biểu thức chứa x vào từng ô, rồi mới viết lời giải
như style `vn-sgk`. Hợp bài chuyển động, công việc chung riêng, tỉ lệ,
tuổi, giá sách. Bảng do hệ thống dựng từ dữ kiện LLM lập, học sinh
nhìn bảng là thấy phương trình từ đâu ra.

Tham chiếu:

- https://www.slideshare.net/slideshow/chuyen-de-giai-bai-toan-bang-cach-lap-phuong-trinh-lop-8/137089589
- https://Vietjack.com/toan-lop-8/bai-6-7-giai-bai-toan-bang-cach-lap-phuong-trinh.jsp

## 3. `us-balance` — Mỹ cân bằng hai vế, ghi lý do bên phải

Cấu trúc: mở đầu **Given / Find** (đã cho / cần tìm). Mỗi dòng một
phép biến đổi, dấu bằng căn thẳng cột, ghi chú ngắn bên phải dòng nói
phép đó là gì, ví dụ "Subtract 6 from both sides" (trừ 6 ở cả hai
vế). Tư duy cốt lõi là cân thăng bằng: làm gì một vế phải làm y hệt
vế kia, không dùng mẹo "chuyển vế đổi dấu" mà không nói lý do. Kết
bằng đáp án đóng khung và dòng **Check** thay nghiệm vào đề gốc.

Tham chiếu:

- https://danielsawyers.com/how-to-show-work-in-math
- https://gradeeight.mrpolsky.com/math/linear-relations/solving-equations.html
- https://mathbyfirstprinciples.org/pre-algebra/intro-to-algebra/one-step-equations/

## 4. `us-tiles` — Mỹ mô hình trực quan

Cấu trúc: diễn giải bằng mô hình cân hoặc thẻ đại số (algebra tiles)
trước khi viết ký hiệu: mỗi hạng tử là một vật trên đĩa cân, phép
biến đổi là thêm/bớt vật ở cả hai đĩa. Hợp học sinh mới học phương
trình hoặc hay sai dấu khi chuyển vế. Trên web style này hiển thị
thanh cân hai vế cập nhật theo từng bước của vết lời giải.

Tham chiếu:

- https://master.ck12.org/flx/show/pdf/user%3A9fb876ca0275/Modeling-Equations-with-Variables-on-Both-Sides-A-2_l_v4_lja_s1.pdf
- https://gradeeight.mrpolsky.com/math/linear-relations/solving-equations.html

## 5. `cn-chuan` — Trung Quốc chuẩn điểm chấm

Cấu trúc: mở đầu bằng chữ **解：** (Giải:). Mỗi phép biến đổi gọi đúng
tên và đứng một dòng riêng theo thứ tự cố định: khử mẫu, bỏ ngoặc,
chuyển vế, gộp hạng tử đồng dạng, hệ số hoá thành 1. Bài bậc hai ghi
rõ a, b, c và biệt thức Δ trước công thức nghiệm, nghiệm ghi x1, x2.
Bài phân thức và căn thức bắt buộc có bước **检验** (kiểm nghiệm) viết
thành câu đầy đủ. Bài lời văn theo 5 bước đọc đề, tìm quan hệ bằng
nhau, lập phương trình, giải, đáp, và câu **答：** (Đáp:) cuối bài
kèm đơn vị. Style này tối ưu cho chấm điểm từng bước: thiếu bước nào
mất điểm bước đó.

Tham chiếu:

- https://www.renrendoc.com/paper/529466998.html
- https://zy.21cnjy.com/26957503

## 6. `jp-tochu` — Nhật Bản vở ghi bước trung gian

Cấu trúc: chép nguyên đề, căn dấu bằng thẳng cột dọc, mỗi dòng chỉ
một biến đổi, ghi chú nhỏ bên phải dòng là phép gì, chừa cột phải để
viết phép kiểm tra lại. Điểm khác biệt: bước đã thành thạo được phép
bỏ qua, chỉ bắt buộc viết chỗ dễ sai như bỏ ngoặc, chuyển vế, khử
phân số. Trình bày như trang vở học sinh Nhật: thoáng, ít chữ, nhiều
khoảng trắng, đáp án cuối ghi thành câu đầy đủ kèm đơn vị.

Tham chiếu:

- https://manamon-juku.com/2026/12/10/tochushiki-kakanai/
- https://bennkyou-jyuken.com/entry/2025/12/08/082657

## Quy tắc dùng style

1. Mặc định `vn-sgk`. Học sinh đổi style bất cứ lúc nào, kể cả giữa
   chừng; đổi style chỉ trình bày lại cùng một vết lời giải.
2. Hai model giải thích song song (mục cài đặt trong RULES.md) dùng
   cùng một style tại một thời điểm để so sánh công bằng, trừ khi học
   sinh chủ động chọn khác nhau cho từng bên.
3. Style không bao giờ được thêm số, thêm bước hay đổi kết luận.
   Kiểm tra số lạ trong lời giảng áp dụng cho mọi style.
