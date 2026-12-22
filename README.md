# MIDI Tool

App nay la ung dung desktop Electron, khong chay bang cach double-click `index.html`.

## Bộ cài Windows

Chép file `MIDI-Tool-Setup-…-win-x64.exe` trong thư mục `MIDI Tool - Windows Installer` sang máy Windows 10/11 64-bit (Intel/AMD) và mở file để cài. Bộ cài có sẵn Python và hai mô hình xử lý giọng hát; máy nhận không cần cài Node.js hoặc Python riêng.

Để tạo lại bộ cài từ mã nguồn trên máy Windows x64: chạy `npm ci`, chuẩn bị môi trường bằng `npm run setup:vocal` (Python x64 3.10–3.12) và `npm run setup:voice`, sau đó chạy `npm run package:windows`. Máy đóng gói cần có Microsoft Visual C++ Redistributable x64. File cài nằm trong thư mục riêng ở trên.

## Cach chay de dung app

1. Mo thu muc `E:\2026 WORK\MIDI TOOL`.
2. Double-click `START_MIDI_TOOL.bat`.
3. Doi cua so app MIDI Tool hien len.

Neu muon chay bang terminal:

```powershell
cd "E:\2026 WORK\MIDI TOOL"
npm run dev
```

## Cach dung nhanh

- Bam `MIDI` de import file `.mid` hoac `.midi`.
- Co the keo tha truc tiep file MIDI/MP3/WAV vao cua so app.
- Nut nguon o goc phai dung de restart app sau khi cap nhat code.
- Click đơn chọn track; click đúp header MIDI/audio để mở tab **Midi Content** / **Audio Anazyler** tương ứng. Hai tab luôn có thể chuyển thủ công.
- Space: play/pause.
- Tick Follow canh nut Play de giu thanh phat o giua va cuon theo bai; bo tick de giu nguyen vung nhin va cuon thu cong.
- F: bat/tat Follow. Pan bang chuot giua, Shift + cuon chuot hoac keo thanh cuon se tu tat Follow. Space van play/pause khi o Follow dang duoc focus.
- Home: ve dau bai. End: ve cuoi noi dung MIDI/audio va hien vi tri tren timeline.
- Ctrl+Z: undo. Ctrl+Y hoac Ctrl+Shift+Z: redo.
- Click hoac keo tren thuoc timeline de doi vi tri playhead.
- Chuot phai + keo trong timeline layer de pan ngang.
- Keo vach doc/ngang giua cac vung de resize track panel, timeline, piano roll, inspector.
- Keo MIDI/MP3 layer trong danh sach track de sap xep thu tu; vach vang la vi tri se tha.
- Click note de select. Bam Delete/Backspace hoac nut `Delete note` de xoa.
- Keo vung trong piano roll de chon nhieu note.
- Chuot phai vao note de xoa nhanh; giu chuot phai va quet qua nhieu note de xoa hang loat.
- Double-click vao nen trong piano roll de tao note moi theo grid hien tai.
- Keo note de doi vi tri/cao do.
- Keo canh trai/phai cua note de doi do dai, co snap theo grid.
- Ctrl + cuon chuot trong timeline/piano roll de zoom ngang.
- Alt + cuon chuot trong piano roll de zoom doc.
- Lăn xuống/lên trong vùng track để cuộn ngang về cuối/đầu; Ctrl + lăn để zoom. Shift + lăn và kéo chuột giữa vẫn pan ngang. Chỉ vùng đang có con trỏ nhận thao tác chuột.
- Bam `MP3` de them audio tham chieu.
- Bam `Export` de xuat file MIDI moi.

## Midi Content / Audio Anazyler

