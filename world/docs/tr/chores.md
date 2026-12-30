# Ev işleri ve robota verilen işler

Bu not, evren sunucusunda bir ev işinin ve bir robota verilen işin geçtiği durumları, birinden ötekine neyin geçirdiğini ve her geçişi sabitleyen testi anlatır. [Mimari](architecture.md) özetini ve [kullanım rehberini](user-guide.md#robotlar) tamamlar. English: [Chores and robot hand-offs](../en/chores.md). Ev işi kuralları (tetikleyiciler, aralıklar, birikme aşamaları) `server/src/rules/chores.rs` dosyasındadır. Durum `server/src/chores.rs` dosyasında (`chores` tablosu), işi yapan bedenler `server/src/body/chores.rs` (robotlar) ve `server/src/body/life.rs` (engram) dosyalarındadır. Test adları koddaki gibi İngilizcedir.

## Her zaman geçerli kurallar

- **Her işte tek bir işçi.** Bir ev işinde aynı anda en fazla bir robot ya da engram çalışır.
- **İlerleme iş bitene kadar yalnızca büyür.** Bir işin `worked_ms` değeri iş bitmedikçe azalmaz ve işin süresinin hep altında kalır.
- **Kapalı geçen zaman bir işi yaşlandırmaz.** Evren kapalıyken her işin zaman noktaları (`done_at`, `since`, `late_since` ve `worst_since`) ihtiyaçların atladığı kapalı süre kadar ileri kayar. Bekleyen bir iş evren kapandığındaki aşamasıyla sürer, zamanlı bir iş tam o süre kadar geç gelir. Süreyi `Stage::freeze_to` verir, ihtiyaç yazımıyla (`LifeWrite::Needs.frozen`) gider ve aynı işlemde `timers::freeze` (o da `chores::freeze` çağırır) uygular; böylece ihtiyaçlar ve ev işleri hiçbir zaman birbirinden kayamaz. Düzgün bir kapanış, kapalıyken bir çökme, kapalı bir evrene yeniden başlatma ve bir saat boşluğu aynı duruma açılır. Açıkken yeniden başlatma hiçbir şeyi kaydırmaz. `chores` tablosuna yeni bir zaman sütunu eklenirse `State::shifted` onu kaydırana kadar `chores::tests::every_time_anchor_of_a_chore_moves_by_the_closed_span_and_nothing_else_does` başarısız olur. Testler: `body::life::frozen::a_closed_world_keeps_every_chore_at_its_stage_and_opening_moves_the_due_times_by_exactly_the_closed_span`, `body::life::frozen::a_crash_while_closed_and_a_graceful_close_reopen_to_the_same_chores_and_needs`, `body::life::frozen::a_restart_while_open_moves_no_chore_and_a_server_down_time_freezes_needs_and_chores_alike`, `body::life::frozen::a_clock_gap_while_open_counts_as_closed_for_the_chores_as_for_the_needs`, `tests::chores::a_closed_world_keeps_every_chore_where_it_was_and_a_screen_that_opens_it_sees_the_same_stages`.
- **Yalnızca döngü sayılır.** Bir hareketin girişi ve yürüyüşler hiçbir şey kazandırmaz. Evrenin görmediği zaman (makine uyuduktan sonraki bir saat boşluğu gibi) da kazandırmaz.
- **Bölmesinin dışındaki her robotun canlı bir işi vardır.** Yoksa evine dönüyordur.
- **Her etkinlik satırı bir kez biter:** `done`, `cut` ya da `cancelled`. `done` yalnızca bitti diye saklanan satırda gösterilir.
- **Ekranın gösterdiği sunucunun durumudur.** Ev işleri paneli saklanan durumun `chores::view` hâlidir ve yeniden bağlanan bir ekran çalışan bir robotu eşyasının başında, canlı olaydaki hareket, başlangıç ve süreyle görür.

## Bir ev işi

```mermaid
stateDiagram-v2
    [*] --> Clean
    Clean --> Waiting: trigger or interval
    Waiting --> Waiting: more triggers (neglect stage grows)
    Waiting --> Assigned: hand-off or engram request
    Assigned --> Working: worker arrives (Began)
    Assigned --> Waiting: worker sent back before the loop (cancelled)
    Working --> Working: progress kept (checkpoint)
    Working --> Clean: done, with no late piles
    Working --> Waiting: done with late piles, or cut with progress
```

| Nereden | Nereye | Ne geçirir | Test |
|---|---|---|---|
| Temiz | Bekliyor | Bir öğün, atıştırma, meyve, duş ya da uyku sayaca ekler (`chores::record`) ya da zamanlı işin aralığı dolar | `chores::tests::a_meal_brings_the_dishes_and_the_table_and_the_stack_grows_with_each_meal_until_washed`, `chores::tests::timed_chores_count_down_in_real_time_and_thicken_while_they_wait` |
| Bekliyor | Bekliyor | Yeni tetikleyiciler birikme aşamasını büyütür | `chores::tests::sleep_brings_the_bed_and_bites_fill_the_bin_which_overflows_in_three_stages` |
| Bekliyor | Atandı | `live` içinde `robot: true` boştaki bir robotu gönderir (`Stage::robot_chore`) ya da engramdan iş istenir | `body::chores::tests::an_idle_robot_walks_to_the_chore_plays_its_move_goes_home_and_the_chore_is_done` |
| Bekliyor | Atandı (kendiliğinden) | İş birikme 3'te altı saat kimse el atmadan durmuştur: boştaki bir robot devralır (`App::chores_auto`, aşağıda) | `tests::chores::a_chore_left_six_hours_at_build_up_three_goes_to_an_idle_robot_unless_the_engram_handed_it_first_and_the_note_says_so` |
| Atandı | Çalışıyor | İşçi eşyaya varır. `LifeWrite::Began` başlangıçtaki sayacı saklar | `chores::tests::a_meal_during_the_dishes_leaves_its_own_dishes_waiting_once_the_washing_is_done` |
| Atandı | Bekliyor | Robot yoldayken evine gönderilir: satırı `cancelled` olur ve hiçbir şey kazanmaz | `body::chores::tests::a_graceful_restart_cancels_a_robot_still_on_its_way_and_cuts_one_at_work_with_its_credit` |
| Çalışıyor | Çalışıyor | Her yaşam yazımı (5 sn) `worked_ms` değerini ve robot satırının ilerlemesini saklar | `body::chores::tests::running_chores_keep_their_progress_while_they_run_and_a_shutdown_stores_it_with_a_cut_row` |
| Çalışıyor | Temiz | Hareket biter. Sayaç başlangıçtan sonra gelen yığınlara düşer | `chores::tests::a_meal_during_the_dishes_leaves_its_own_dishes_waiting_once_the_washing_is_done` |
| Çalışıyor | Bekliyor (bitti) | Çalışırken gelen bir tetikleyici kendi yığınını, geldiği andan itibaren bekletir | `chores::tests::a_chore_done_comes_due_again_with_the_very_next_meal` |
| Çalışıyor | Bekliyor (kesildi) | İşçi yarıda durdurulur: çalışan döngü ona yazılır, sonraki çalışma yalnızca kalanı planlar | `body::chores::tests::a_robot_sent_home_midway_is_credited_its_loop_and_its_move_is_cut_not_finished`, `body::chores::tests::the_engram_cut_at_25_seconds_into_the_dishes_resumes_with_35_seconds_of_loop_and_finishing_clears_it` |

Ev işleri paneli ilerlemesi olan bir işi "Yarım kaldı · %40" / "Left unfinished · 40%" diye gösterir (`ChoreView.done`). Bu, `tests/ui/chores-time.test.ts` ve `tests/ui/status.test.tsx` içinde test edilir.

## Robota verilen bir iş

```mermaid
stateDiagram-v2
    [*] --> Docked
    Docked --> Walking: hand-off (row running)
    Walking --> Working: arrives at the item
    Walking --> Home: sent home (row cancelled)
    Working --> Home: move ends (row done)
    Working --> Home: sent home midway (row cut with work)
    Home --> Docked: settles in a dock
```

| Nereden | Nereye | Ne geçirir | Test |
|---|---|---|---|
| Bölmede | Yürüyor | `live`, boştaki bir robot bölmesindeyken ve o işte başka işçi yokken bir işi verir. İki kez verilen ya da engramın yaptığı bir iş robot göndermez, cevap `already` der | `tests::chores::a_chore_handed_twice_goes_to_one_robot_the_second_answer_says_one_is_on_it_and_a_screen_joining_midway_sees_it_work`, `body::chores::tests::one_worker_per_chore_a_chore_handed_twice_goes_to_one_robot_and_one_the_engram_does_goes_to_none` |
| Bölmede | (hiçbiri) | Bütün robotlar dışarıdadır: çağrının tamamı reddedilir (`LiveNoRobot`) ve hiçbir şey yazılmaz. Eşyası olmayan bir iş robot göndermez | `tests::chores::with_every_robot_out_more_chores_are_refused_whole_and_no_row_is_written_for_them`, `body::chores::tests::with_every_robot_out_a_further_chore_is_refused_and_no_robot_leaves_for_it`, `body::chores::tests::a_chore_whose_item_is_missing_sends_no_robot_and_leaves_every_dock_full` |
| Yürüyor | Çalışıyor | Varış zamanında `errands_tick`. Her ev işi eşyasına her bölmeden ulaşılabilir | `body::chores::tests::every_chore_spot_is_reachable_from_every_dock_so_no_robot_walks_through_a_wall` |
| Yürüyor ya da çalışıyor | Evine | Evren kapanır ya da bir saat boşluğu yalnızca son tike kadar hesaba yazılır | `body::chores::tests::a_time_skip_mid_chore_credits_the_robot_and_the_engram_only_up_to_the_last_tick` |
| Çalışıyor | Evine | Engramdan aynı iş istenir: robot emeğiyle evine döner, kalanı engram yapar | `body::chores::tests::the_engram_taking_over_a_chore_a_robot_is_doing_sends_the_robot_home_with_credit_and_does_only_the_rest` |
| Çalışıyor | Evine | Hareket biter: satır `done`, iş temizlenir | `tests::chores::three_chores_handed_to_robots_by_a_chat_that_ends_are_finished_through_many_sweeps_and_stay_cleared_after_a_restart` |
| Çalışıyor | Evine | Beden taraması yalnızca gerçekten takılıp kalmış bir işi kapatır (bitiş zamanının üstünden bir tarama daha geçmiştir) | `body::chores::tests::the_sweep_keeps_every_actor_doing_live_work_and_lists_only_the_truly_orphaned_ones` |
| Yürüyor ya da çalışıyor | (durdu) | Uygulama kapanır: `App::life_shutdown` çalışan satırları emeğiyle keser, yürüyenleri iptal eder | `tests::chores::a_robot_chore_keeps_its_progress_while_it_runs_and_a_shutdown_midway_stores_it_so_the_restart_resumes_it` |
| Yürüyor ya da çalışıyor | (çöktü) | Sonraki açılışta `activity::recover` ilerlemesi saklı satırları keser, kalanları iptal eder | `tests::chores::after_a_crash_with_no_shutdown_the_chores_come_back_cut_with_their_work_shown_unfinished_and_resumable`, `tests::chores::a_crash_recovers_chore_rows_with_saved_progress_as_cut_with_their_work_and_only_unstarted_ones_as_cancelled` |
| (durdu ya da çöktü) | Yürüyor | Evren yeniden açılınca bir robotun başında olduğu her işe aynı iş ve kaynak için bir robot döner ve yalnızca kalan işi planlar (aşağıda) | `tests::chores::a_robot_stopped_by_a_restart_goes_back_to_its_chore_for_the_same_job_and_finishes_only_what_was_left` |
| Evine | Bölmede | Yürüyüş ve asansör bitince `robot_back` onu bölmesine yerleştirir | `body::robots::tests::a_robot_back_at_a_full_dock_sends_the_one_inside_down_and_the_platform_comes_up_empty_first` |

Robotu durdurmayanlar:
- işi veren sohbet işinin bitmesi;
- engramın durdurulması, `now` ile başka bir şeye geçmesi ya da uyuması;
- engramın başka bir ev işi yapması.

Testler: `body::chores::tests::the_engram_switched_to_another_activity_with_now_or_stop_leaves_the_robots_working`, `body::chores::tests::a_robot_keeps_working_while_the_engram_sleeps`, `body::chores::tests::a_robot_handed_a_chore_while_the_engram_is_mid_chore_works_beside_it_and_both_finish`.

## Hatırlatmalar ve devralmalar

Kural her ev işi için aynıdır. Bir işin birikmesi onun ihmal aşamasıdır: zamanla (`stage_ms`, her iş için `server/src/rules/chores.rs` içinde) ve bulaşık, masa ve çöpte yığınlarla (`stage_piles`) büyür; hangisi önce gelirse.

- **Birikme 1** yalnızca listelenir (burada notunda "Bekleyen ev işleri: …"). Engrama hatırlatılmaz.
- **Birikme 2'den itibaren** iş engrama hatırlatılır: her işin aldığı burada notunda ve başka zaman yalnızca kişiye yazıp yazmamayı soran uyanma isteminde. Hatırlatma her işi birikmesi ve ne kadardır beklediğiyle adlandırır ve engramı evi derli toplu tutmaya dürter: işi yapmak ya da `live` içinde `robot: true` ile boştaki bir robota vermek. Uyanma istemi ev işlerinin yazma kararından ayrı olduğunu da söyler. Metinler `ChoreWords::Remind`, `ChoreWords::RemindItem` (`server/src/text/chores.rs`) ve `WakeWords::Chores` (`server/src/text.rs`) içindedir. Test: `chores::tests::a_chore_at_build_up_one_is_not_reminded_and_from_build_up_two_on_the_note_and_the_wake_name_it_with_its_build_up_and_wait`.
- **Birikme 3'te altı saat** (`AUTO_ROBOT_MS`) kimse işe el atmadıysa (`Stage::chore_taken`: robot işi yok, engramın süren ya da sıradaki etkinliği değil) boştaki bir robot işi devralır. `App::chores_auto`, evren açıkken her `chore_auto_every_ms` (10 sn) bakar, gece gündüz aynı sıklıkta, ve robotu `Stage::hand_on_its_own` ile gönderir. Bu, `hand_chores`'un yaptığı aktarmanın aynısıdır (`robot_chore`, sonra `errand_by`): bölmeden çıkış, eşyadaki hareket, eve dönüş, robot satırı ve robotun durumu aynıdır; yalnızca engramın robot emir konsoluna yürüyüşü yoktur, çünkü emri veren yoktur. Satırın işi yoktur, kaynağı `auto`'dur, etkinlik günlüğü onu "Robot kendiliğinden devraldı: …" diye gösterir ve sunucu iş adıyla ve `waited_ms` (birikme 3'te ne kadar durduğu) ile `chore_auto_robot` kaydını yazar. Boşta robot yoksa sonraki bakış yeniden dener; ilk dönen robot işi alır. Burada notu engrama son 12 saatte (`AUTO_TOLD_MS`) robotların kendiliğinden devraldığı işleri ve her birinin durumunu söyler. Testler: `body::chores::tests::a_robot_that_takes_a_chore_over_on_its_own_walks_works_and_reports_exactly_as_one_the_engram_hands`, `body::chores::tests::a_chore_the_engram_handed_or_is_doing_is_never_taken_over_and_with_no_robot_idle_the_takeover_waits_for_one`, `chores::tests::the_note_tells_the_chores_robots_took_over_on_their_own_with_the_latest_state_of_each`.
- **Devralma saati** işin birikme 3'e vardığı andır. Zamanlı bir iş oraya saklı zaman noktalarının belirlediği anda varır (`since` ya da `done_at` artı `stage_ms[1]`); yığınlı bir iş yığınlarının birikme 3'e vardığı anı `worst_since` sütununda tutar. Bu sütun öteki zaman noktaları gibi kapalı süreyle kayar; böylece yeniden başlatma işi aynı anda devralır ve kapalı zaman sayılmaz. Yapılan bir iş saati baştan başlatır. Testler: `chores::tests::a_chore_is_taken_over_six_hours_after_it_reached_build_up_three_by_its_piles_or_by_its_time_and_doing_it_stops_the_clock`, `chores::tests::the_takeover_clock_is_stored_so_a_restart_takes_the_chore_over_at_the_same_moment_and_a_closed_span_moves_it`.

