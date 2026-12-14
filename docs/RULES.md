# Quy tắc của repo highschool-equation

Nam chốt ngày 2026-12-15. Đây là quy tắc vận hành sản phẩm, mọi code,
prompt và giao diện phải tuân theo.

## 1. Phân vai máy và LLM

1. Script tất định là nơi chịu trách nhiệm đúng sai. Script giải được
   thì đó là đường tốt nhất: LLM chỉ giảng lại vết lời giải từng bước
   đã kiểm chứng, không tự tính, không sinh số mới.
2. Bài toán có lời văn: LLM đưa bài toán về phương trình chuẩn (đặt
   ẩn, nêu ý nghĩa và điều kiện của ẩn, lập phương trình), rồi script
   giải phương trình đó như trên.
3. Script không giải được: LLM phải bộc lộ rõ với học sinh là nó đang
   cố thử giải, không được trình bày như lời giải chắc chắn. LLM tìm
   cách giải, đề xuất nghiệm ứng viên, rồi dùng tool tất định để kiểm
   chứng các nghiệm đó bằng cách thay vào phương trình gốc.
4. Nghiệm ứng viên qua kiểm chứng thì mới công bố, kèm nhãn bộc lộ ở
   mục 2. Không qua thì thử lại với tham số khác, ví dụ temperature
   khác, trong giới hạn số lần thử đã cài đặt. Hết lượt mà chưa qua
   kiểm chứng thì nói thẳng là chưa giải được, không công bố nghiệm
   chưa kiểm chứng như đáp án.

## 2. Nhãn bộc lộ mức tin cậy

Mọi lời giải hiển thị cho học sinh mang một trong ba nhãn:

1. **Máy giải, đã kiểm chứng**: script giải trọn và thay nghiệm vào đề
   gốc đạt. Đây là mức cao nhất.
2. **LLM thử giải, nghiệm đã kiểm chứng**: script không giải trọn
   được, LLM đề xuất nghiệm và tool tất định đã thay vào đề gốc đạt.
   Lưu ý bắt buộc ghi kèm: kiểm chứng thay nghiệm chỉ chứng minh các
   nghiệm nêu ra là đúng, không chứng minh đã đủ mọi nghiệm. Ví dụ
   phương trình có 4 nghiệm mà LLM chỉ tìm ra 2 nghiệm đúng thì cả 2
   đều qua kiểm chứng nhưng tập nghiệm vẫn thiếu.
3. **Chưa kiểm chứng được**: không công bố như đáp án; chỉ hiển thị
   quá trình thử nếu học sinh muốn xem, kèm cảnh báo rõ.

Với bài lời văn còn một lớp rủi ro riêng: phương trình LLM lập có thể
sai so với đề bài dù script giải đúng phương trình đó. Vì vậy bước lập
phương trình phải hiển thị cho học sinh thấy ẩn là gì, điều kiện gì và
phương trình nào, để đối chiếu với đề trước khi tin kết quả.

## 3. Môi trường chạy

1. Web tại **vung.daydemy.com**, chủ yếu chạy ở front end vì
   TypeScript/JavaScript của bộ giải chạy được ngay trong trình duyệt
   của học sinh. Bài script giải được thì không cần backend, không cần
   LLM, trả lời tức thì và miễn phí.
2. Backend dùng skill **cloudflare-muse-vm-wake**
   (`~/workspace/custom-skills/cloudflare-muse-vm-wake`): Cloudflare
   đứng trước, VM của Muse làm backend, tự hồi phục khi VM bị thay.
   Backend chỉ cần khi phải gọi LLM hoặc giữ khoá API phía máy chủ.
3. Khi cần LLM, giao diện cho người dùng 2 lựa chọn:
   - **Inkling 2 Mini** (bản miễn phí trên Tinker).
   - **Muse LLM của Ku**.
   Khoá API và thông tin đăng nhập không bao giờ nằm ở front end.

## 4. Ngôn ngữ và phạm vi

1. Chỉ TypeScript/JavaScript, cấm Python trong repo này.
2. Phạm vi đảm bảo đúng: phương trình một ẩn thuộc các dạng đã hỗ trợ.
   Ngoài phạm vi thì báo rõ và đi theo mục 1.3, không bịa bước.
3. Sinh đề chuẩn là sinh ngược từ nghiệm cộng cổng kiểm chứng vòng
   tròn trên đề in ra; chưa qua cổng thì không đóng băng bộ đề.

## 5. Cài đặt đã chốt (Nam, 2026-12-15)

1. **Cả 2 model cùng giải thích.** Khi kích hoạt lần đầu cho một bài,
   người dùng có sẵn 2 lời giải thích cạnh nhau (side-by-side):
   Inkling 2 Mini và Muse. Sau đó mới rẽ nhánh: người dùng hỏi riêng
   bên nào thì cuộc trò chuyện tiếp tục với bên đó. Hai bên giảng cùng
   một vết lời giải của script và cùng một style tại một thời điểm để
   so sánh công bằng.
2. **Thử lại tối đa 3 lần** khi nghiệm ứng viên không qua kiểm chứng,
   temperature tăng dần 0 → 0,7 → 1,0.
3. **Huy hiệu bộc lộ 3 mức luôn hiện** cạnh lời giải, theo mục 2.
4. **Bài lời văn xác nhận trước khi giải:** hiện ẩn, điều kiện và
   phương trình đã lập; học sinh bấm xác nhận hoặc sửa rồi mới giải.
   Chọn được style trình bày theo `docs/STYLES.md` (Việt Nam chuẩn
   sách giáo khoa, Việt Nam lập bảng, Mỹ cân bằng hai vế, Mỹ mô hình
   trực quan, Trung Quốc chuẩn điểm chấm, Nhật Bản vở ghi bước trung
   gian), mặc định `vn-sgk`.
5. **Backend đánh thức theo nhu cầu:** bài script giải được không
   đụng backend; cần LLM mới đánh thức qua cloudflare-muse-vm-wake.
6. **Muse qua backend VM của Ku**, người dùng không cần tài khoản.
7. **Công tắc ngắn gọn hoặc chi tiết** cho mức giảng bài.
8. **Hiện nghiệm gần đúng** cho dạng không giải chính xác được, kèm
   nhãn rõ là gần đúng và đã kiểm chứng sai số bằng tool tất định.

Giá trị mặc định nằm trong `src/settings.ts` (`DEFAULT_SETTINGS`).
