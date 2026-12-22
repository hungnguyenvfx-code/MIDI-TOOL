# AI Handoff — MIDI Tool

Tài liệu này dành cho người mới hoặc AI tiếp quản project. Hãy đọc file này trước khi sửa code.

## 1. Project là gì?

MIDI Tool là ứng dụng desktop chạy bằng Electron, React, TypeScript và Vite. App dùng để:

- Import MIDI và audio tham chiếu.
- Hiển thị waveform RGB hoặc 3 Band Low/Mid/Treble.
- Tính BPM, downbeat và beat grid.
- Chia audio thành Cue/section 16 hoặc 32 beat.
- Đặt tên section như Intro, Verse, Chorus, Build Up, Drop, Break Down, Bridge, Outro và End.
- Nhận biết vocal nhanh bằng YAMNet.
- Tách vocal stem tùy chọn bằng UVR/MDX chạy local.
- Chỉnh Cue bằng Inspector hoặc kéo trực tiếp trên waveform.

Đây là công cụ phân tích tín hiệu. Các bài audio dùng để kiểm thử không phải dữ liệu cố định hay logic hardcode của app.

## 2. Cách chạy lần đầu trên Windows

Yêu cầu:

- Windows 10/11 64-bit.
- Node.js hỗ trợ npm.
- Python 3.10–3.12 nếu muốn dùng tách Vocal UVR/MDX.
- Microsoft Visual C++ Redistributable khi đóng gói hoặc chạy model gặp lỗi runtime.

Trong PowerShell:

```powershell
cd "E:\2026 WORK\MIDI TOOL"
npm ci
npm run setup:voice
npm run setup:vocal
npm run dev
```

Có thể chạy nhanh bằng `START_MIDI_TOOL.bat`.

Nếu chỉ cần build:

```powershell
npm run typecheck
npm run build
```

Đóng gói Windows:

```powershell
npm run package:windows
```

Không cần commit `node_modules`, `.vocal-runtime`, `dist`, `dist-electron` hoặc `.installer-build`. Các thư mục này được tạo lại từ source.

## 3. Luồng sử dụng hiện tại

1. Import file audio.
2. Tab Audio Analyzer tự mở.
3. Chọn phương pháp:
   - `1A · Bằng tín hiệu`: mặc định, dùng PCM Low/Mid/Treble và Low/kick.
   - `1B · Bằng ảnh`: chế độ thử nghiệm, tính BPM/grid từ ảnh đường bao 3 Band.
4. Bấm `Thực thi`.
5. Kiểm tra BPM, downbeat, waveform và Cue.
6. Bấm `Name Section` để đặt tên section.
7. Bấm `Tách Vocal / Solo` nếu cần waveform Vocal hoặc nghe riêng Vocal.

`Name Section` không được tự ý dịch chuyển Cue chỉnh tay. Muốn tính lại Cue từ audio thì bấm `Thực thi`.

## 4. Pipeline hiện tại

Pipeline cấu trúc hiện tại là **v6**.

- BPM và downbeat được suy ra từ tín hiệu, ưu tiên Low/kick khi onset toàn phổ không đủ rõ.
- Section chuẩn ưu tiên 16 hoặc 32 beat.
- Drop được nhận từ Low power, kick coverage và Low/Mid liên tục.
- Fill 4/8 beat đúng pha được hấp thụ vào section; gap thật không được gộp xuyên qua.
- Build Up được nhận thêm từ biến thiên Mid/Treble, đặc biệt roll 1x → 2x → 4x và ngắt cuối phrase.
- Nếu Low/kick chỉ kéo dài 16 beat, sau đó Mid liên tục 32 beat rồi kick trở lại, ưu tiên cặp `Drop 16 + Build Up 32`; không ép thành `32 + 32` theo pha cũ.
- Cue End nằm ở đầu phần kết thúc, không sinh section phía sau End.
- Cue chỉnh tay được giữ khi chạy Name Section.
- Analyzer phải idempotent: chạy lại cùng dữ liệu không được làm Cue tiếp tục dịch.
- Name Section phải idempotent: đặt tên lại không được đổi hình học Cue.

## 5. Ba Type

