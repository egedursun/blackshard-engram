# Ev işleri ve robota verilen işler

Türkçe · [English](../en/chores.md)

Bu not, evren sunucusunda bir ev işinin ve bir robota verilen işin geçtiği durumları, birinden ötekine neyin geçirdiğini ve her geçişi sabitleyen testi anlatır. [Mimari](architecture.md) özetini ve [kullanım rehberini](user-guide.md#robotlar) tamamlar. Ev işi kuralları (tetikleyiciler, aralıklar, birikme aşamaları) `server/src/rules/chores.rs` dosyasındadır. Durum `server/src/chores.rs` dosyasında (`chores` tablosu), işi yapan bedenler `server/src/body/chores.rs` (robotlar) ve `server/src/body/life.rs` (engram) dosyalarındadır. Test adları koddaki gibi İngilizcedir.

## Her zaman geçerli kurallar

- **Her işte tek bir işçi.** Bir ev işinde aynı anda en fazla bir robot ya da engram çalışır.
- **İlerleme iş bitene kadar yalnızca büyür.** Bir işin `worked_ms` değeri iş bitmedikçe azalmaz ve işin süresinin hep altında kalır.
- **Kapalı geçen zaman bir işi yaşlandırmaz.** Evren kapalıyken her işin zaman noktaları (`done_at`, `since`, `late_since` ve `worst_since`) ihtiyaçların atladığı kapalı süre kadar ileri kayar. Bekleyen bir iş evren kapandığındaki birikmesiyle sürer, zamanlı bir iş tam o süre kadar geç gelir. Süreyi `Stage::freeze_to` verir, ihtiyaç yazımıyla (`LifeWrite::Needs.frozen`) gider ve aynı işlemde `timers::freeze` (o da `chores::freeze` çağırır) uygular. `chores` tablosuna yeni bir zaman sütunu eklenirse `State::shifted` onu kaydırana kadar `chores::tests::every_time_anchor_of_a_chore_moves_by_the_closed_span_and_nothing_else_does` başarısız olur.
- **Yalnızca döngü sayılır.** Bir hareketin girişi ve yürüyüşler hiçbir şey kazandırmaz; evrenin görmediği zaman (makine uyuduktan sonraki bir saat boşluğu gibi) da kazandırmaz.
- **Bölmesinin dışındaki her robotun canlı bir işi vardır.** Yoksa evine dönüyordur.
- **Her etkinlik satırı bir kez biter:** `done`, `cut` ya da `cancelled`. `done` yalnızca bitti diye saklanan satırda gösterilir.
- **Ekranın gösterdiği sunucunun durumudur.** Ev işleri paneli saklanan durumun `chores::view` hâlidir.

## Bir ev işi

| Nereden | Nereye | Ne geçirir | Test |
|---|---|---|---|
| Temiz | Bekliyor | Bir öğün, atıştırma, meyve, duş ya da uyku sayaca ekler (`chores::record`) ya da zamanlı işin aralığı dolar | `chores::tests::a_meal_brings_the_dishes_and_the_table_and_the_stack_grows_with_each_meal_until_washed`, `chores::tests::timed_chores_count_down_in_real_time_and_thicken_while_they_wait` |
| Bekliyor | Bekliyor | Yeni tetikleyiciler birikmeyi büyütür | `chores::tests::sleep_brings_the_bed_and_bites_fill_the_bin_which_overflows_in_three_stages` |
| Bekliyor | Atandı | `live` içinde `robot: true` boştaki bir robotu gönderir (`Stage::robot_chore`) ya da engramdan iş istenir | `body::chores::tests::an_idle_robot_walks_to_the_chore_plays_its_move_goes_home_and_the_chore_is_done` |
| Bekliyor | Atandı (kendiliğinden) | İş birikme 3'te altı saat kimse el atmadan durmuştur: boştaki bir robot devralır (`App::chores_auto`, aşağıda) | `tests::chores::a_chore_left_six_hours_at_build_up_three_goes_to_an_idle_robot_unless_the_engram_handed_it_first_and_the_note_says_so` |
| Atandı | Çalışıyor | İşçi eşyaya varır; `LifeWrite::Began` başlangıçtaki sayacı saklar | `chores::tests::a_meal_during_the_dishes_leaves_its_own_dishes_waiting_once_the_washing_is_done` |
| Çalışıyor | Çalışıyor | Her yaşam yazımı (5 sn) `worked_ms` değerini ve robot satırının ilerlemesini saklar | `body::chores::tests::running_chores_keep_their_progress_while_they_run_and_a_shutdown_stores_it_with_a_cut_row` |
| Çalışıyor | Temiz | Hareket biter; sayaç başlangıçtan sonra gelen yığınlara düşer | `chores::tests::a_meal_during_the_dishes_leaves_its_own_dishes_waiting_once_the_washing_is_done` |
| Çalışıyor | Bekliyor (yarım) | İşçi yarıda durdurulur: çalışan döngü ona yazılır, sonraki çalışma yalnızca kalanı planlar | `body::chores::tests::the_engram_cut_at_25_seconds_into_the_dishes_resumes_with_35_seconds_of_loop_and_finishing_clears_it` |

Ev işleri paneli ilerlemesi olan bir işi "Yarım kaldı · %40" diye gösterir (`ChoreView.done`).

## Robota verilen bir iş

| Nereden | Nereye | Ne geçirir | Test |
|---|---|---|---|
| Bölmede | Yürüyor | `live` bir işi boştaki bir robota verir ve o işte başka işçi yoktur. İki kez verilen ya da engramın yaptığı bir iş robot göndermez, cevap `already` der | `body::chores::tests::one_worker_per_chore_a_chore_handed_twice_goes_to_one_robot_and_one_the_engram_does_goes_to_none` |
| Bölmede | (hiçbiri) | Bütün robotlar dışarıdadır: çağrının tamamı reddedilir (`LiveNoRobot`) | `tests::chores::with_every_robot_out_more_chores_are_refused_whole_and_no_row_is_written_for_them` |
| Yürüyor | Çalışıyor | Varış zamanında `errands_tick` | `body::chores::tests::every_chore_spot_is_reachable_from_every_dock_so_no_robot_walks_through_a_wall` |
| Çalışıyor | Evine | Hareket biter: satır `done`, iş temizlenir | `tests::chores::three_chores_handed_to_robots_by_a_chat_that_ends_are_finished_through_many_sweeps_and_stay_cleared_after_a_restart` |
| Yürüyor ya da çalışıyor | (durdu) | Uygulama kapanır: `App::life_shutdown` çalışan satırları emeğiyle keser, yürüyenleri iptal eder | `tests::chores::a_robot_chore_keeps_its_progress_while_it_runs_and_a_shutdown_midway_stores_it_so_the_restart_resumes_it` |
| Yürüyor ya da çalışıyor | (çöktü) | Sonraki açılışta `activity::recover` ilerlemesi saklı satırları keser, kalanları iptal eder | `tests::chores::a_crash_recovers_chore_rows_with_saved_progress_as_cut_with_their_work_and_only_unstarted_ones_as_cancelled` |
| (durdu ya da çöktü) | Yürüyor | Evren yeniden açılınca bir robotun başında olduğu her işe aynı iş ve kaynak için bir robot döner ve yalnızca kalan işi planlar (aşağıda) | `tests::chores::a_robot_stopped_by_a_restart_goes_back_to_its_chore_for_the_same_job_and_finishes_only_what_was_left` |

Robotu durdurmayanlar: işi veren sohbetin bitmesi; engramın durdurulması, `now` ile başka bir şeye geçmesi ya da uyuması; engramın başka bir ev işi yapması.

## Hatırlatmalar ve devralmalar

Kural her ev işi için aynıdır. Bir işin birikmesi onun ihmal aşamasıdır: zamanla (`stage_ms`, her iş için `server/src/rules/chores.rs` içinde) ve bulaşık, masa ve çöpte yığınlarla (`stage_piles`) büyür; hangisi önce gelirse.

- **Birikme 1** yalnızca listelenir (burada notunda "Bekleyen ev işleri: …"). Engrama hatırlatılmaz.
- **Birikme 2'den itibaren** iş engrama hatırlatılır: her işin aldığı burada notunda ve, başka türlü yalnızca kişiye yazıp yazmamayı soran uyanma isteminde. Hatırlatma her işi birikmesi ve ne kadardır beklediğiyle adlandırır ve engramı evi derli toplu tutmaya dürter: işi yapmak ya da `live` içinde `robot: true` ile boştaki bir robota vermek. Uyanma istemi ev işlerinin yazma kararından ayrı olduğunu da söyler. Metinler `ChoreWords::Remind`, `ChoreWords::RemindItem` (`server/src/text/chores.rs`) ve `WakeWords::Chores` (`server/src/text.rs`) içindedir. Test: `chores::tests::a_chore_at_build_up_one_is_not_reminded_and_from_build_up_two_on_the_note_and_the_wake_name_it_with_its_build_up_and_wait`.
- **Birikme 3'te altı saat** (`AUTO_ROBOT_MS`) kimse işe el atmadıysa (`Stage::chore_taken`: robot işi yok, engramın süren ya da sıradaki etkinliği değil) boştaki bir robot işi devralır. `App::chores_auto`, evren açıkken her `chore_auto_every_ms` (10 sn) bakar, gece gündüz aynı sıklıkta, ve robotu `Stage::hand_on_its_own` ile gönderir. Bu, `hand_chores`'un yaptığı aktarmanın aynısıdır (`robot_chore`, sonra `errand_by`): bölmeden çıkış, eşyadaki hareket, eve dönüş, robot satırı ve robotun durumu aynıdır; yalnızca engramın robot emir konsoluna yürüyüşü yoktur, çünkü emri veren yoktur. Satırın işi yoktur, kaynağı `auto`'dur, etkinlik günlüğü onu "Robot kendiliğinden devraldı: …" diye gösterir ve sunucu iş adıyla ve `waited_ms` (birikme 3'te ne kadar durduğu) ile `chore_auto_robot` kaydını yazar. Boşta robot yoksa sonraki bakış yeniden dener; ilk dönen robot işi alır. Burada notu engrama son 12 saatte (`AUTO_TOLD_MS`) robotların kendiliğinden devraldığı işleri ve her birinin durumunu söyler. Testler: `body::chores::tests::a_robot_that_takes_a_chore_over_on_its_own_walks_works_and_reports_exactly_as_one_the_engram_hands`, `body::chores::tests::a_chore_the_engram_handed_or_is_doing_is_never_taken_over_and_with_no_robot_idle_the_takeover_waits_for_one`, `chores::tests::the_note_tells_the_chores_robots_took_over_on_their_own_with_the_latest_state_of_each`.
- **Devralma saati** işin birikme 3'e vardığı andır. Zamanlı bir iş oraya saklı zaman noktalarının belirlediği anda varır (`since` ya da `done_at` artı `stage_ms[1]`); yığınlı bir iş yığınlarının birikme 3'e vardığı anı `worst_since` sütununda tutar. Bu sütun öteki zaman noktaları gibi kapalı süreyle kayar; böylece yeniden başlatma işi aynı anda devralır ve kapalı zaman sayılmaz. Yapılan bir iş saati baştan başlatır. Testler: `chores::tests::a_chore_is_taken_over_six_hours_after_it_reached_build_up_three_by_its_piles_or_by_its_time_and_doing_it_stops_the_clock`, `chores::tests::the_takeover_clock_is_stored_so_a_restart_takes_the_chore_over_at_the_same_moment_and_a_closed_span_moves_it`.