- Hai tab **Midi Content** và **Audio Anazyler** luôn hiển thị; click đơn header chỉ chọn track, click đúp mở tab đúng loại. Mỗi loại nhớ track đang chọn riêng. Chuyển tab giữ waveform, zoom, kết quả Analyzer và bộ phát audio đang chạy. Tab chưa có nội dung hiển thị hướng dẫn thêm track.
- **Analyzer Track** quét toàn bài trong Web Worker, có tiến độ, Cancel và phân tích lại. Kết quả gồm ba dải âm, BPM, vị trí phách và ước lượng đầu ô nhịp. Phân tích dùng năng lượng onset nhiều dải, tìm chu kỳ/pha và khớp các onset trên toàn bài để giảm trôi lưới. Khoảng tìm tự động là 60–200 phách/phút; có chỉnh BPM và ×2/÷2 khi nhận nhầm half/double time.
- Với bản phối nhiều nhịp phụ/synth, nếu điểm onset tổng dưới ngưỡng thông thường, Analyzer đối chiếu thêm chu kỳ transient Low có attack/decay. Chỉ nhận nhịp dự phòng khi cả hai bộ dò có điểm ≥0.18 và BPM lệch ≤0.2%, có ít nhất 32 transient trải trên ≥16 giây. Ứng viên tổng phải mạnh hơn ứng viên cạnh tranh ≥25% và được ít nhất 2/3 cửa sổ thời gian xác nhận (có xét half/double time); không lấy BPM mặc định để tạo Cue. Kết quả vẫn hiện confidence thấp và nhắc kiểm tra đầu ô nhịp/Cue suy luận. Silence, tiếng ngân và transient không theo chu kỳ vẫn bị loại. Kiểm tra file thực bằng `npm run test:beat-regression -- "path/to/audio.mp3"`.
- **Name Section** xét Intro/Verse theo mức năng lượng và độ liên tục của Vocal. End hấp thụ các mảnh đuôi ngắn; đuôi trên 8 beat cần thêm bằng chứng năng lượng suy giảm. Xem pipeline hiện hành bên dưới; các mục phiên bản 2/3/4 là lịch sử thuật toán.
- **Vocal thử nghiệm:** Analyzer tiếp tục tách vocal bằng AI UVR/MDX chạy local trên CPU sau bước phân tích dải âm. Waveform **Vocal · AI** màu tím ở lane riêng dùng chung thời gian/zoom/Cue/offset với bản gốc. **Solo Vocal** chuyển bộ phát sang vocal; tắt Solo trở lại bản mix/band (không cộng vocal vào mix). Vocal có tiến độ và **Cancel Vocal** riêng; lỗi tách không làm mất kết quả band/Cue. **Separate Vocal** cho chạy lại riêng khi cần. Vocal không thay đổi Cue.
- **Name Section** cạnh Solo Vocal là bước 2: kiểm tra lại phrase và đặt tên từ Low/Mid/Vocal cùng Drop anchor. Hỗ trợ Breakdown không vocal, Bridge, Drop liên tiếp, Verse/Outro và End. Không tách Fill ở bước này. Xem [Track Type pipeline](docs/track-type-pipeline.md) để biết quy ước và các mẫu hồi quy. Mỗi lần đặt tên có Undo/Redo và lưu số đo trong project.
- Cài lần đầu bằng `npm run setup:vocal` (Python 3.10–3.12; có thể chỉ định `-- --python "C:/path/to/python.exe"`). Dependencies ở `.vocal-runtime/`, mô hình ~64 MiB ở `models/`; xem `models/README.md`. Tách lần đầu có thể mất vài phút tùy CPU. Kết quả lưu tại thư mục userData của app, trong `vocal-cache/`, theo SHA-256 file nguồn và phiên bản mô hình; mở lại cùng file sẽ tự khôi phục. Cache vocal không nhúng vào project: chuyển project sang máy khác cần tách lại. Chạy trong browser không có Electron bridge sẽ báo không hỗ trợ thay vì giả vocal bằng Mid. Âm thanh được xử lý trên máy, không upload.
- Audio Information dùng **một waveform gộp**, vẫn giữ từng kênh stereo. **RGB** trộn Low đỏ (<250 Hz), Mid xanh lá (250 Hz–4 kHz), Treble xanh dương (>4 kHz) theo mức hiện diện từng dải. **3 Band** chồng Low cam, Mid xanh dương và Treble trắng trên cùng trục như hình tham chiếu. Màu thể hiện dải tần, không tự gán tên verse/chorus.
- Bỏ tick một dải để làm mờ phần màu tương ứng và mute dải đó trong bộ phát riêng. **Play full** bật cả ba; bỏ tick Play full sẽ tắt cả ba.
- **Alt + lăn chuột trong vùng waveform** tăng/giảm scale dọc đồng thời Left/Right, áp dụng trước/sau Analyzer và cả RGB/3 Band. Mặc định biên độ hiển thị 40%, giới hạn 10%–800%; không đổi âm lượng phát hoặc zoom ngang. Từng kênh vẫn cắt hình trong vùng riêng khi phóng lớn.
- Sau khi phát hiện nhịp, BPM tự áp vào project và lưới Track. Thước đếm **ô.phách** (1.1, 1.2, …), đầu ô nổi màu đỏ; ký hiệu ↑ chỉ phách lấy đà trước ô 1. Lưới có mốc lệch theo thời gian phách đầu và vị trí clip, không mặc định đầu file là phách 1. Vị trí các audio clip được giữ theo giây khi đổi BPM; MIDI giữ vị trí theo ticks. Snap MIDI theo cùng mốc lưới.
- Click waveform để đặt con trỏ, **Set 1.1 here** đặt đầu ô nhịp; **−1 ms / +1 ms**, ô BPM và **÷2 / ×2** hiệu chỉnh lưới. **Apply grid** đưa kết quả của audio đang chọn làm lưới project. Chỉnh sửa hỗ trợ Undo/Redo; BPM, mốc lưới và metadata phân tích lưu cùng project.
- Lưới hiện tại là **tempo cố định**, dùng số phách và mẫu số nhịp của project. Điểm tin cậy là chỉ báo thuật toán, không phải bảo đảm đúng. Tiết tấu không phân biệt được đầu ô sẽ báo **Check first downbeat**; đoạn có nhịp thay đổi có thể báo **Tempo may vary** để kiểm tra toàn bài. File im lặng, quá ngắn hoặc không đủ onset giữ nguyên BPM project và cho đặt lưới thủ công. Chưa tạo tempo map biến thiên theo từng đoạn.
- **Analyzer Track** đồng thời phân tích năng lượng RMS, cân bằng Low/Mid/Treble và mật độ onset theo ô nhịp để tìm điểm chuyển khổ. Khổ chuẩn chỉ dài **16 hoặc 32 beat**; khổ còn thiếu được suy ra bằng đếm beat giữa các mốc tin cậy. Nhóm A/B/C dựa trên đặc trưng năng lượng và nhịp tương tự, chưa so sánh giai điệu/hòa âm/vocal. Tên Intro/Verse/Chorus/Drop/Build-Up/Breakdown/Outro chỉ là gợi ý; thiếu bằng chứng sẽ để **Section**. Cue bắt đầu từ ô 1 của lưới; phần lấy đà trước đó không tự có Cue riêng.
- Phiên bản phân tích khổ 2 chọn cặp Cue có khoảng cách đủ 16/32/64 beat làm mốc, đối chiếu năng lượng 8 beat trước/sau và đầu ô tiếp theo. Nếu điểm đổi năng lượng thô lệch một ô vì fill, chỉ chuyển về mốc đủ câu khi mốc đó vẫn có bằng chứng âm thanh. Khoảng 64 beat có thể tách thêm tại điểm 16/32 beat yếu hơn nếu có thay đổi cục bộ. Sau đó kiểm tra chuỗi theo cả hai hướng và đếm ngược để suy ra Cue 1.1; chỉ cập nhật lưới tự động, giữ nguyên 1.1 đã chỉnh tay. Bước tìm thô có thể xét khoảng dài 64 beat; kết quả cuối được chuẩn hóa thành các khổ 16/32 beat.
- Phiên bản khổ 3 bổ sung đối chiếu mật độ kick trong hai cửa sổ 16 beat liền nhau. Nhận kick gần đúng từ attack/decay của Low và chuỗi onset khớp BPM, tránh coi bass kéo dài là kick. Khi đầu khổ có đoạn yếu khoảng 4–8 beat rồi kick đều trở lại, giữ nguyên độ dài thực của đoạn hẫng dưới tên **Unknown** (có thể lẻ beat), lấy kick đầu chuỗi làm mốc phrase mới. Các khổ sau đếm theo BPM từ mốc cục bộ đó, có thể đặt lại mốc nhiều lần; Inspector ghi **Local bar** cho các khổ này. Ngưỡng nhận dạng vẫn là heuristic, chưa tách riêng stem trống.
- Phiên bản khổ 4 dùng năng lượng Low và chuỗi kick khớp BPM để xác nhận **Low anchor**, độc lập màu/EQ/scale hiển thị. Đếm ngược ưu tiên 32 beat từ mốc kế tiếp: khoảng đầu 48 beat tách thành 16 + 32. Đếm xuôi ưu tiên 32 rồi 16; mốc suy ra giữ trạng thái **inferred**. Các khoảng không đủ 16/32 được giữ thành **Unknown**; đuôi mã hóa dưới 0,1 beat không kéo dài khổ chuẩn. Low anchor là bằng chứng âm thanh, không phải bảo đảm đúng tuyệt đối.
- Waveform có cờ Cue gồm tag số/tên, tam giác và vạch màu xuyên cả hai kênh stereo; click tag để Cue. Dải tên khổ có màu ở dưới waveform. **confirmed** là ranh giới đã qua kiểm tra chuỗi và năng lượng, **inferred** là điểm suy ra bằng đếm ngược (vạch đứt), **tentative** là đổi âm thanh chưa đủ bằng chứng về độ dài phrase (vạch đứt). Các trạng thái này không bảo đảm tên khổ đúng; thông số BPM/đầu ô yếu hoặc tempo thay đổi vẫn cần nghe kiểm tra. Inspector hiển thị cả số beat trong mỗi khổ.
- Dải **Section Cue markers** phía trên waveform cho click tới đầu khổ. **◀ Cue / Cue ▶** đến mốc trước/sau; trong Inspector, **Cue N** dừng phát và đặt cả hai con trỏ vào đầu khổ, nút **▶** cạnh Cue phát từ mốc đó. **Cue End** và cờ **END** đặt ở đầu phrase kế tiếp sau khổ cuối hoàn chỉnh; khi thêm khổ ở đầu làm đổi số section, End vẫn giữ theo thời gian kết thúc, không gắn cứng vào số 9. Mốc suy ra ghi **inferred**; khổ cuối chưa đủ câu sẽ không tự tạo End. Vị trí có tính offset audio. Có thể sửa tên khổ trong Inspector và Undo/Redo. Điểm tin cậy Cue là chỉ báo thuật toán, không phải xác suất đặt đúng tên khổ.
- Cue và tên khổ lưu cùng metadata phân tích trong project, không tự ghi đè track MIDI Section. Sau khi chỉnh BPM hoặc đầu ô, Cue cũ bị xóa; bấm **Analyzer Track** để dựng lại theo lưới đã chỉnh. **Reanalyze** tính lại cả dải âm và khổ, giữ BPM/downbeat đã chỉnh thủ công, tạo lại tên gợi ý. Project cũ đã có band nhưng chưa có Cue vẫn bấm Analyzer được. Nếu không nhận được nhịp, đặt BPM/1.1 thủ công rồi Analyzer lại.
- Hai vùng dùng chung vị trí thời gian, có tính offset audio trên Track: project phát thì con trỏ Audio Anazyler chạy theo nhưng không mở nguồn âm preview; preview phát thì con trỏ Track chạy theo. Chỉ một bộ phát sở hữu âm thanh, kể cả khi đổi tab hoặc đang chờ khởi tạo. Hai nút Play/Pause cùng phản ánh trạng thái phát; Pause ở một vùng dừng nguồn đang chạy. Khi dừng, vị trí tua cũng đồng bộ. EQ/volume preview vẫn áp dụng cho âm thanh phát từ Audio Anazyler.
- Khi chuột trong Audio Anazyler, Space điều khiển preview nếu đang dừng; ngoài vùng này Space khởi động project. Khi đang phát, Space dừng bộ phát hiện tại. Checkbox chỉ đổi bằng chuột, không đổi khi nhấn Space. Home/End trong timeline audio về đầu/cuối audio.
- Lăn xuống/lên trên waveform/thước để cuộn ngang về cuối/đầu; Ctrl + lăn để zoom tại vị trí chuột, đồng bộ cả ba dải và thước thời gian. Shift + lăn để pan ngang; giữ nút chuột giữa rồi kéo để pan. Thanh cuộn ngang có cùng kiểu với track layer; vạch đỏ phía trên chỉ vị trí phát trong toàn bài ở cả hai cửa sổ. Click waveform/thước để tua; không còn slider tua riêng. Ctrl + lăn xuống để thu về toàn bài. Thao tác chỉ có hiệu lực trong vùng đang có con trỏ; zoom và cuộn Audio Information độc lập với dự án.
- Waveform dùng min/max có dấu, riêng từng kênh stereo, dựng nhiều mức chi tiết ở Web Worker và dùng chung dữ liệu đã giải mã. Khi zoom sâu sẽ vẽ đường nối mẫu PCM thật, không phóng to các peak đã rút gọn. Canvas chỉ rộng bằng vùng đang nhìn, vẽ tối đa theo pixel màn hình để tránh trắng canvas dài và giảm chi phí pan/zoom. Cập nhật playhead không vẽ lại waveform đứng yên. Zoom Audio Info tự tăng giới hạn theo số mẫu; track có audio cũng cho zoom sâu hơn, giới hạn chiều dài bố cục để bảo vệ hiệu năng.
- Bộ lọc FIR tuyến tính pha bù trễ, giữ stereo và số mẫu gốc. Ba dải cộng lại khớp tín hiệu gốc trong sai số Float32; không normalize riêng từng dải. Điểm chia có vùng chuyển tiếp.
- Dữ liệu band gần nhất giữ trong RAM khi đổi panel; mở lại app cần Analyzer Track để dựng lại các dải màu. Metadata BPM/lưới đã lưu vẫn còn. Không sửa file âm thanh nguồn; MIDI export vẫn chỉ chứa nốt và tempo/time signature.
- Kiểm tra: `npm run test:sections`, `npm run test:tabs`, `npm run test:analyzer`, `npm run test:waveform`, `npm run test:audio`, `npm run test:viewport`, `npm run typecheck`, `npm run build`.

