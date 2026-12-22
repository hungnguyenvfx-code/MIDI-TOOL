# Track Type: quy trình Analyzer và Name Section

Quy ước nền dành cho nhạc remix/điện tử có kick rõ. Pipeline v6 kế thừa [ba Type và bộ tên phù hợp](music-types.md), gồm bước tự đối chiếu Vocal sau Analyzer và xác minh đầu ô nhịp bằng các lần Low/kick trở lại. Các tên là suy luận từ tín hiệu, không phải bảo đảm đúng với mọi bản phối.

## Bước 1 — Analyzer Track

1. Tách Low (đỏ), Mid (xanh lá), Treble (xanh dương), tạo waveform; nhận biết giọng nhanh, chỉ tách stem Vocal khi người dùng yêu cầu. Không dùng trạng thái Solo, EQ hoặc màu hiển thị làm dữ liệu phân tích.
   - BPM đo từ onset ba band (Low trọng số cao nhất), tìm chu kỳ và hồi quy suốt file; trường hợp điểm yếu cần đồng thuận detector kick Low và các cửa sổ cục bộ. Không lấy BPM mặc định của project.
   - V4 kiểm tra lại pha ô nhịp cả khi BPM đã được chấp nhận. Recovery Low cần attack/decay, khoảng hụt ≥1,5 beat, năng lượng 4 beat trước <40% sau và ít nhất 6/8 kick khớp nhịp kế tiếp. Cần ≥3 recovery cùng pha ô nhịp, lặp cách 16/32/64/128 beat và số phiếu ít nhất gấp đôi pha khác. Khi pha cũ sai, sửa đầu ô nhịp và dùng những mốc này làm cơ sở chuỗi khổ, ưu tiên hơn đỉnh novelty ở bar fill trước kick.
   - BPM/pha beat vẫn do tín hiệu quyết định, không suy ra từ việc một khổ phải dài 32 beat. Kick đều không có recovery không đủ chứng minh beat 1. Grid chỉnh tay được giữ nguyên. Pha ô nhịp đã đúng không bị thay chuỗi khổ chỉ vì có thêm recovery.
2. Xác định BPM/downbeat, tìm thay đổi âm học và kiểm tra chuỗi phrase theo nhịp xuôi/ngược. **Track Type ưu tiên khổ 32 beat**. Khi hai khổ 32 beat liên tiếp đã xác lập pha đếm, đếm đủ 32 beat rồi mới xét Cue kế tiếp. Thay đổi âm sắc hoặc đoạn lấy đà ngắn bên trong khổ không được làm dịch pha tất cả Cue phía sau. Các phrase 16 beat có bằng chứng riêng đã được xác nhận (như Intro Party Rock) và đoạn lệch nhịp thật vẫn được giữ tương thích. **Ngoại lệ v6:** khi Low/kick chỉ giữ 16 beat và chuyển sang một vùng Mid liền mạch 32 beat trước kick trở lại, ưu tiên cặp 16+32 thay vì ép 32+16 theo pha cũ; đếm lại chuỗi sau từ recovery âm học.
3. Gộp các mảnh liền nhau khi tổng bằng phrase phổ biến, có mảnh Unknown/dưới 16 beat và Low tương đồng hoặc toàn vùng có Low rất thấp. Ví dụ Rival: 16 + 12 + 4 thành 32 beat. Không gộp hai phrase 16 beat chỉ vì đứng cạnh nhau. V5 bổ sung kiểm duyệt Low liên tục 24/32 beat từ Drop: khi đủ bằng chứng thì giữ một khổ 32 beat, kể cả trước đó bị cắt thành hai khổ 16 beat.
4. Đoạn hụt **nằm trong 32 beat đang đếm**, thường ở 4 beat cuối trước Drop, là phần lấy đà/fill của khổ hiện tại: không cắt thành Unknown và không reset pha. Chỉ giữ riêng đoạn hẫng có bằng chứng kick trở lại sau 4–8 beat ngoài chuỗi đã xác lập và dùng mốc nhịp cục bộ phía sau; không kéo thước cũ qua đoạn lệch nhịp thật. Chưa tạo section Fill riêng.
5. **Ưu tiên Drop trước**, từ Low power mạnh so với bài và kick lặp đều. Sau đó tìm **Build Up trước Drop** bằng nhịp biến thiên Mid/Treble: đo riêng các vùng beat 1–16, 17–24, 25–28 và 29–32. Nhịp điều biến trội chuyển 1× → 2× → 4× kèm giảm/ngắt cuối khổ là bằng chứng Build Up mạnh, kể cả Low/kick đang lớn. Đo điều biến envelope theo BPM, không chỉ đếm các peak nhiễu của cymbal. Bằng chứng này loại nhãn Drop nhầm khỏi Build Up ngay ở Analyzer.
6. Hai phrase đầu được bảo vệ khỏi nhãn Drop quá sớm. Drop thường dài 1–2 phrase. Sau hai Drop, phần tiếp tục cuối bài được giữ như ứng viên Outro/Verse để Vocal phân giải ở bước 2, thay vì tự gắn thêm Drop thứ ba. Các anchor và bằng chứng roll lưu riêng trong project.
7. Chuẩn hóa đoạn đuôi ngắn thành End, không giữ các section Unknown sau End. Cue End là đầu đuôi này hoặc nhịp đầu phrase kế tiếp được suy ra sau khổ cuối hoàn chỉnh. Đuôi reverb có thể quá 8 beat: chỉ nhận End khi năng lượng Low toàn đuôi thấp và 4 beat cuối đã suy giảm rõ; không gọi mọi đoạn nhạc yên tĩnh là End.

