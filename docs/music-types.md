# Ba kiểu cấu trúc nhạc và tag Type

Quy ước của người dùng, cập nhật 2026-10-22. Đây là phân loại **cấu trúc bản phối**, không phải tên thể loại âm nhạc hoặc kết luận chỉ từ BPM.

| Type | Định nghĩa | Nhóm tên section |
| --- | --- | --- |
| Track Type | Thường 120–140 BPM; remix/điện tử, kick mạnh và đều trên nhịp 4/4, Build Up rõ; không vocal hoặc vocal yếu, ngắn, rải rác, không phủ đều một khổ. | Intro, Verse, Build Up, Break Down, Bridge, Drop, Outro, Fill |
| Song Type | Thường 70–120 BPM; bài hát có vocal ca sĩ rõ, lời hát chia khổ và điệp khúc. Kick có thể mạnh/nhẹ nhưng thường thưa hơn; cách nhấn phách 2/4 theo mô tả của người dùng là dấu hiệu hỗ trợ. | Intro, Verse, Pre-Chorus, Chorus, Instrumental (Interlude), Outro |
| Hybrid Type | Tên tạm cho dạng lai: giữ lời và cấu trúc bài hát của Song Type, đồng thời có tempo nhanh, kick mạnh, Build Up/Drop của Track Type. Thường là bản remix của một bài hát; năng lượng tăng đến điệp khúc rồi nghỉ nhẹ hoặc bùng nổ vào Drop. | Hợp hai nhóm tên trên; không bắt buộc bài nào cũng có đủ loại. |

Offset, End, Unknown và Section là nhãn cấu trúc chung. Fill mới nằm trong từ vựng; chưa có bước dò Fill riêng.

## Sau Analyzer

**Cập nhật 2026-10-23:** đầu vào giọng mặc định là YAMNet phát hiện trên bản mix; UVR/MDX chỉ dùng khi bấm tách stem riêng. Type/tên đo từ scores giọng nhanh hoặc từ stem khi có, có ghi rõ nguồn trong metadata/UI. [Quy trình Analyzer và chỉnh Cue](fast-analyzer-workflow.md). Các mô tả Vocal bên dưới áp cho nguồn đang sử dụng; mức độ ước lượng của model nhẹ khác stem.

1. Analyzer dựng band, Vocal và các Cue như hiện tại. Drop từ Low/kick ở bước sớm là **ứng viên**, chưa đủ để kết luận nhãn khi chưa có Vocal.
2. Khi cả band và Vocal sẵn sàng, worker đo lại RMS Low/Mid/Treble, độ phủ Vocal, chuỗi giọng liên tục, kick khớp beat và bằng chứng Build Up/Drop.
3. Tag trong Inspector chuyển từ “waiting for Vocal” / “analyzing” sang Track Type, Song Type hoặc Hybrid Type. Tag có số đo Vocal/Kick và tooltip giải thích. Chưa có Vocal thì không giả vờ đã phân loại xong.
4. Worker tự sửa các ứng viên Drop thành Verse khi sau Drop xuất hiện Vocal rõ/đều, trong khi ba band và kick còn tương đồng; nhận các Build Up đã đủ bằng chứng. Bước này không đổi Cue, không tự chạy toàn bộ thao tác Name Section.
5. Bấm **Name Section** để áp dụng bộ tên phù hợp Type cho toàn bài. Ô đổi tên trong Inspector gợi ý bộ tên tương ứng; người dùng vẫn được sửa tên thủ công.

Type và bằng chứng lưu trong project. Đổi BPM/downbeat hoặc Reanalyze sẽ xóa kết luận cũ để tính lại. Kết quả worker của nguồn/lưới cũ bị bỏ qua khi người dùng đổi bài.

## Quy tắc đo hiện hành