## Track Type: Analyzer / Name Section

**Luồng hiện hành 2026-10-23:** chọn `1A · Bằng tín hiệu` (mặc định) hoặc `1B · Bằng ảnh` trong dropdown → **Thực thi** → `2 · Name Section`. Tùy chọn ảnh/Low chỉ hiện khi chọn Bằng ảnh. `3 · Tách Vocal / Solo` chạy khi chủ động bấm. Analyzer ảnh đọc pixel ảnh 3 Band để tính BPM/grid; các bước Cue/Type/Name dùng chung pipeline. Đã bỏ tra cứu bài/lời online. [Hướng dẫn](docs/fast-analyzer-workflow.md). Các đoạn dưới giữ lịch sử phiên bản trước.

Pipeline v3 tự đối chiếu band + Vocal sau Analyzer, hiển thị **Track Type / Song Type / Hybrid Type** trong Inspector và sửa các Drop sơ bộ có giọng đều thành Verse. **Name Section** dùng bộ tên theo Type; Party Rock dùng hai Verse rồi hai Build Up. Định nghĩa và giới hạn: [Music Types](docs/music-types.md). Cue giữ nguyên.

Quy trình hai bước và quy ước Intro / Verse / Breakdown / Bridge / Build Up / Drop / Outro / End: [Track Type pipeline](docs/track-type-pipeline.md). Bấm **Analyzer Track** để tính phrase và Drop anchor, sau đó **Name Section** để đặt tên từ dữ liệu Low/Mid/Vocal; chưa phân tích Fill.

Pipeline hiện hành **v2 (Astral)** ưu tiên 32 beat khi đã có hai khổ 32 beat liên tiếp; fill nội khổ không reset Cue. Đo nhịp điều biến Mid/Treble 1× → 2× → 4× và ngắt 4 beat cuối để nhận Build Up trước Drop. Thứ tự đặt tên: Drop → Build Up → Verse/Intro/Outro → Breakdown → Bridge → Offset/End/Unknown. Giữ các mốc 16 beat đã xác nhận và đoạn hẫng thật của Party Rock. Bài đã lưu bằng pipeline cũ cần Analyzer Track lại.

## Neu app khong mo

Chay cac lenh sau trong terminal:

```powershell
cd "E:\2026 WORK\MIDI TOOL"
npm install
npm run dev
```