Engram devralmadan önce bir işi her zaman yine kendisi yapabilir ya da bir robota verebilir.

## Yeniden başlatmadan sonra sürdürmek

Bir kapanış (`Stage::life_shutdown`) ya da çökme (`activity::recover`) bir işin başındaki her robotu durdurur; satır eskisi gibi emeğiyle `cut` ya da `cancelled` olarak biter. İkisi de o robotu kimin istediğini işin `resume_job` ve `resume_source` sütunlarına not eder. Evren yeniden açılınca `App::chores_auto` önce not edilen her işe aynı iş ve kaynak için bir robot gönderir; robot yalnızca kalan işi planlar (saklı `worked_ms` değerinin `plan_ms` karşılığı). Kesilen satır gerçek durumunu korur, işi yeni bir satır bitirir. Not, bir robot işe dönünce, engram zaten işin başındaysa ya da iş yapılmış veya artık beklemiyorsa silinir. Engramın yaptığı bir iş not edilmez: ilerlemesi ve devralma saati sürerek engramı bekler, ev işleri paneli onu biri bitirene kadar "Yarım kaldı · %8" / "Left unfinished · 8%" diye göstermeyi sürdürür. Testler: `body::chores::tests::a_shutdown_leaves_a_note_to_send_a_robot_back_for_every_robot_at_a_chore_with_who_had_asked_for_it`, `chores::tests::a_robot_left_at_a_chore_by_a_stop_is_noted_for_its_asker_until_the_chore_is_done_and_a_timed_chore_keeps_its_time`, `tests::chores::a_robot_stopped_by_a_restart_goes_back_to_its_chore_for_the_same_job_and_finishes_only_what_was_left`.