## Bước 2 — Name Section (bấm thủ công)

Đọc lại Low/Mid/Treble/Vocal PCM trong worker, kiểm tra lại phrase, đo độ phủ năng lượng, RMS ba band, chuỗi vocal liên tục và các onset kick. Dùng Drop anchor, Type và bối cảnh hai phía để đặt tên. Không dựa vào tên bài hay số thứ tự cố định. Drop anchor từ Low chưa phải kết luận Drop cuối cùng: worker tự đối chiếu Vocal khi sẵn sàng ngay sau Analyzer; Name Section vẫn là bước thủ công để đặt toàn bộ tên.

Thứ tự ưu tiên: **Drop → Build Up → Verse / Intro / Outro → Breakdown → Bridge → Offset / End / Unknown**. Các phép đo bối cảnh có thể được tính trước, nhưng tên yếu hơn không được ghi đè tên đã có bằng chứng mạnh hơn. End vẫn là hàng rào cấu trúc để không sinh section phía sau.

| Loại | Quy ước |
| --- | --- |
| Offset | Khoảng dẫn đầu trước Cue 1; không ép nó thành phrase. Một fragment đầu ngắn, không kick có thể mang tên Offset. Vị trí Cue 1 vẫn là đầu khổ âm nhạc. |
| Intro | Thường 1–2 phrase đầu, không hoặc ít vocal, có thể có kick đều. Giữ tương thích các Intro vocal năng lượng thấp như 2 Phút Hơn. Không bắt buộc phải có Breakdown. |
| Verse | Vocal liên tục và nhạc nền rõ; sau Drop cần kick phủ ít nhất 80%, năng lượng tương đồng khi lặp Verse. Sau Intro có thể có Verse trước Build Up. |
| Break Down | Low sụt mạnh so với đoạn trước và mặt bằng Drop, Mid còn rõ; có thể hoàn toàn không vocal. Có thể dài 1–2 phrase. |
| Bridge | 1–2 phrase giữa Verse/Breakdown và Build Up, Low thấp hơn Drop. Có thể bỏ qua nếu bài chuyển thẳng. |
| Build Up | Một phrase 32 beat trước Drop, Mid dày; có thể có hoặc không vocal. Roll tăng nhịp ở nửa sau và ngắt 4 beat cuối là bằng chứng mạnh, ưu tiên hơn Low/kick lớn. Sau Breakdown cần bằng chứng năng lượng phục hồi. |
| Drop | Low/kick nổi bật; thông thường Low + Mid dày trên 3/4 phrase, ít vocal hoặc vocal ngắn rải rác. Hai Drop liền nhau được giữ nếu cùng đủ bằng chứng. Vocal dài liên tục sẽ được xem xét lại như Verse. |
| Outro | Sau 1–2 Drop, kick đều và Low còn mạnh; vocal có thể rải rác/lặp ngắn. Với ứng viên cuối sau hai Drop, Vocal phủ ≥80% hoặc phủ ≥50% và có câu liên tục ≥8 beat nghiêng về Verse; nếu không thì Outro. Đây là proxy tín hiệu, chưa nhận dạng lời hát. |
| End | Mốc kết ở đầu phrase tiếp theo/đầu đuôi cuối. Không có section sau End. |

