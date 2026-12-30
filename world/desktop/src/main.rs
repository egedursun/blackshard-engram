#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    engram_world_server::startup::begin();
    engram_world_desktop::run()
}
