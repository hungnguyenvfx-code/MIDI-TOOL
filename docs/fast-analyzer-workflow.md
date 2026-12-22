# Analyzer và chỉnh Cue — 2026-10-23

## Thứ tự nút bấm

1. **Analyzer nhanh**: tách Low/Mid/Treble, đo BPM và grid bằng Low/kick, chia Cue; nhận biết giọng bằng YAMNet để xác định Type. Biểu đồ giọng nhanh chỉ đo hiện diện, chưa phải stem nghe Solo.
2. **Name Section**: đặt tên theo phổ âm thanh, mức giọng và Type. Giữ nguyên các ranh giới Cue đã chỉnh tay.
3. **Tách Vocal / Solo** (tùy chọn): chạy UVR/MDX khi cần waveform Vocal và nghe Solo. Sau đó có thể bấm Name Section lại.

Đã bỏ chức năng tìm bài/lời online và áp dụng lời online vào tên section.

## Inspector và điều chỉnh

Inspector hiển thị tên bài, Type, % Vocal và Cue. Thanh Analyzer chứa Volume, BPM và Set 1.1 (lấy vị trí con trỏ làm nhịp đầu). Đổi BPM/Set 1.1 cần Analyzer lại để chia section theo grid mới; thao tác này thay thế Cue đã chỉnh.

- Mỗi Cue có tên, thời gian, nút phát, mũi tên −/+ một beat và số beat của section.
- Dịch Cue thay ranh giới chung của hai section liền kề: section trước tăng thì section sau giảm tương ứng; các Cue khác giữ nguyên.
- Sửa số beat dời điểm cuối section, lấy/trả thời lượng từ section kế tiếp. Không cho đi qua Cue kế bên hoặc vượt thời lượng audio. Với section cuối, giảm độ dài sẽ tạo điểm End và giữ phần audio đuôi.
- Màu xanh: đủ bội số 32 beat. Màu cam: lệch mốc 32 (kể cả các khổ 16 beat có chủ đích). End không báo lệch.
- Chỉnh Cue được lưu trong project, có Undo/Redo; Name Section không tự sửa ranh giới này. Reanalyze chủ động tính lại Cue từ audio.

## Mô hình nhẹ

- YAMNet AudioSet ONNX (Apache-2.0), input mono 16 kHz, hop 0,48 giây, receptive field 0,96 giây. Chọn kênh có năng lượng cao hơn để tránh triệt tiêu stereo ngược pha. Nhóm lớp speech/singing/choir/rap/humming; ngưỡng score 0,004 là ngưỡng thử nghiệm đã đối chiếu Party Rock và 2 Phút Hơn, không phải xác suất chính xác giọng hát. Nhạc cụ/synth có thể kích hoạt nhầm; tiếng hát chìm có thể bị bỏ sót.
- Giữ độ phủ từ điểm đo gốc; chỉ nối khoảng ngắt ≤1 giây để đo độ liên tục khi đa số khổ đã có giọng. Không nâng độ phủ bằng cách nối khoảng nghỉ hoặc lấp các Drop không lời dài.
- Có model cục bộ ~16 MB, dùng runtime NumPy/SciPy/ONNX Runtime hiện có. Thiết lập máy mới: `npm run setup:vocal`, `npm run setup:voice`, khởi động lại app.
- Đo riêng model trên máy hiện tại: Party Rock ~0,60 giây, 2 Phút Hơn ~0,62 giây; không bao gồm giải mã, band worker, dựng waveform, IPC và giao diện. Chưa có benchmark cùng điều kiện với UVR để khẳng định hệ số tăng tốc.
- Kiểm tra workflow: Party Rock, 2 Phút Hơn và Rival giữ được các nhãn đã xác nhận với dữ liệu nhanh. Astral là ca giới hạn: giọng hiệu ứng/âm lượng chìm bị YAMNet bỏ sót, Type nhanh ra Track thay vì Hybrid theo stem, các khổ mở đầu chưa đủ bằng chứng Verse. UI đánh dấu Type là “ước lượng nhanh”; dùng bước 3 và bước 2 để kiểm tra lại. Không ép Type/nhãn theo tên file hoặc hạ ngưỡng cho riêng bài này.


## Chỉnh Cue trên waveform và nghe Full

- Inspector: tên bài, tag Track/Song/Hybrid và % Kick chung một dòng. Trỏ vào tag để xem Vocal %, nguồn ước lượng và giải thích Type. Mỗi Cue chiếm một dòng, không có nút Play riêng.
- Click tag Cue chọn và đưa tới dòng Inspector tương ứng; khi tag đang chọn và được trỏ chuột, hiện cặp nút ▲/▼ xếp dọc và số beat section bên phải. ▲ tăng độ dài section một beat, ▼ giảm một beat bằng cách dời Cue kế tiếp; Cue đầu section giữ nguyên. Rời chuột ẩn nút, click ngoài hoặc Esc bỏ chọn.
- Kéo chuột trái trên tag để thay ranh giới riêng, snap từng beat. Kéo chuột phải dịch Cue đang chọn và tất cả Cue phía sau cùng số beat, giữ khoảng cách giữa chúng. Phần đuôi audio giữ nguyên giới hạn thời lượng, không được kéo vượt file hoặc qua Cue trước. Mỗi lần thả chuột tạo một bước Undo, mất focus/hủy kéo không lưu thay đổi.
- Nhóm Step Work Flow: Analyzer → Name Section → Tách Vocal/Solo. BPM ngay sau Time, Volume cuối thanh.
- Nhóm màu/nghe: Play full, Low/Mid/Treble, RGB/3 Band, Nghe Full. Nghe Full mặc định bật với audio chưa có lựa chọn lưu; vẫn giữ lựa chọn On/Off đã lưu trong project. Tick Nghe Full phát bản mix gốc dù ẩn lớp màu; bỏ tick quay lại nghe các band đang bật. Solo Vocal khi bật vẫn được ưu tiên. Lựa chọn Nghe Full được lưu theo audio trong project.