Không bắt buộc bài nào cũng có đủ loại hoặc đúng một thứ tự duy nhất. Thiếu bằng chứng thì giữ Section/Unknown; không cố đặt tên chắc chắn. Ngưỡng kick chỉ là proxy từ transient Low, không phải tách stem kick riêng.

Name Section có Undo/Redo và lưu đầy đủ tên, số đo cùng project. Kết quả worker cũ không được ghi đè khi nguồn/section thay đổi. Project dùng pipeline cũ cần Analyzer Track lại trước khi Name Section.

## Mẫu hồi quy

- Rival: Intro, Intro, Breakdown 32 beat (gộp 3–4–5 cũ), Bridge, Build Up, Drop, Drop, End.
- 2 Phút Hơn: Intro, Intro, Build Up, Drop, Drop, Verse, End.
- Party Rock Anthem (v3, Type v2): Intro, Chorus, Drop, Verse, Verse, Chorus, Chorus, đoạn hẫng Unknown, Drop; Hybrid Type dùng Chorus cho các phrase dẫn vào Drop. Giữ Cue End suy ra và mốc kick cục bộ.
- Astral Projection: Intro (1.1), Intro (9.1), Build Up (17.1), Drop (25.1), Drop (33.1), Outro (41.1), End (49.1). Các khổ nhạc dài 32 beat; giữ fill trong Build Up, không tạo Cue 21.1/23.1. Roll đo được 1×/2×/4× trước khi ngắt cuối khổ.

## Lịch sử điều chỉnh

- Pipeline v1: hai bước Analyzer/Name; Rival sửa các mảnh 16+12+4 thành Breakdown 32; Breakdown không bắt buộc vocal; bổ sung Bridge, lặp Drop và bảo vệ khổ mở đầu. Rival, Party Rock, 2 Phút Hơn được người dùng xác nhận chuẩn.
- Pipeline v2 (Astral, 2026-10-22): ưu tiên pha 32 beat đã xác lập, không dùng fill nội khổ để reset Cue; đo điều biến Mid/Treble tăng 1×/2×/4× để loại Drop giả trong Build Up; phân giải đoạn cuối sau hai Drop thành Outro/Verse; nhận End từ đuôi suy giảm dù dài hơn 8 beat. Bổ sung hồi quy cả bốn bài và thử nghiệm roll/steady/đoạn hẫng.
- Pipeline v3 (Type / Vocal, 2026-10-22): lưu định nghĩa Track, Song, Hybrid; tự xác định tag Inspector khi band và Vocal sẵn sàng; tự phủ định Drop giả có giọng đều bằng đối chiếu RMS ba band và kick. Party Rock section 6 được người dùng sửa thành Build Up, nối section 7 Build Up. Chọn từ vựng theo Type, bổ sung Song Chorus/Pre-Chorus/Interlude ở mức suy luận năng lượng, giữ nguyên Cue.
- Type v2 (quy ước Hybrid tiếp theo, 2026-10-22): các phrase Build Up dẫn vào Drop trong Hybrid được gọi là Chorus, gồm Party Rock section 2/6/7. Chorus giữ chức năng tăng cao trào của Build Up; Track Type giữ tên Build Up. Cue không thay đổi; các ví dụ Hybrid phía trên dùng tên Build Up thuộc lịch sử trước quy ước này.
- Type v3 (Hybrid mở đầu có lời, 2026-10-22): phần trước Chorus có Vocal đầy đủ cùng Low/Mid/Treble là Verse, không ép Intro chỉ vì ở đầu bài. 2 Phút Hơn: Verse, Verse, Chorus, Drop, Drop, Verse, End. Giữ nguyên Cue và quy tắc Intro cho lời thưa/không lời.
- Pipeline v4 (Ai Đưa Em Về / Cukak Remix, 2026-10-23): BPM 128 đã đúng nhưng trọng âm tổng hợp chọn sai beat đầu bar; novelty chọn bar fill trước khi kick trở lại. Recovery Low tại khoảng 31,05 / 46,05 / 61,05 / 91,05 / 106,07 / 121,05 giây xác nhận pha mới. Grid 1.1 khoảng 1,037 giây, các khổ 32 beat cách 15 giây; End khoảng 151,037 giây. Thêm hồi quy file thật, thử pha bar sai một beat, kick đều không đủ suy đầu bar và bảo toàn grid manual. Reanalyze nâng cache cũ lên v4.