- **Track Type**: remix/điện tử, kick mạnh và đều, Build Up/Drop rõ, vocal ít hoặc rải rác.
- **Song Type**: bài hát có vocal rõ, cấu trúc Verse/Chorus, kick thường thưa hơn.
- **Hybrid Type**: có vocal như Song Type nhưng tempo/kick/Build Up/Drop như Track Type.

Trong Hybrid, phrase vocal và năng lượng tăng trước Drop thường được đặt là `Chorus`; phrase có vocal đầy đủ trước Chorus có thể là `Verse`.

Type và section được suy ra từ tín hiệu của bài đang import. Không hardcode theo tên file, tên bài hoặc số thứ tự section.

## 6. Những file cần đọc trước khi sửa

Đọc theo thứ tự:

1. `src/types.ts`
2. `src/lib/trackStructure.ts`
3. `src/lib/sectionAnalysis.ts`
4. `src/lib/phraseRefinement.ts`
5. `src/lib/beatAnalysis.ts`
6. `src/lib/sectionNaming.ts`
7. `src/lib/musicType.ts`
8. `src/components/AudioDetail.tsx`
9. `src/lib/audioBands.worker.ts`
10. `tests/section-naming.cjs`
11. `tests/audio-structure-diagnostic.cjs`
12. `docs/fast-analyzer-workflow.md`
13. `docs/music-types.md`
14. `docs/track-type-pipeline.md`

Các file quyết định Cue/section nằm ở `src/lib`, không nằm riêng trong giao diện.

## 7. Test bắt buộc sau khi sửa

```powershell
npm run typecheck
npm run build
npm run test:analyzer
npm run test:sections
npm run test:section-naming
npm run test:fast-workflow
npm run test:image-analyzer
```

Kiểm tra một file audio cụ thể:

```powershell
npx electron tests/audio-structure-diagnostic.cjs "C:\path\to\audio.mp3"
```

Mỗi thay đổi phải thỏa hai điều kiện:

1. Sửa được trường hợp mới.
2. Không làm sai các bài đã xác nhận trước đó.

Các bài Party Rock, 2 Phút Hơn, Rival, Astral Projection, Ai Đưa Em Về và MONTAGEM TETROMINO chỉ là fixture kiểm thử hiệu suất. Không được gắn logic theo tên các bài này.

## 8. Các giới hạn đã biết

- Analyzer ảnh chỉ là phương án thử nghiệm BPM/grid; nó chưa thay thế toàn bộ phân tích section bằng thị giác.
- YAMNet chỉ nhận biết hiện diện vocal nhanh, không phải stem sạch và không phải xác suất vocal được hiệu chuẩn.
- UVR/MDX cho stem rõ hơn nhưng chậm hơn và chỉ chạy khi người dùng yêu cầu.
- Fill chưa có một bước phân tích riêng hoàn chỉnh.
- Tempo map biến thiên theo từng đoạn chưa được hỗ trợ đầy đủ.
- Song Type thực tế cần thêm fixture để hiệu chỉnh Chorus/Pre-Chorus/Interlude.

## 9. Quy tắc làm việc với AI

- Đọc code và test trước khi sửa.
- Không coi mọi nội dung lịch sử trong Markdown là logic đang chạy.
- Khi Markdown mâu thuẫn với code/test, code và test là nguồn sự thật.
- Không hardcode theo tên file hoặc mốc thời gian của bài test.
- Không thay BPM chỉ để ép section thành 32 beat.
- Không để Name Section tự sửa Cue.
- Sau mỗi thay đổi phải chạy lại các bài fixture đã dùng trước đó.
- Ghi lại pipeline version và cập nhật test khi thêm luật mới.
- Giữ thông báo giao diện bằng tiếng Việt, nhưng giữ các tên kỹ thuật cần thiết như BPM, Cue, Vocal, Track Type.

## 10. Tài liệu tham khảo

- `README.md`: cài đặt và sử dụng app.
- `docs/fast-analyzer-workflow.md`: thứ tự nút bấm và thao tác UI.
- `docs/music-types.md`: Track/Song/Hybrid và quy tắc đặt tên.
- `docs/track-type-pipeline.md`: pipeline phân tích chi tiết và lịch sử thay đổi.
- `models/README.md`: model YAMNet và UVR/MDX.

Các mục Pipeline v1–v5 trong tài liệu kỹ thuật là lịch sử. Logic mới nhất là Pipeline v6.