Engram devralmadan önce bir işi her zaman yine kendisi yapabilir ya da bir robota verebilir.

## Yeniden başlatmadan sonra sürdürmek

Bir kapanış (`Stage::life_shutdown`) ya da çökme (`activity::recover`) bir işin başındaki her robotu durdurur; satır eskisi gibi emeğiyle `cut` ya da `cancelled` olarak biter. İkisi de o robotu kimin istediğini işin `resume_job` ve `resume_source` sütunlarına not eder. Evren yeniden açılınca `App::chores_auto` önce not edilen her işe aynı iş ve kaynak için bir robot gönderir; robot yalnızca kalan işi planlar (saklı `worked_ms` değerinin `plan_ms` karşılığı). Kesilen satır gerçek durumunu korur, işi yeni bir satır bitirir. Not, bir robot işe dönünce, engram zaten işin başındaysa ya da iş yapılmış veya artık beklemiyorsa silinir. Engramın yaptığı bir iş not edilmez: ilerlemesi ve devralma saati sürerek engramı bekler, ev işleri paneli onu biri bitirene kadar "Yarım kaldı · %8" diye göstermeyi sürdürür. Testler: `body::chores::tests::a_shutdown_leaves_a_note_to_send_a_robot_back_for_every_robot_at_a_chore_with_who_had_asked_for_it`, `chores::tests::a_robot_left_at_a_chore_by_a_stop_is_noted_for_its_asker_until_the_chore_is_done_and_a_timed_chore_keeps_its_time`, `tests::chores::a_robot_stopped_by_a_restart_goes_back_to_its_chore_for_the_same_job_and_finishes_only_what_was_left`.