Kiểm tra bằng `test:section-naming`, `test:sections`, `test:analyzer`, `test:beat-regression` và `test:vocal` với các file gốc. Bước Fill và đối chiếu giai điệu/lời cho Song Type để triển khai tiếp.

## Cập nhật v5 — TETROMINO, 2026-10-23

- File MONTAGEM TETROMINO vẫn giải mã và tách band bình thường. Ứng viên tín hiệu 141 BPM có điểm toàn phổ 0,192, độ phân biệt 1,186, thấp hơn ngưỡng cũ 1,25. Detector kick riêng đồng ý 141 BPM, điểm 0,517, độ phân biệt 1,373 và pha chỉ lệch khoảng 15 ms. Không dùng 107 BPM đang có trong project làm kết quả thay thế.
- Giữ ngưỡng chung; chỉ cho phép ngoại lệ khi kick đủ mạnh (điểm ≥0,45), phân biệt rõ (≥1,3), pha đồng thuận trong 40 ms và các cửa sổ cục bộ vẫn đồng ý như kiểm tra cũ. Không nâng điểm tin cậy toàn phổ. Chỉ bỏ cờ biến thiên giả khi bộ kick mạnh xác nhận chu kỳ ổn định.
- **Kiểm duyệt Drop 32 beat:** từ Cue Drop hoặc Low anchor sau khổ 32 đã xác lập, đo Low theo từng beat trong cửa sổ 32 beat. Cần ≥24 beat liền mạch có Low power ≥16% mức Low power khổ mạnh nhất, ≥20/32 kick khớp nhịp, Low power trung bình cửa sổ ≥45% mức tham chiếu. Khi đạt, xác nhận đủ 32 beat và tiếp tục cửa sổ kế từ đúng điểm kết, không để Cue nửa khổ hoặc fill cuối khổ đổi pha. Không dùng một đoạn loud bass đơn lẻ thay cho chuỗi kick.
- Fill 4/8 beat chỉ được hấp thụ khi nối với mảnh trước thành tròn 16/32 beat và recovery nằm đúng pha 16 beat đã có (sai số ≤0,1 beat). Chuẩn hóa sai số đo dưới khung thời gian về pha cũ. Khoảng hẫng thật không đủ các điều kiện này vẫn là ranh giới, không gộp xuyên qua. Cue sửa tay vẫn được giữ.
- TETROMINO: cả hai phương án ra 141 BPM; loại section Unknown ~4,02 beat trước khổ ở 9.1. Drop ở 17.1 giữ 32 beat đến 25.1; Drop kế ở 25.1 giữ 32 beat đến 33.1. Các Cue được đánh lại số sau gộp. Vùng khác chỉ giữ 16 beat nếu chưa đủ bằng chứng để xác nhận 32; không ép đoạn lệch nhịp thật và End thành 32.
- Việt hóa các lỗi đọc file, lọc band, BPM không đủ tin cậy, khôi phục cache, giọng/Vocal và đặt tên. Tách rõ “đọc được file nhưng chưa chốt BPM” với lỗi đọc file.
- Kiểm tra: chặn im lặng/tín hiệu đều/ngẫu nhiên; trường hợp 24 beat đủ và 23 beat chưa đủ; giữ gap thật; bảo toàn Cue chỉnh tay; TETROMINO chạy cả hai phương án qua UI/Name Section/Undo/lưu mở. Đối chiếu hình học và tính lặp ổn định trên Party Rock, 2 Phút Hơn, Rival, Astral và TETROMINO; Party Rock giữ nguyên các tên đã chốt. Chế độ ảnh trên các bài khác vẫn là thử nghiệm, không bảo đảm bằng tín hiệu.

