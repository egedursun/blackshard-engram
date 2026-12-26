use engram_world_desktop::words::Lang;

#[test]
fn the_chosen_language_is_back_at_the_next_start_before_the_screen_loads() {
    let dir = tempfile::tempdir().unwrap();
    Lang::choose(None);
    assert_eq!(Lang::remembered(dir.path()), None);
    assert_eq!(Lang::restore(dir.path()), Lang::system());
    let other = if Lang::system() == Lang::Tr { Lang::En } else { Lang::Tr };
    other.save(dir.path());
    assert_eq!(Lang::remembered(dir.path()), Some(other));
    Lang::choose(None);
    assert_eq!(Lang::restore(dir.path()), other, "menus, tray and startup dialogs use it");
    assert_eq!(Lang::chosen(), Some(other));
    std::fs::write(dir.path().join(engram_world_desktop::rules::LANGUAGE_FILE), "de").unwrap();
    Lang::choose(None);
    assert_eq!(Lang::restore(dir.path()), Lang::system());
    Lang::choose(None);
}
