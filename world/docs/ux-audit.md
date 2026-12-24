# Engram World UX denetimi / UX audit

## Türkçe

**Yöntem.** Her yüzey, sahte API ve soketle 5401 portunda çalışan geliştirme sunucusunda, 1440×900 ve 1920×1080 boyutlarında, BlackShard'ın önizlemesiyle yan yana incelendi. Ölçütler: Nielsen'in 10 ilkesi, Fitts ve Hick yasaları, görsel hiyerarşi, Gestalt gruplaması, BlackShard ile tutarlılık, hata önleme ve kurtarma, geri bildirim gecikmesi, boş, yükleniyor ve hata durumları, klavye akışı ve erişilebilirlik (WCAG AA karşıtlık, odak sırası, odak halkaları, ARIA, azaltılmış hareket).

**Önem.** Y: yüksek (işi engeller ya da veri kaybettirir), O: orta (yavaşlatır ya da kafa karıştırır), D: düşük (cila).

| # | Yüzey | Sorun | İlke | Önem |
|---|---|---|---|---|
| 1 | Sohbet | Yukarı kaydırıldığında her yeni mesaj görünümü en alta zorluyordu; okunan yer kayboluyordu. | Kullanıcı denetimi | Y |
| 2 | Sohbet | Silme yalnızca kalıcı bir onay penceresiyle yapılıyordu, geri alma yoktu. | Hata kurtarma | O |
| 3 | Sohbet | Gün ayıracı yoktu, aynı kişinin ardışık mesajları gruplanmıyordu; dünkü mesajın saati bugünküyle karışıyordu. | Hiyerarşi, Gestalt | O |
| 4 | Sohbet | Yeni mesaj gelince yukarıdaki okuyucuya hiçbir işaret yoktu. | Sistem durumunun görünürlüğü | O |
| 5 | Sohbet | Akış imleci yeni bir satıra düşüp her parçada satır zıplatıyordu. | Algı, düzen kayması | D |
| 6 | Yazma alanı | Enter ve Shift+Enter ipucu yalnızca ekran okuyucuya söyleniyordu; sıra, hemen gönder ve durdur ne yapar görünmüyordu. | Hatırlamak yerine tanımak | O |
| 7 | Yazma alanı | Görsel ekleri önizlemesiz, sürükle bırak için görünür bir hedef yoktu; gönderirken geri bildirim yoktu. | Geri bildirim | O |
| 8 | Yazma alanı | Sırada bekleyen mesajların yalnızca ilki görünüyordu. | Görünürlük | D |
| 9 | Üst çubuk | Bağlantı durumu kesiliyordu (“BlackShard c…”); dil seçici en değerli alanı kaplıyordu. | Hiyerarşi, Hick | O |
| 10 | Sohbet başlığı | Yeniden adlandır, sil ve yeni sohbet eşit ağırlıkta yan yanaydı; sil bir tık uzaktaydı. | Fitts, hata önleme | O |
| 11 | Boş sohbet | Geniş boşluk, başlamak için öneri yoktu. | Kullanıcı desteği | D |
| 12 | Uyarı şeridi | Kanca uyarısı ne yapılacağını söylüyor ama oraya götürmüyordu. | Kurtarma | O |
| 13 | İlk kurulum | Adımların hepsi açık ve uzun; ilerleme özeti, “şimdi denetle” ve kısa düzeltme yoktu; ana düğme küçük ve sağda kalıyordu. | Hiyerarşi, yardım | Y |
| 14 | Giriş | Anahtarın nerede bulunacağı anlatılmıyordu; tek bağlantıda bile seçici gösteriliyordu. | Hick, yardım | O |
| 15 | Sunucu kapalı | Geliştirici komutu masaüstü kullanıcısına ilk sırada gösteriliyordu. | Kullanıcının dili | O |
| 16 | Ayarlar | 12 sekme tek grupta; varsayılana dönüş, sınır doğrulaması (en kısa ara > en uzun ara) ve kaydedilmemiş değişiklik koruması yoktu. | Hick, hata önleme | Y |
| 17 | Aktivite | Klavyeyle gezilemiyordu, liste ve ayrıntı genişliği sabitti; “Kaydı sil” kapat düğmesinin yanındaydı. | Esneklik, Fitts | O |
| 18 | HUD | İki dil aynı anda, üç satır, her zaman açık; ipucu hiç kaybolmuyordu. | Estetik ve sade tasarım | O |
| 19 | Genel | Klavye kısayolu yoktu, ipuçlarında gösterilmiyordu. | Esneklik ve verimlilik | O |
| 20 | Genel | Türkçe metinde “siz” ve “sen” karışıktı; aynı eylem farklı sözcüklerle anılıyordu. | Tutarlılık | D |
| 21 | Erişilebilirlik | Gizli dosya alanının etiketi yoktu; gün ayıracı listeyi bozuyordu; birkaç düğmenin yalnızca `title` ipucu vardı. | ARIA | O |

**Düzeltilenler.** Yukarıdaki tüm maddeler bu çalışmada düzeltildi: okunan yer korunur ve yeni mesaj sayısı gösterilir; silme anında olur ve 6 sn geri alınabilir; gün ayıraçları ve gruplama; satır içi akış imleci; görünür kısayol ipuçları ve durum satırı; görsel önizlemeli ekler, sürükle bırak hedefi, yapıştırma; genişleyen sıra listesi; kısa ve renkli durum; seçenekler menüsü; başlangıç önerileri; uyarıdan kuruluma tek tık; canlı ilerlemeli adım adım kurulum; anahtar yardımı; kullanıcı önce gelen kapalı sunucu ekranı; gruplanmış ayarlar, varsayılana dönüş, doğrulama ve çıkış koruması; klavyeyle gezilen, boyutlanan aktivite; tek dilli, kendiliğinden gizlenen HUD; kısayollar ve “?” sayfası; “sen” diliyle tek tip metin; axe ile ciddi ihlal sıfır.

