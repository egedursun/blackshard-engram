pub mod screen;
pub mod server;
pub mod shell;
pub mod words;

#[cfg(feature = "probe")]
mod probe;

pub fn run() {
    shell::run()
}
