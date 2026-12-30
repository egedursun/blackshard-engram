# Chores and robot hand-offs

This note describes the states a chore and a robot hand-off pass through on the world server, what moves them from one state to the next, and the test that pins each move. It complements the [Architecture](architecture.md) overview and the [user guide](user-guide.md#robots). Türkçesi: [Ev işleri ve robota verilen işler](../tr/chores.md). The chore rules (triggers, intervals, neglect stages) live in `server/src/rules/chores.rs`. The state is kept in `server/src/chores.rs` (the `chores` table), and the bodies that do the work live in `server/src/body/chores.rs` (robots) and `server/src/body/life.rs` (the engram).

## The rules everything keeps

- **One worker per chore.** At most one robot or the engram works on a chore at a time.
- **Progress only grows until the chore is done.** A chore's `worked_ms` never decreases except when it is done, and it always stays below the chore's length.
- **Closed time does not age a chore.** While the world is closed, every chore's time anchors (`done_at`, `since`, `late_since` and `worst_since`) move forward by the closed span, the same span the needs skip. A waiting chore resumes at the stage it had when the world closed, and a timed chore comes due later by exactly that span. The span comes from `Stage::freeze_to`, travels in the needs write (`LifeWrite::Needs.frozen`) and is applied by `timers::freeze` (which calls `chores::freeze`) in the same transaction, so the needs and the chores can never drift apart. A graceful close, a crash while closed, a restart into a closed world and a clock gap all reopen to the same state. A restart while open moves nothing. A new time column in the `chores` table fails `chores::tests::every_time_anchor_of_a_chore_moves_by_the_closed_span_and_nothing_else_does` until `State::shifted` moves it. Tests: `body::life::frozen::a_closed_world_keeps_every_chore_at_its_stage_and_opening_moves_the_due_times_by_exactly_the_closed_span`, `body::life::frozen::a_crash_while_closed_and_a_graceful_close_reopen_to_the_same_chores_and_needs`, `body::life::frozen::a_restart_while_open_moves_no_chore_and_a_server_down_time_freezes_needs_and_chores_alike`, `body::life::frozen::a_clock_gap_while_open_counts_as_closed_for_the_chores_as_for_the_needs`, `tests::chores::a_closed_world_keeps_every_chore_where_it_was_and_a_screen_that_opens_it_sees_the_same_stages`.
- **Only the loop counts.** The enter of a move and any walk earn nothing. Time the world did not see, such as a clock gap after the machine slept, earns nothing either.
- **Every robot out of its dock has a live hand-off.** Otherwise it is going home.
- **Every activity row ends once**, as `done`, `cut` or `cancelled`. `done` is shown only for a row stored as done.
- **What a screen shows is the server state.** The chores panel is `chores::view` of the stored state, and a screen that reconnects sees a working robot at its item with the same move, start and length as the live event.

## A chore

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

| From | To | Trigger | Test |
|---|---|---|---|
| Clean | Waiting | A meal, snack, fruit, shower or sleep adds to the tally (`chores::record`), or a timed chore's interval passes | `chores::tests::a_meal_brings_the_dishes_and_the_table_and_the_stack_grows_with_each_meal_until_washed`, `chores::tests::timed_chores_count_down_in_real_time_and_thicken_while_they_wait` |
| Waiting | Waiting | Further triggers raise the neglect stage | `chores::tests::sleep_brings_the_bed_and_bites_fill_the_bin_which_overflows_in_three_stages` |
| Waiting | Assigned | `live` with `robot: true` sends an idle robot (`Stage::robot_chore`), or the engram is asked to do it | `body::chores::tests::an_idle_robot_walks_to_the_chore_plays_its_move_goes_home_and_the_chore_is_done` |
| Waiting | Assigned (on its own) | The chore has stood at build-up 3 for six hours with nobody on it: an idle robot takes it over (`App::chores_auto`, see below) | `tests::chores::a_chore_left_six_hours_at_build_up_three_goes_to_an_idle_robot_unless_the_engram_handed_it_first_and_the_note_says_so` |
| Assigned | Working | The worker reaches the item. `LifeWrite::Began` stores the tally at the start | `chores::tests::a_meal_during_the_dishes_leaves_its_own_dishes_waiting_once_the_washing_is_done` |
| Assigned | Waiting | The robot is sent home on the way: its row is `cancelled` and it earns nothing | `body::chores::tests::a_graceful_restart_cancels_a_robot_still_on_its_way_and_cuts_one_at_work_with_its_credit` |
| Working | Working | Every life write (5 s) saves `worked_ms` and the robot row's progress | `body::chores::tests::running_chores_keep_their_progress_while_they_run_and_a_shutdown_stores_it_with_a_cut_row` |
| Working | Clean | The move ends. The tally drops to the piles that came after the start | `chores::tests::a_meal_during_the_dishes_leaves_its_own_dishes_waiting_once_the_washing_is_done` |
| Working | Waiting (done) | A trigger while working leaves its own pile waiting, from the time it came | `chores::tests::a_chore_done_comes_due_again_with_the_very_next_meal` |
| Working | Waiting (cut) | The worker is stopped midway: it is credited the loop that ran, and the next run plans only the rest | `body::chores::tests::a_robot_sent_home_midway_is_credited_its_loop_and_its_move_is_cut_not_finished`, `body::chores::tests::the_engram_cut_at_25_seconds_into_the_dishes_resumes_with_35_seconds_of_loop_and_finishing_clears_it` |

The chores panel shows a chore with progress as "Yarım kaldı · %40" / "Left unfinished · 40%" (`ChoreView.done`). This is tested in `tests/ui/chores-time.test.ts` and `tests/ui/status.test.tsx`.

## A robot hand-off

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

| From | To | Trigger | Test |
|---|---|---|---|
| Docked | Walking | `live` hands a chore while an idle robot is docked and no worker has it. A chore handed twice, or one the engram is doing, sends no robot, and the answer says `already` | `tests::chores::a_chore_handed_twice_goes_to_one_robot_the_second_answer_says_one_is_on_it_and_a_screen_joining_midway_sees_it_work`, `body::chores::tests::one_worker_per_chore_a_chore_handed_twice_goes_to_one_robot_and_one_the_engram_does_goes_to_none` |
| Docked | (none) | Every robot is out: the whole call is refused (`LiveNoRobot`) and nothing is written. A chore with no item sends no robot | `tests::chores::with_every_robot_out_more_chores_are_refused_whole_and_no_row_is_written_for_them`, `body::chores::tests::with_every_robot_out_a_further_chore_is_refused_and_no_robot_leaves_for_it`, `body::chores::tests::a_chore_whose_item_is_missing_sends_no_robot_and_leaves_every_dock_full` |
| Walking | Working | `errands_tick` at the arrival time. Every chore item can be reached from every dock | `body::chores::tests::every_chore_spot_is_reachable_from_every_dock_so_no_robot_walks_through_a_wall` |
| Walking or Working | Home | The world closes, or a clock gap is credited only up to the last tick | `body::chores::tests::a_time_skip_mid_chore_credits_the_robot_and_the_engram_only_up_to_the_last_tick` |
| Working | Home | The engram is asked to do the same chore: the robot goes home with credit, and the engram does the rest | `body::chores::tests::the_engram_taking_over_a_chore_a_robot_is_doing_sends_the_robot_home_with_credit_and_does_only_the_rest` |
| Working | Home | The move ends: the row is `done` and the chore clears | `tests::chores::three_chores_handed_to_robots_by_a_chat_that_ends_are_finished_through_many_sweeps_and_stay_cleared_after_a_restart` |
| Working | Home | The body sweep retires only a hand-off that is truly stuck (its due time plus one sweep has passed) | `body::chores::tests::the_sweep_keeps_every_actor_doing_live_work_and_lists_only_the_truly_orphaned_ones` |
| Walking or Working | (stopped) | The app stops: `App::life_shutdown` cuts working rows with their work and cancels walking ones | `tests::chores::a_robot_chore_keeps_its_progress_while_it_runs_and_a_shutdown_midway_stores_it_so_the_restart_resumes_it` |
| Walking or Working | (crashed) | On the next start `activity::recover` cuts rows with saved progress and cancels the rest | `tests::chores::after_a_crash_with_no_shutdown_the_chores_come_back_cut_with_their_work_shown_unfinished_and_resumable`, `tests::chores::a_crash_recovers_chore_rows_with_saved_progress_as_cut_with_their_work_and_only_unstarted_ones_as_cancelled` |
| (stopped or crashed) | Walking | Once the world is open again, a robot goes back to every chore a robot was on, for the same job and source, and plans only the work left (see below) | `tests::chores::a_robot_stopped_by_a_restart_goes_back_to_its_chore_for_the_same_job_and_finishes_only_what_was_left` |
| Home | Docked | `robot_back` settles it at its dock once the walk and the lift are over | `body::robots::tests::a_robot_back_at_a_full_dock_sends_the_one_inside_down_and_the_platform_comes_up_empty_first` |

What does not stop a robot:
- the chat job that handed the chore ending;
- the engram being stopped, switched to something else with `now`, or going to sleep;
- the engram doing another chore.

Tests: `body::chores::tests::the_engram_switched_to_another_activity_with_now_or_stop_leaves_the_robots_working`, `body::chores::tests::a_robot_keeps_working_while_the_engram_sleeps`, `body::chores::tests::a_robot_handed_a_chore_while_the_engram_is_mid_chore_works_beside_it_and_both_finish`.

## Reminders and takeovers

The same rule holds for every chore. The build-up of a chore is its neglect stage: it grows with time (`stage_ms`, per chore in `server/src/rules/chores.rs`) and, for the dishes, the table and the trash, with the piles (`stage_piles`), whichever comes first.

- **Build-up 1** is only listed ("Chores waiting: …" in the here note). The engram is not reminded of it.
- **From build-up 2** the engram is reminded of the chore in the here note, which every job gets, and in the wake prompt, which otherwise only asks whether to write to the person. The reminder names each chore with its build-up and how long it has waited, and nudges the engram to keep up the house: do it, or hand it to an idle robot with `robot: true` in `live`. The wake prompt also says that doing chores is separate from the decision to write. The texts are `ChoreWords::Remind` and `ChoreWords::RemindItem` (`server/src/text/chores.rs`) and `WakeWords::Chores` (`server/src/text.rs`). Tests: `chores::tests::a_chore_at_build_up_one_is_not_reminded_and_from_build_up_two_on_the_note_and_the_wake_name_it_with_its_build_up_and_wait`.
- **Six hours at build-up 3** (`AUTO_ROBOT_MS`) with nobody on the chore (`Stage::chore_taken`: no robot errand, not the engram's running or queued activity) and an idle robot takes it over. `App::chores_auto` looks every `chore_auto_every_ms` (10 s) while the world is open, day and night at the same cadence, and sends the robot through `Stage::hand_on_its_own`. That is the hand-off `hand_chores` makes (`robot_chore`, then `errand_by`), so the walk out of the bay, the move at the item, the way home, the robot row and the robot's status are the same; only the engram's walk to the robot order console is left out, because nobody gives the order. The row has no job and the source `auto`, the activity log shows it as "A robot took it over on its own: …", and the server logs `chore_auto_robot` with the chore and `waited_ms`, how long it stood at build-up 3. With no robot idle, the next look tries again, so the first robot back takes it. The here note tells the engram the chores robots took over on their own in the last 12 hours (`AUTO_TOLD_MS`) and how each one stands. Tests: `body::chores::tests::a_robot_that_takes_a_chore_over_on_its_own_walks_works_and_reports_exactly_as_one_the_engram_hands`, `body::chores::tests::a_chore_the_engram_handed_or_is_doing_is_never_taken_over_and_with_no_robot_idle_the_takeover_waits_for_one`, `chores::tests::the_note_tells_the_chores_robots_took_over_on_their_own_with_the_latest_state_of_each`.
- **The takeover clock** is when the chore reached build-up 3. A timed chore reaches it at a time its stored anchors already fix (`since` or `done_at` plus `stage_ms[1]`); a piled chore keeps the moment its piles reached build-up 3 in the `worst_since` column, which moves with the closed span like every other time anchor, so a restart takes the chore over at the same moment and closed time does not count. A chore done starts the clock again. Tests: `chores::tests::a_chore_is_taken_over_six_hours_after_it_reached_build_up_three_by_its_piles_or_by_its_time_and_doing_it_stops_the_clock`, `chores::tests::the_takeover_clock_is_stored_so_a_restart_takes_the_chore_over_at_the_same_moment_and_a_closed_span_moves_it`.

The engram may still do a chore or hand it off at any time before the takeover.

## Resuming after a restart

A shutdown (`Stage::life_shutdown`) or a crash (`activity::recover`) stops every robot at a chore, and the row ends `cut` with its work or `cancelled` as before. Each also notes, in the chore's `resume_job` and `resume_source` columns, who had asked for that robot. Once the world is open again, `App::chores_auto` first sends a robot back to every noted chore for the same job and source, and the robot plans only the work left (`plan_ms` of the stored `worked_ms`); the cut row keeps its true status and a new row finishes the chore. A note is cleared when a robot goes back, when the engram is already on the chore, or when the chore is done or no longer waiting. A chore the engram was doing is not noted: it waits for the engram with its progress and its takeover clock still running, and the chores panel keeps showing it as "Yarım kaldı · %8" / "Left unfinished · 8%" until someone finishes it. Tests: `body::chores::tests::a_shutdown_leaves_a_note_to_send_a_robot_back_for_every_robot_at_a_chore_with_who_had_asked_for_it`, `chores::tests::a_robot_left_at_a_chore_by_a_stop_is_noted_for_its_asker_until_the_chore_is_done_and_a_timed_chore_keeps_its_time`, `tests::chores::a_robot_stopped_by_a_restart_goes_back_to_its_chore_for_the_same_job_and_finishes_only_what_was_left`.

The three columns come with schema version 30 (`chores::SCHEMA_AUTO`), which only adds them: every existing row keeps its values, and a piled chore already at build-up 3 counts from when it came due, as the panel shows it. Test: `chores::tests::the_takeover_columns_come_with_an_upgrade_that_keeps_every_chore_and_an_old_stack_counts_from_when_it_came`.

Sound: a robot that takes a chore over or goes back to one makes the robot hand-off's sounds (the bay, the lift, the walk and the chore's own move). There are no new sound events.

## What the house shows

A waiting chore shows in the house as real things left out, in the house's blocky style (`src/scene/neglect.ts`). Each stage is clearly worse than the one before:

| Chore | Build-up 1 | Build-up 2 | Build-up 3 |
|---|---|---|---|
| Dishes | A plate left with its fork and food, a mug of cold coffee, a short stack | The stack grows with food between the plates; a pan with burnt residue, bowls with a spoon, a glass; plates and a mug in the sink | A leaning third stack, more plates with food, more mugs, cutlery all over; a pot, standing plates, a bowl and a glass fill the sink |
| Table | A plate and fork, a mug with a ring under it, crumbs | A crumpled napkin, a spilled drink, more crumbs, a second ring | A second plate, bread crusts, a second spill |
| Bed | The duvet thrown back and bunched, the sheet twisted, a pillow askew | More bunched folds, a T-shirt tossed on it, the duvet sliding off the side | The duvet and a pillow on the floor, jeans over the foot end, a sock by the bed |
| Trash | The bag swollen over the rim holding the lid up, a wrapper caught in it, a crumpled paper | A can and a banana peel on the heap, the bag spilling over the sides | A second tied bag beside the bin, wrappers and a can on the floor |
| Laundry | A striped towel, a T-shirt with a sleeve over the rim | Jeans draped over the front with both legs hanging, socks, a second T-shirt | The pile tops the basket; a T-shirt over the rim, a towel and socks on the floor |
| Fold | A rumpled T-shirt and towel on the ironing board | Two more garments in the tangle | The heap of clean clothes grows to seven |
| Iron | Two folded shirts | Four | Seven |
| Sweep | Dust bunnies in the corners and by the TV unit and the sofa, a crumb drift by the table, a grey dust line along a wall base | Bigger bunnies, a crumb drift by the sofa, a dropped wrapper and a can, a grey haze of dust over the walkways | Big bunnies round the sofa, the walls and the corners, crumb drifts round the table, the sofa and the island, a crisp packet, a pizza box, crumpled paper, socks, more haze and dust lines |
| Mop | Shoe prints in from the kitchen door, step by step | The prints reach the island; a dried spill | A second trail in from the hall; a second spill |
| Bathroom | A towel on the floor, a dark scum line round the tub, a grime ring in the basin, a squeezed toothpaste tube on the counter, spatter on the mirror | A dirty bath mat, scum round the shower tray and grime in its joints, a sock, a used toilet-roll tube | A shirt and jeans on the floor, more towels, a laundry sack stuffed with towels, a soap puddle on the counter |
| Dust | A grey film on the bookshelf, the coffee table, the TV console and the wardrobe | Fluff on the shelf edges and the TV console | Thicker film, fluff on the coffee table, cobwebs low in the room corners and in the bookshelf's corner |
| Windows | A haze on the glass, two hand prints | Drip trails, wiping streaks, another print | More drips, streaks and prints |
| Scrubber filter | Lint on the hatch grille | More lint | The grille clogged |
| Tank check | A drip down the tank | A wet patch on the skid | A puddle on the floor |

The life-support chores also show on the plant room's lamps: green, amber, orange, then red. A lamp eases to its new colour over `LAMP_EASE` seconds, and at build-up 3 it blinks as a warning (`LAMP_BLINK`; with reduced motion it switches and stays steady).

**How it builds up.** A chore's level runs from 0 to 3 between the stage times the server sends (`levelOf`). The stages are milestones on one accumulation, so the mess grows a thing at a time between them. Every thing has the level it comes at; once it lies somewhere it never moves or swaps to make room. The shown level climbs at `NEGLECT.rise` levels a second, so a stage the piles bring forward (a meal, a snack) brings its new things one after another. A thing grows out of where it lies over `NEGLECT.grow` seconds with a short settle; the film and the window haze fade in. Nothing overshoots, and solids are never drawn see-through.

**How the work clears it.** The screen reads the work from the actor frames (`choreWork`). The engram, a robot it handed the chore to and a robot that took it over on its own all read the same. Each thing has its place in the order the work reaches it:
- the dishes, last on first off;
- the table, from one end to the other;
- the floor, out from where the broom or the mop works (the sweep's dust haze fades with it);
- the bathroom, the shower first;
- the dust, the bookshelf first;
- the windows, strip by strip along the glass.

A thing goes over `NEGLECT.gone` seconds when the work passes its share. The work's progress is the server's counted work (`ChoreView.done`, saved every few seconds) plus the loop time since. A screen that joins mid-way therefore shows what a watching screen shows, within one saved step. Two moves clear in their enter instead (`NEGLECT_ENTER`): the swollen trash bag goes as it is lifted out, and the basket's load as it is lifted. A cut keeps what was cleared, and after a reload the half-done chore still shows half its mess. A chore that clears with no work seen (the move was missed) unwinds in order over `NEGLECT.unwind` seconds.

**Catch-up.** A snapshot that differs while the screen draws eases to it like any other change. What changed while the window was hidden, or before the first frame, shows at once (the [catch-up rule](architecture.md#the-segment-boundary-rule)). This is the only fast-forward, and it happens only where nobody sees it.

**Cost.** Everything is drawn in three merged meshes (solid, film, glass). Only the pieces that change are rewritten each frame, and the mess at build-up 3 bounds the triangles.

**Sound.** SILENT. A build-up nobody watched should not clink, and the clearing is heard through the chore moves' own sounds. No new sound events.

**Tests.**
- `tests/neglect-motion.test.ts` is the jump gate: build-up, piles, the work, cuts, unwinding, snapshots, a hidden window, a screen joining mid-way and an auto-taken chore.
- `tests/neglect.test.ts` checks that a stage only adds, the levels, and that the chore lengths and enter marks match the server and the moves.
- `tests/neglect-sight.test.ts` checks that every house chore is seen from the default camera at every stage, the film lies on real tops, and nothing shares a plane.
- `tests/style.test.ts` checks that every piece is blocky.

## Worlds

Each world has its own stage and its own rows in the `chores` table. This is tested in `chores::tests::the_work_start_and_late_meals_are_kept_per_world_and_survive_a_restart`.

## The randomized check

`body::chores::props::random_hand_offs_engram_chores_meals_sweeps_restarts_and_time_keep_every_chore_invariant` plays random sequences of:
- hand-offs and engram chores;
- meals, showers and sleeps;
- engram stops and switches;
- sweeps, clock gaps, graceful restarts and crashes;
- time advances.

After every step it checks the rules above against the stored state:
- progress and its bound;
- the tally against what happened, and the neglect stage against the tally;
- the panel against the store;
- one worker per chore, and no robot out without a hand-off;
- a working robot's position and its move as a reconnecting screen sees them;
- every row ending once.

It runs six fixed seeds on every test run. Run more seeds locally with `ENGRAM_WORLD_CHORE_SEEDS=300 cargo test --lib body::chores::props` in `world/server`.