## Cập nhật v6 — So sánh cặp 16+32, 2026-10-23

- Nguyên nhân: bảo toàn pha 32 chỉ ngăn chia vụn, chưa kiểm tra trường hợp Drop thật chỉ dài 16 beat. Một cửa sổ cũ có thể chứa cả 16 beat Drop và nửa đầu Build Up, làm tất cả Cue sau lệch 16 beat dù BPM và beat grid vẫn đúng.
- So sánh hai cách chia trong cùng vùng 48 beat. Chọn **Drop 16 + Mid/Build Up 32** khi: Low power 16 beat đầu ≥50% mức khổ mạnh nhất, có ≥12/16 kick; Low trung bình 32 beat sau ≤40% đoạn đầu; 8 beat ngay sau chuyển đoạn ≤45% 8 beat trước; Mid có ≥24 beat liên tiếp vượt 25% median của vùng và năng lượng hai nửa không chênh quá 2,5 lần. Cuối vùng cần ≥6/8 kick trở lại, Low ≥60% đoạn Drop đầu và ≥2,5 lần 8 beat trước đó. Không đủ bằng chứng thì giữ cách chia cũ.
- Ưu tiên vùng dài gấp đôi làm phrase 32 **chỉ khi được tín hiệu hai phía xác nhận**, không tự gộp mọi cặp 16 beat. Low liên tục ≥24/32 beat vẫn bảo vệ Drop 32 và fill 4/8 beat bên trong. Mid im lặng, đứt thành các mảnh hoặc không có kick recovery không đủ để chuyển pha.
- Gắn anchor Build Up cho vùng Mid này ở Analyzer; Name Section giữ bằng chứng đó và vẫn chọn từ vựng theo Type. Đếm tiếp 32 beat từ recovery, phần cuối còn đủ 16 beat giữ riêng. Không đổi BPM/downbeat, không đi xuyên gap thật hay End, không sửa Cue thủ công. Lặp Analyzer/Name không làm Cue dịch thêm.
- TETROMINO: giữ section 4 ở 25.1–33.1 (32 beat), section 5 ở 33.1–37.1 (16 beat); section 6 Drop 37.1–41.1 (16 beat), section 7 Build Up 41.1–49.1 (32 beat), tiếp 49.1–57.1 và 57.1–65.1 (32 beat mỗi khổ), 65.1–69.1 (16 beat), End ở 69.1. Áp dụng cùng phép đo cho tín hiệu và ảnh, không dùng tên file để quyết định.
- Hồi quy: fixture cặp 16+32, fill 24+8, Mid đứt quãng/im lặng, thiếu recovery, gap thật, Cue thủ công, tính lặp ổn định và Name giữ nguyên Cue; kiểm tra file thật qua cả hai phương án và đối chiếu bốn bài đã chốt.