Üç sütun yalnızca onları ekleyen şema sürümü 30 (`chores::SCHEMA_AUTO`) ile gelir: var olan her satır değerlerini korur ve zaten birikme 3'teki yığınlı bir iş, panelin gösterdiği gibi geldiği andan sayılır. Test: `chores::tests::the_takeover_columns_come_with_an_upgrade_that_keeps_every_chore_and_an_old_stack_counts_from_when_it_came`.

Ses: bir işi devralan ya da işine dönen robot, robota verilen bir işin seslerini çıkarır (bölme, asansör, yürüyüş ve işin kendi hareketi). Yeni bir ses olayı yoktur.

## Evrenler

Her evrenin kendi sahnesi ve `chores` tablosunda kendi satırları vardır. Test: `chores::tests::the_work_start_and_late_meals_are_kept_per_world_and_survive_a_restart`.

## Rastgele denetim

`body::chores::props::random_hand_offs_engram_chores_meals_sweeps_restarts_and_time_keep_every_chore_invariant` rastgele dizilerle aktarmaları, engramın işlerini, öğünleri, duşları ve uykuları, durdurmaları, süpürmeleri, saat boşluklarını, düzgün kapanışları, çökmeleri ve zamanın ilerlemesini oynatır ve her adımdan sonra yukarıdaki kuralları saklanan duruma karşı denetler. Her test çalıştırmasında altı sabit tohumla çalışır; `world/server` içinde `ENGRAM_WORLD_CHORE_SEEDS=300 cargo test --lib body::chores::props` ile daha fazlası çalıştırılır.
