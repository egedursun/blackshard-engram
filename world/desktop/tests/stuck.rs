use std::time::{Duration, Instant};

use engram_world_desktop::shell;
use engram_world_desktop::stuck::{self, Heard, Recycler, Step, Verdict, Watchdog, Why, AUDIBLE_FRESH, RECYCLE_AWAY, RECYCLE_GAP, STUCK_CHECKS};
use tauri::test::{mock_builder, mock_context, noop_assets};
use tauri::WebviewUrl;

fn run(dog: &mut Watchdog, audible: bool, running: Option<bool>, times: u32) -> Vec<Verdict> {
    (0..times).map(|_| dog.observe(audible, running)).collect()
}

fn acted(verdicts: &[Verdict]) -> Vec<Verdict> {
    verdicts.iter().copied().filter(|v| !matches!(v, Verdict::Waiting | Verdict::Fine)).collect()
}

#[test]
fn a_page_making_sound_while_no_output_runs_is_stuck_and_recovery_escalates_from_the_gentlest_step() {
    let mut dog = Watchdog::default();
    let seen = run(&mut dog, true, Some(false), STUCK_CHECKS * 5);
    assert_eq!(
        acted(&seen),
        vec![
            Verdict::Stuck(Step::Resume),
            Verdict::Stuck(Step::Gpu),
            Verdict::Stuck(Step::Reload),
            Verdict::GaveUp
        ]
    );
    assert_eq!(seen[..(STUCK_CHECKS - 1) as usize], vec![Verdict::Waiting; (STUCK_CHECKS - 1) as usize]);
    assert_eq!(dog.observe(true, Some(true)), Verdict::Recovered(Step::Reload));
    assert_eq!(dog.observe(true, Some(true)), Verdict::Fine);
    assert_eq!(acted(&run(&mut dog, true, Some(false), STUCK_CHECKS)), vec![Verdict::Stuck(Step::Resume)]);
}

#[test]
fn it_stops_at_the_first_step_that_brings_the_output_back() {
    let mut dog = Watchdog::default();
    assert_eq!(acted(&run(&mut dog, true, Some(false), STUCK_CHECKS)), vec![Verdict::Stuck(Step::Resume)]);
    assert_eq!(dog.observe(true, Some(true)), Verdict::Recovered(Step::Resume));
    assert_eq!(acted(&run(&mut dog, true, Some(true), STUCK_CHECKS * 4)), vec![]);
}

#[test]
fn it_never_acts_while_the_page_is_quiet_or_the_output_state_is_unknown() {
    let mut dog = Watchdog::default();
    assert_eq!(acted(&run(&mut dog, false, Some(false), STUCK_CHECKS * 10)), vec![]);
    assert_eq!(acted(&run(&mut dog, true, None, STUCK_CHECKS * 10)), vec![]);
    assert_eq!(acted(&run(&mut dog, false, None, STUCK_CHECKS * 10)), vec![]);
    for _ in 0..10 {
        run(&mut dog, true, Some(false), STUCK_CHECKS - 1);
        assert_eq!(dog.observe(true, Some(true)), Verdict::Fine);
    }
    for _ in 0..10 {
        run(&mut dog, true, Some(false), STUCK_CHECKS - 1);
        assert_eq!(dog.observe(false, Some(false)), Verdict::Fine);
    }
}

#[test]
fn the_output_counts_as_running_if_any_of_our_web_processes_runs_it() {
    assert_eq!(stuck::running(&[Some(false), Some(true)]), Some(true));
    assert_eq!(stuck::running(&[Some(false), None]), Some(false));
    assert_eq!(stuck::running(&[None, None]), None);
    let own = std::process::id() as i32;
    assert_ne!(stuck::process_output(own), Some(true), "this test process plays nothing");
    assert_eq!(stuck::process_output(0), None);
    assert!(!stuck::end_gpu(own), "never ends this process");
    assert!(!stuck::end_gpu(0));
    assert!(!stuck::nudge(std::ptr::null_mut()));
    assert_eq!(stuck::pids(std::ptr::null_mut()), [0, 0]);
}