Üç sütun, yalnızca onları ekleyen şema sürümü 30 (`chores::SCHEMA_AUTO`) ile gelir: var olan her satır değerlerini korur ve zaten birikme 3'teki yığınlı bir iş, panelin gösterdiği gibi geldiği andan sayılır. Test: `chores::tests::the_takeover_columns_come_with_an_upgrade_that_keeps_every_chore_and_an_old_stack_counts_from_when_it_came`.

Ses: bir işi devralan ya da işine dönen robot, robota verilen bir işin seslerini çıkarır (bölme, asansör, yürüyüş ve işin kendi hareketi). Yeni bir ses olayı yoktur.

## Evin gösterdiği

Bekleyen bir iş evde, evin bloklu üslubunda, ortada bırakılmış gerçek eşyalar olarak görünür (`src/scene/neglect.ts`). Her aşama bir öncekinden açıkça daha kötüdür:

| İş | 1. birikim | 2. birikim | 3. birikim |
|---|---|---|---|
| Bulaşık | Çatalı ve yemeğiyle bırakılmış bir tabak, soğumuş kahveli bir kupa, alçak bir yığın | Tabakların arasında yemekle yığın büyür; yanık artıklı bir tava, kaşıklı kâseler, bir bardak; lavaboda tabaklar ve bir kupa | Eğik üçüncü bir yığın, yemekli başka tabaklar, başka kupalar, her yerde çatal bıçak; lavaboyu bir tencere, dik duran tabaklar, bir kâse ve bir bardak doldurur |
| Masa | Bir tabak ve çatal, altında halka kalmış bir kupa, kırıntılar | Buruşmuş bir peçete, dökülmüş bir içecek, daha çok kırıntı, ikinci bir halka | İkinci bir tabak, ekmek kabukları, ikinci bir döküntü |
| Yatak | Geri atılıp toplanmış yorgan, bükülmüş çarşaf, yamuk bir yastık | Daha çok yorgan kıvrımı, üstüne atılmış bir tişört, yandan kayan yorgan | Yerde yorgan ve bir yastık, ayak ucundan sarkan kot, yatağın yanında bir çorap |
| Çöp | Ağzından taşıp kapağı kaldıran torba, ona sıkışmış bir ambalaj, buruşuk bir kâğıt | Yığının üstünde bir kutu ve bir muz kabuğu, yanlardan taşan torba | Kovanın yanında bağlanmış ikinci bir torba, yerde ambalajlar ve bir kutu |
| Çamaşır | Çizgili bir havlu, kolu kenardan sarkan bir tişört | Önden iki paçası sarkan kot, çoraplar, ikinci bir tişört | Yığın sepetten taşar; kenardan sarkan bir tişört, yerde bir havlu ve çoraplar |
| Katlama | Ütü masasında buruşuk bir tişört ve havlu | Yığına iki giysi daha | Temiz çamaşır yığını yediye çıkar |
| Ütü | İki katlanmış gömlek | Dört | Yedi |
| Süpürme | Köşelerde, TV ünitesinin ve kanepenin yanında toz yumakları, masanın yanında kırıntı yığını, bir duvar dibinde gri toz çizgisi | Daha büyük yumaklar, kanepenin yanında kırıntı yığını, düşmüş bir ambalaj ve bir kutu, yürüme yollarında gri bir toz tabakası | Kanepenin, duvarların ve köşelerin çevresinde büyük yumaklar, masanın, kanepenin ve adanın çevresinde kırıntı yığınları, cips paketi, pizza kutusu, buruşuk kâğıt, çoraplar, daha çok toz tabakası ve çizgi |
| Yer silme | Mutfak kapısından adım adım ayakkabı izleri | İzler adaya varır; kurumuş bir döküntü | Holden ikinci bir iz; ikinci bir döküntü |
| Banyo | Yerde bir havlu, küvette koyu bir kir çizgisi, lavaboda kir halkası, tezgâhta sıkılmış bir diş macunu tüpü, aynada sıçramalar | Kirli bir banyo paspası, duş teknesinin kenarlarında kir ve derzlerinde pislik, bir çorap, boş bir tuvalet kâğıdı rulosu | Yerde bir gömlek ve kot, daha çok havlu, havluyla tıka basa dolu bir çamaşır torbası, tezgâhta sabun birikintisi |
| Toz | Kitaplıkta, sehpada, TV konsolunda ve gardıropta gri bir toz tabakası | Raf kenarlarında ve TV konsolunda toz topakları | Daha kalın tabaka, sehpada topaklar, oda köşelerinin dibinde ve kitaplığın köşesinde örümcek ağları |
| Camlar | Camda bir pus, iki el izi | Damla izleri, silme çizgileri, bir el izi daha | Daha çok damla, çizgi ve iz |
| Arıtıcı filtresi | Kapak ızgarasında hav | Daha çok hav | Izgara tıkanır |
| Tank kontrolü | Tanktan inen bir damla | Kızakta ıslak bir leke | Yerde bir su birikintisi |

