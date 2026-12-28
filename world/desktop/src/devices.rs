pub const DEVICE_EVENT: &str = "engram-audio-device";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Output {
    pub devices: u32,
    pub default: u32,
}

pub fn device_script(output: Output) -> String {
    format!(
        "window.dispatchEvent(new CustomEvent('{DEVICE_EVENT}', {{ detail: {{ devices: {}, default: {} }} }}))",
        output.devices, output.default
    )
}

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::c_void;

    use block2::RcBlock;

    use super::Output;

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub struct Address {
        selector: u32,
        scope: u32,
        element: u32,
    }

    const SYSTEM_OBJECT: u32 = 1;
    const DEFAULT_OUTPUT: u32 = u32::from_be_bytes(*b"dOut");
    const DEVICES: u32 = u32::from_be_bytes(*b"dev#");
    const GLOBAL: u32 = u32::from_be_bytes(*b"glob");
    const MAIN: u32 = 0;

    type Listener = block2::DynBlock<dyn Fn(u32, *const c_void)>;

    #[link(name = "CoreAudio", kind = "framework")]
    extern "C" {
        fn AudioObjectAddPropertyListenerBlock(object: u32, address: *const Address, queue: *mut c_void, listener: *const Listener) -> i32;
        fn AudioObjectRemovePropertyListenerBlock(object: u32, address: *const Address, queue: *mut c_void, listener: *const Listener) -> i32;
        fn AudioObjectGetPropertyDataSize(object: u32, address: *const Address, qualifier_size: u32, qualifier: *const c_void, size: *mut u32) -> i32;
        fn AudioObjectGetPropertyData(
            object: u32,
            address: *const Address,
            qualifier_size: u32,
            qualifier: *const c_void,
            size: *mut u32,
            data: *mut c_void,
        ) -> i32;
    }

    fn address(selector: u32) -> Address {
        Address {
            selector,
            scope: GLOBAL,
            element: MAIN,
        }
    }

    pub fn current() -> Output {
        let mut default = 0u32;
        let mut size = std::mem::size_of::<u32>() as u32;
        let found = unsafe {
            AudioObjectGetPropertyData(
                SYSTEM_OBJECT,
                &address(DEFAULT_OUTPUT),
                0,
                std::ptr::null(),
                &mut size,
                (&mut default as *mut u32).cast(),
            )
        };
        let mut bytes = 0u32;
        let listed = unsafe { AudioObjectGetPropertyDataSize(SYSTEM_OBJECT, &address(DEVICES), 0, std::ptr::null(), &mut bytes) };
        Output {
            devices: if listed == 0 { bytes / std::mem::size_of::<u32>() as u32 } else { 0 },
            default: if found == 0 { default } else { 0 },
        }
    }

    pub struct Devices {
        block: RcBlock<dyn Fn(u32, *const c_void)>,
        watched: Vec<Address>,
    }

    unsafe impl Send for Devices {}
    unsafe impl Sync for Devices {}

    impl Devices {
        pub fn watch(changed: impl Fn(Output) + Send + Sync + 'static) -> Option<Devices> {
            let block = RcBlock::new(move |_: u32, _: *const c_void| changed(current()));
            let mut devices = Devices { block, watched: Vec::new() };
            for selector in [DEFAULT_OUTPUT, DEVICES] {
                let at = address(selector);
                let added = unsafe { AudioObjectAddPropertyListenerBlock(SYSTEM_OBJECT, &at, std::ptr::null_mut(), &*devices.block) };
                if added == 0 {
                    devices.watched.push(at);
                }
            }
            if devices.watched.is_empty() {
                None
            } else {
                Some(devices)
            }
        }

        pub fn watching(&self) -> usize {
            self.watched.len()
        }
    }

    impl Drop for Devices {
        fn drop(&mut self) {
            for at in self.watched.drain(..) {
                unsafe { AudioObjectRemovePropertyListenerBlock(SYSTEM_OBJECT, &at, std::ptr::null_mut(), &*self.block) };
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use super::Output;

    pub fn current() -> Output {
        Output { devices: 0, default: 0 }
    }

    pub struct Devices;

    impl Devices {
        pub fn watch(_changed: impl Fn(Output) + Send + Sync + 'static) -> Option<Devices> {
            None
        }

        pub fn watching(&self) -> usize {
            0
        }
    }
}

pub use imp::{current, Devices};
