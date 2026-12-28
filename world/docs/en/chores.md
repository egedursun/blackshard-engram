# Chores and robot hand-offs

This note describes the states a chore and a robot hand-off pass through on the world server, what moves them from one state to the next, and the test that pins each move. It complements the [Architecture](architecture.md) overview. The chore rules (triggers, intervals, neglect stages) live in `server/src/rules/chores.rs`. The state is kept in `server/src/chores.rs` (the `chores` table), and the bodies that do the work live in `server/src/body/chores.rs` (robots) and `server/src/body/life.rs` (the engram).

## The rules everything keeps

- **One worker per chore.** At most one robot or the engram works on a chore at a time.
- **Progress only grows until the chore is done.** A chore's `worked_ms` never decreases except when it is done, and it always stays below the chore's length.
- **Closed time does not age a chore.** While the world is closed, every chore's time anchors (`done_at`, `since` and `late_since`) move forward by the closed span, the same span the needs skip. A waiting chore resumes at the stage it had when the world closed, and a timed chore comes due later by exactly that span. The span comes from `Stage::freeze_to`, travels in the needs write (`LifeWrite::Needs.frozen`) and is applied by `timers::freeze` (which calls `chores::freeze`) in the same transaction, so the needs and the chores can never drift apart. A graceful close, a crash while closed, a restart into a closed world and a clock gap all reopen to the same state. A restart while open moves nothing. A new time column in the `chores` table fails `chores::tests::every_time_anchor_of_a_chore_moves_by_the_closed_span_and_nothing_else_does` until `State::shifted` moves it. Tests: `body::life::frozen::a_closed_world_keeps_every_chore_at_its_stage_and_opening_moves_the_due_times_by_exactly_the_closed_span`, `body::life::frozen::a_crash_while_closed_and_a_graceful_close_reopen_to_the_same_chores_and_needs`, `body::life::frozen::a_restart_while_open_moves_no_chore_and_a_server_down_time_freezes_needs_and_chores_alike`, `body::life::frozen::a_clock_gap_while_open_counts_as_closed_for_the_chores_as_for_the_needs`, `tests::chores::a_closed_world_keeps_every_chore_where_it_was_and_a_screen_that_opens_it_sees_the_same_stages`.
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
| Home | Docked | `robot_back` settles it at its dock once the walk and the lift are over | `body::robots::tests::a_robot_back_at_a_full_dock_sends_the_one_inside_down_and_the_platform_comes_up_empty_first` |

What does not stop a robot:
- the chat job that handed the chore ending;
- the engram being stopped, switched to something else with `now`, or going to sleep;
- the engram doing another chore.

Tests: `body::chores::tests::the_engram_switched_to_another_activity_with_now_or_stop_leaves_the_robots_working`, `body::chores::tests::a_robot_keeps_working_while_the_engram_sleeps`, `body::chores::tests::a_robot_handed_a_chore_while_the_engram_is_mid_chore_works_beside_it_and_both_finish`.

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