Yaşam destek işleri makine dairesinin lambalarında da görünür: yeşil, kehribar, turuncu, sonra kırmızı. Bir lamba yeni rengine `LAMP_EASE` saniyede yumuşakça geçer; 3. birikimde uyarı olarak yanıp söner (`LAMP_BLINK`; azaltılmış harekette doğrudan geçer ve sabit kalır).

**Nasıl birikir.** Bir işin düzeyi, sunucunun gönderdiği aşama zamanları arasında 0'dan 3'e akar (`levelOf`). Aşamalar tek bir birikimin kilometre taşlarıdır; dağınıklık aralarında birer birer büyür. Her eşyanın geldiği bir düzey vardır; bir yere konan eşya yer açmak için hiç kımıldamaz ya da değişmez. Gösterilen düzey saniyede `NEGLECT.rise` düzey tırmanır; yığınların öne çektiği bir aşamanın (bir yemek, bir atıştırmalık) yeni eşyaları birbiri ardına gelir. Bir eşya, durduğu yerden `NEGLECT.grow` saniyede büyüyerek kısa bir oturmayla gelir; toz tabakası ve camdaki pus belirerek gelir. Hiçbir şey hedefini aşmaz ve katılar hiç yarı saydam çizilmez.

**İş onu nasıl temizler.** Ekran işi aktör karelerinden okur (`choreWork`). Engram, işi verdiği bir robot ve işi kendiliğinden devralan bir robot aynı biçimde okunur. Her eşyanın, işin ona ulaştığı sırada bir yeri vardır:
- bulaşık, son konan ilk kalkar;
- masa, bir uçtan öbür uca;
- yer, süpürgenin ya da paspasın çalıştığı yerden dışarı doğru (süpürmenin toz tabakası da onunla birlikte solar);
- banyo, önce duş;
- toz, önce kitaplık;
- camlar, cam boyunca şerit şerit.