## English

**Method.** Every surface was reviewed on the dev server at port 5401 with a mocked API and socket, at 1440×900 and 1920×1080, next to BlackShard's preview. Criteria: Nielsen's 10 heuristics, Fitts's and Hick's laws, visual hierarchy, Gestalt grouping, consistency with BlackShard, error prevention and recovery, feedback latency, empty, loading and error states, keyboard flow and accessibility (WCAG AA contrast, focus order, focus rings, ARIA, reduced motion).

**Severity.** H: high (blocks the task or loses data), M: medium (slows or confuses), L: low (polish).

| # | Surface | Problem | Principle | Sev |
|---|---|---|---|---|
| 1 | Chat | When scrolled up, every new message forced the view to the bottom; the reading position was lost. | User control | H |
| 2 | Chat | Delete went through a permanent confirm dialog with no undo. | Error recovery | M |
| 3 | Chat | No day separators, no grouping of consecutive messages; yesterday's times read like today's. | Hierarchy, Gestalt | M |
| 4 | Chat | A reader scrolled up got no sign that new messages had arrived. | Visibility of status | M |
| 5 | Chat | The streaming caret dropped to its own line and made the text jump. | Perception, layout shift | L |
| 6 | Composer | Enter and Shift+Enter were only told to screen readers; what queue, send now and stop do was invisible. | Recognition over recall | M |
| 7 | Composer | Image attachments had no preview, drag and drop had no visible target, sending gave no feedback. | Feedback | M |
| 8 | Composer | Only the first queued message was visible. | Visibility | L |
| 9 | Header | The connection status was cut off (“BlackShard c…”); the language picker took the most valuable space. | Hierarchy, Hick | M |
| 10 | Chat header | Rename, delete and new chat sat side by side with equal weight; delete was one click away. | Fitts, error prevention | M |
| 11 | Empty chat | A large blank area with nothing to start from. | Help the user start | L |
| 12 | Warning strip | The hooks warning said what to do but didn't take you there. | Recovery | M |
| 13 | First run | All steps fully expanded and long; no progress summary, no “check now”, no short fix; the main button was small and off to the side. | Hierarchy, help | H |
| 14 | Sign in | Nothing said where to find the key; the picker showed even with one connection. | Hick, help | M |
| 15 | Server offline | The developer command came first for desktop users. | Speak the user's language | M |
| 16 | Settings | 12 tabs in one group; no reset to defaults, no limit validation (shortest gap > longest gap), no guard for unsaved changes. | Hick, error prevention | H |
| 17 | Activity | No keyboard navigation, fixed list and detail widths; “Delete the log” sat next to Close. | Flexibility, Fitts | M |
| 18 | HUD | Both languages at once, three lines, always on; the hint never went away. | Minimalist design | M |
| 19 | Global | No keyboard shortcuts, none shown in tooltips. | Flexibility and efficiency | M |
| 20 | Global | Turkish copy mixed formal and informal “you”; the same action had different names. | Consistency | L |
| 21 | Accessibility | The hidden file input had no label; the day separator broke the list; some buttons had only a `title` tooltip. | ARIA | M |

**Fixed.** Every item above is fixed in this work: the reading position is kept and new messages are counted; delete is instant with a 6 s undo; day separators and grouping; an inline streaming caret; visible key hints and a status line; attachments with image previews, a drop target and paste; an expandable queue; a short coloured status; an options menu; starter prompts; one click from the warning to setup; a guided setup with live progress; key help; an offline screen that puts the user first; grouped settings with reset to defaults, validation and an exit guard; a keyboard-driven, resizable activity window; a single-language HUD that hides its hint after first use; shortcuts and a “?” sheet; one plain, consistent voice; zero serious axe violations.

**Primary button contrast (fixed).** The owner approved one darker gradient for both apps. Every surface with white text on brand violet now takes its colours from shared tokens in `src/ui/theme.css`, identical to BlackShard's `src/index.css`: `--primary-from` and `--primary-to` are `#664ebe` → `#5669b4` at rest, and `--primary-hover-from` and `--primary-hover-to` are `#5b42b1` → `#4b5da7` on hover and press. They replace `#8b6cff` → `#70a3f8` with `hover:brightness-110`, which measured 3.69:1 to 2.53:1 at rest and about 3.27:1 to 2.15:1 on hover. White text now measures 6.18:1 and 5.15:1 at rest and 7.35:1 and 6.14:1 on hover, so both stops clear WCAG AA's 4.5:1 and hover darkens instead of brightening. The same tokens back the send, voice-send and new-chat buttons, the play buttons, the jump-to-latest pill, the current setup step, radio dots, the selected date, the numbered guide badges and the toggle track; glows, rings, bars and the logo keep the original brand colours. `tests/primary-contrast.test.ts` computes each ratio, and `tests/brand.test.ts` keeps the tokens identical to BlackShard's.

## Desktop product audit: decisions

**D-23, data folder named after the bundle id: not done.** The desktop app keeps the existing `engram-world` data folder for every install, new ones included. Moving the live data folder, the vault master key (which is keyed to the folder path) and the keychain entries on the owner's next install would change his real data without asking, and the audit rated the item a nit. The CSP, first-paint window and version parts of D-21 to D-23 are done.