## RGB và 3 Band

RGB giữ hình dạng sóng bản mix gốc và tô màu theo năng lượng từng dải; tắt dải chỉ làm giảm thành phần màu của dải ấy. 3 Band vẽ đường bao biên độ riêng Low/Mid/Treble, làm mờ dải tắt nên dễ quan sát attack/decay Low hơn. Đỉnh Low có thể là kick hoặc bass, đỉnh Mid/High có thể là snare/hat; không coi mọi đỉnh là một beat.

Analyzer đọc PCM ba dải đã lọc, đo biến thiên năng lượng mỗi khoảng 5 ms, kết hợp onset và kiểm chứng bằng xung Low/kick; không phụ thuộc mode màu, zoom hay các checkbox hiển thị.

## Hai lựa chọn Analyzer — thử nghiệm đọc ảnh

**Giao diện thu gọn hiện hành:** chọn `1A · Bằng tín hiệu` (mặc định) hoặc `1B · Bằng ảnh` trong dropdown, sau đó bấm **Thực thi**. Thực thi dùng chung cho lần đầu và chạy lại; bỏ nút Reanalyze riêng. Tick Low 40–160 Hz và nhãn Ảnh · thử nghiệm chỉ xuất hiện khi dropdown đang chọn Bằng ảnh. Chọn phương án chưa chạy phân tích; phải bấm Thực thi. Phần mô tả hai phương pháp bên dưới vẫn áp dụng.

Bước 1 có hai nút thay thế nhau:

- **1A · Analyzer tín hiệu**: cách hiện tại, đọc biến thiên năng lượng từ PCM ba dải, kiểm chứng Low/kick. Reanalyze chạy lại cách này và giữ grid đã chỉnh tay.
- **1B · Analyzer ảnh**: tạo ảnh đường bao riêng từng band theo từng tile 2048 cột, 200 cột/giây (5 ms/cột), cao 128 pixel. Đọc alpha của pixel để khôi phục chiều cao cột, tìm onset, suy luận BPM/pha/nhấn ô từ những onset ấy. Dùng chung bộ suy luận chu kỳ với cách tín hiệu nhưng đầu vào chỉ từ pixel; không gọi cách tín hiệu làm fallback. Không đọc screenshot giao diện, không phụ thuộc zoom, RGB, checkbox màu hay độ phân giải màn hình. Nút này chủ động tính grid mới, kể cả khi grid cũ đã chỉnh tay.

**Low 40–160 Hz** mặc định bật: lọc thêm xấp xỉ dải này theo hai chiều để không thêm độ trễ pha, giảm rumble và bass cao trước khi vẽ ảnh Low. Đây là lọc nhẹ, không loại được mọi bass hoặc giữ được mọi loại kick. Bỏ tick rồi bấm Analyzer ảnh lại để so sánh Low gốc dưới 250 Hz. Không thay tín hiệu band lưu/nghe hoặc waveform chính.

Tag **Ảnh · thử nghiệm** / **Tín hiệu** ghi rõ nguồn kết quả; hover tag để xem độ phân giải và dải Low. Hai nút thay cùng một bộ kết quả hiện tại, không chồng hai grid. Undo để khôi phục kết quả trước. Nếu ảnh không đủ bằng chứng nhịp, hiển thị lỗi và giữ kết quả trước; không tự lấy BPM mặc định.

Sau BPM/grid, cả hai dùng pipeline cấu trúc hiện có trên dữ liệu Low/Mid/Treble: chia Cue, chuẩn hóa khổ, nhận biết giọng, Type, Name Section, sửa Cue và End. Vì thế đây là thử nghiệm **BPM/grid từ ảnh**, chưa thay toàn bộ việc phân loại section bằng thị giác ảnh. Tag/độ phân giải/lựa chọn lọc được lưu trong project.

Kiểm tra: nhịp tổng hợp 90/128/138 BPM có/không lọc thêm Low, khoảng đầu nhịp, im lặng, đáp ứng lọc; UI Party Rock chạy ảnh → Name Section → tín hiệu → Undo → mở lại project. Party Rock: hai cách đều 130 BPM và 9 section, nhưng đầu grid/Cue khác nhau; chưa coi kết quả ảnh có độ chính xác bằng cách tín hiệu.

## Thông báo và kiểm duyệt mới

Pipeline v5 thêm kiểm duyệt Drop 32 beat theo Low liên tục ≥24 beat, hấp thụ fill 4/8 beat đúng pha và bổ sung đồng thuận kick mạnh khi toàn phổ bị lệch nhấn. [Chi tiết và chẩn đoán TETROMINO](track-type-pipeline.md). Các thông báo phân tích/giọng/Vocal và lỗi được hiển thị bằng tiếng Việt. Project có phân tích cũ cần bấm **Thực thi** để tính Cue theo phiên bản mới.