İş bir eşyanın payını geçince eşya `NEGLECT.gone` saniyede gider. İşin ilerlemesi, sunucunun saydığı iş (`ChoreView.done`, birkaç saniyede bir kaydedilir) ile o andan beri geçen döngü süresidir. Bu yüzden ortadan katılan bir ekran, baştan izleyen ekranın gösterdiğini bir kayıt adımı içinde gösterir. İki hareket, temizliği döngüsünde değil girişinde yapar (`NEGLECT_ENTER`): şişmiş çöp torbası kaldırılırken, sepetin yükü kaldırılırken gider. Yarıda kesilen iş temizlediğini korur; yeniden yüklemeden sonra da yarısı yapılmış iş, dağınıklığının yarısını gösterir. Hiç iş görülmeden temizlenen bir iş (hareket kaçırıldıysa) `NEGLECT.unwind` saniyede sırayla çözülür.

**Yetişme.** Ekran çizerken farklı gelen bir anlık görüntüye her değişiklikte olduğu gibi yumuşakça geçilir. Pencere gizliyken ya da ilk kareden önce değişen şey hemen görünür ([yetişme kuralı](architecture.md#parça-sınırı-kuralı)). Tek ileri sarma budur ve yalnızca kimsenin görmediği yerde olur.

**Maliyet.** Her şey üç birleşik ağda (katı, tabaka, cam) çizilir. Her karede yalnızca değişen parçalar yeniden yazılır; üçgen sayısını 3. birikimdeki dağınıklık sınırlar.

**Ses.** SESSİZ. Kimsenin izlemediği bir birikim tıngırdamamalı; temizlik, iş hareketlerinin kendi sesleriyle duyulur. Yeni ses olayı yoktur.

**Testler.**
- `tests/neglect-motion.test.ts` sıçrama kapısıdır: birikim, yığınlar, iş, kesilme, çözülme, anlık görüntüler, gizlenen pencere, ortadan katılan ekran ve kendiliğinden devralınan bir iş.
- `tests/neglect.test.ts` bir aşamanın yalnızca eklediğini, düzeyleri ve iş sürelerinin ve giriş işaretlerinin sunucuya ve hareketlere eşit olduğunu denetler.
- `tests/neglect-sight.test.ts` evdeki her işin her aşamada varsayılan kameradan göründüğünü, tabakanın gerçek yüzeylerde durduğunu ve hiçbir şeyin aynı düzlemi paylaşmadığını denetler.
- `tests/style.test.ts` her parçanın bloklu olduğunu denetler.

## Evrenler

Her evrenin kendi sahnesi ve `chores` tablosunda kendi satırları vardır. Bu, `chores::tests::the_work_start_and_late_meals_are_kept_per_world_and_survive_a_restart` içinde test edilir.

## Rastgele denetim

`body::chores::props::random_hand_offs_engram_chores_meals_sweeps_restarts_and_time_keep_every_chore_invariant` şunlardan rastgele diziler oynatır:
- robota verilen işler ve engramın yaptığı ev işleri;
- öğünler, duşlar ve uykular;
- engramın durdurulması ve başka bir şeye geçirilmesi;
- taramalar, saat boşlukları, düzgün yeniden başlatmalar ve çökmeler;
- zamanın ilerlemesi.

Her adımdan sonra yukarıdaki kuralları saklanan duruma karşı denetler:
- ilerlemeyi ve sınırını;
- sayacı olup bitene karşı, birikme aşamasını sayaca karşı;
- paneli saklanan duruma karşı;
- her işte tek işçiyi ve işi olmadan dışarıda hiçbir robot bulunmamasını;
- çalışan bir robotun konumunu ve hareketini, yeniden bağlanan bir ekranın gördüğü gibi;
- her satırın bir kez bitmesini.

Her test çalıştırmasında altı sabit tohumla çalışır. Daha fazla tohumu yerelde `world/server` içinde `ENGRAM_WORLD_CHORE_SEEDS=300 cargo test --lib body::chores::props` ile çalıştır.