- Vocal được đo theo năng lượng stem AI tương đối với Mid và mặt bằng bài, không phải nhận dạng lời hoặc bảo đảm stem sạch.
- Đoạn có Vocal phủ ≥60% và câu giọng liên tục ≥4 beat được tính là một phrase có giọng đều. Phủ Vocal trung bình ≥35% và ít nhất 25% phrase có giọng đều là bằng chứng giọng hát rõ trong cấu trúc bài.
- Hybrid cần đồng thời có giọng hát rõ, đoạn kick đều mạnh và cặp Build Up/Drop đã có bằng chứng. BPM là trọng số hỗ trợ; một bài nhanh có vocal nhưng kick thưa vẫn có thể là Song Type.
- Track là hướng phân tích khi Vocal không phủ thành các khổ đầy đủ. BPM ngoài 120–140 không tự động loại Track; tương tự Song có thể vượt 120.
- Không đổi BPM hoặc số chỉ nhịp của project để ép Type. Kick thưa chưa đủ chứng minh bản nhạc thực sự ở 2/4; giữ lưới đã phát hiện/chỉnh tay.
- Sau Drop, Verse cần giọng xuất hiện rõ hơn Drop, kick ≥80%, năng lượng ba band còn tương đồng. Verse lặp phải có bass tương đồng Verse trước. Không chỉ nhìn Low rồi gắn liên tiếp Drop.
- Hybrid gọi các phrase cao trào dẫn vào Drop là **Chorus**: Chorus đồng thời đảm nhận vai trò Build Up của Track Type. Chuỗi có thể gồm hai phrase: phrase đầu nối Verse, Vocal liên tục và Mid dày dù bass hạ; phrase sau dày/nâng năng lượng trước Drop. Cho phép đoạn hẫng Unknown đã detect trước Drop, giữ nguyên Cue và đoạn hẫng. Chỉ đổi tên chuỗi đã có bằng chứng build dẫn đến Drop; không đổi mọi Verse thành Chorus. Track Type vẫn dùng Build Up.
- Hybrid trước Chorus đầu tiên: phrase đang là Intro/Section có Vocal phủ ≥75%, câu giọng liên tục ≥4 beat, Low+Mid cùng hiện diện ≥60%, Mid ≥75% và Treble ≥25% được đặt **Verse**. Treble có thể là hi-hat ngắt quãng; ca sĩ có thể nghỉ lấy hơi, nên không yêu cầu Treble hoặc một câu giọng liền suốt khổ. Độ phủ các band đo từ âm thanh so với ngưỡng năng lượng của bài, không phụ thuộc nút bật/tắt màu. Intro vẫn giữ cho phần không lời/lời rải rác hoặc thiếu nền band; không đổi Offset/Unknown/End và không dời Cue.
- Song dùng Verse cho khổ có lời, Chorus cho các khổ vocal năng lượng cao có vùng năng lượng tương đồng lặp lại; Pre-Chorus cho đoạn tăng năng lượng ngay trước Chorus. Đoạn nhạc không lời giữa bài là Instrumental (Interlude). Đây là bước đầu từ năng lượng/vocal, chưa đối chiếu giai điệu/lời để xác nhận điệp khúc.

## Mẫu xác nhận

Party Rock Anthem được xử lý như Hybrid Type: section 2 Chorus, 3 Drop, 4 Verse, 5 Verse, 6 Chorus, 7 Chorus; giữ đoạn hẫng và Drop cuối. Quy ước mới thay thế tên Build Up của section 2/6/7, và tên Breakdown cũ của section 6.

Lịch sử cập nhật 2026-10-22: Type v1 dùng tên Build Up chung cho Track/Hybrid; Type v2 phân biệt Chorus của Hybrid với Build Up của Track. Khi nạp dữ liệu Type v1 có đủ band/Vocal, tự tính lại Type và các nhãn cao trào, không đổi lưới Cue. Bằng chứng Chorus/Drop được giữ để phân loại Hybrid ổn định sau đổi tên.

Type v3: ưu tiên Verse cho phần mở đầu Hybrid có lời đầy đủ cùng ba band trước Chorus, thay thế cách gán Intro theo vị trí đầu bài. 2 Phút Hơn section 1/2 là Verse, section 3 Chorus; các Drop và End giữ nguyên. Dữ liệu Type cũ tự được đo lại khi band/Vocal sẵn sàng.

Rival, Astral và 2 Phút Hơn tiếp tục dùng cùng các Cue đã xác nhận; Type được tính từ dữ liệu từng bài, không gắn cứng theo tên file. Cần thử thêm các bản Song Type thực để hiệu chỉnh nhận Chorus/Pre-Chorus.