#[test]
fn the_page_counts_as_audible_only_while_its_last_word_is_fresh() {
    let now = Instant::now();
    let heard = Heard { audible: true, at: Some(now) };
    assert!(heard.fresh(now + AUDIBLE_FRESH));
    assert!(!heard.fresh(now + AUDIBLE_FRESH + Duration::from_millis(1)));
    assert!(!Heard { audible: false, at: Some(now) }.fresh(now));
    assert!(!Heard::default().fresh(now));
}

#[test]
fn each_verdict_is_logged_with_its_step_and_quiet_ones_do_nothing() {
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    let handle = app.handle().clone();
    let window = shell::open_window(&handle, WebviewUrl::App("index.html".into())).unwrap();
    let null = std::ptr::null_mut();
    assert_eq!(shell::stuck_act(&handle, &window, null, 0, Verdict::Fine), None);
    assert_eq!(shell::stuck_act(&handle, &window, null, 0, Verdict::Waiting), None);
    assert_eq!(shell::stuck_act(&handle, &window, null, 0, Verdict::Stuck(Step::Resume)), Some("resume"));
    assert_eq!(shell::stuck_act(&handle, &window, null, 0, Verdict::Stuck(Step::Reload)), Some("reload"));
    assert_eq!(shell::stuck_act(&handle, &window, null, 0, Verdict::Recovered(Step::Reload)), Some("reload"));
    assert_eq!(shell::stuck_act(&handle, &window, null, 0, Verdict::GaveUp), Some("gave_up"));
    assert!(!shell::stuck_tick(&handle), "no watch, no tick");
    assert!(shell::watch_stuck(&handle));
    assert!(shell::stuck_tick(&handle));
    shell::stop(&handle);
}

#[test]
fn the_gpu_process_is_recycled_only_after_a_real_absence_and_never_twice_in_a_row() {
    let r = Recycler::default();
    let t0 = Instant::now();
    assert!(!r.returned(t0), "no absence, no recycle");
    r.left(t0);
    r.left(t0 + Duration::from_secs(10));
    assert!(!r.returned(t0 + RECYCLE_AWAY - Duration::from_millis(1)));
    r.left(t0);
    assert!(r.returned(t0 + RECYCLE_AWAY), "the absence counts from when focus first left");
    assert!(!r.returned(t0 + RECYCLE_AWAY * 2), "once per return");
    assert!(r.allow(t0));
    assert!(!r.allow(t0 + RECYCLE_GAP - Duration::from_millis(1)));
    assert!(r.allow(t0 + RECYCLE_GAP));
    assert_eq!(
        [Why::Return, Why::Wake, Why::Unlock, Why::Stuck].map(Why::word),
        ["return", "wake", "unlock", "stuck"]
    );
}

#[test]
fn coming_back_after_a_while_recycles_our_own_gpu_process_and_nothing_else() {
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    let handle = app.handle().clone();
    let t0 = Instant::now();
    assert!(!shell::focus_moved(&handle, false, t0), "no watch yet");
    assert!(!shell::recycle_gpu(&handle, Why::Wake));
    assert!(shell::watch_stuck(&handle));
    assert!(!shell::recycle_gpu(&handle, Why::Wake), "no window");
    shell::open_window(&handle, WebviewUrl::App("index.html".into())).unwrap();
    assert!(!shell::focus_moved(&handle, false, t0));
    assert!(!shell::focus_moved(&handle, true, t0 + RECYCLE_AWAY / 2), "a short absence leaves it alone");
    assert!(!shell::focus_moved(&handle, false, t0));
    assert!(shell::focus_moved(&handle, true, t0 + RECYCLE_AWAY));
    assert!(!shell::focus_moved(&handle, false, t0 + RECYCLE_AWAY));
    assert!(!shell::focus_moved(&handle, true, t0 + RECYCLE_AWAY * 3), "the gap holds a second recycle back");
    assert!(!shell::recycle_pid(&handle, 0, Why::Stuck), "no process, nothing ended");
    assert!(!shell::recycle_pid(&handle, std::process::id() as i32, Why::Stuck), "never this process");
    shell::stop(&handle);
}
