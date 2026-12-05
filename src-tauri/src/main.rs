#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if blackshard_lib::mcp_bridge_requested() {
        std::process::exit(blackshard_lib::run_mcp_bridge());
    }
    blackshard_lib::run()
}
