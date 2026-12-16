use std::ffi::c_void;

use windows_sys::core::GUID;
use windows_sys::Win32::Foundation::{HANDLE, LocalFree};
use windows_sys::Win32::NetworkManagement::WindowsFilteringPlatform::{
    FwpmEngineClose0, FwpmEngineOpen0, FwpmFilterAdd0, FwpmFilterDeleteByKey0, FwpmSubLayerAdd0, FwpmSubLayerDeleteByKey0, FwpmTransactionAbort0, FwpmTransactionBegin0, FwpmTransactionCommit0, FWPM_ACTION0, FWPM_ACTION0_0, FWPM_CONDITION_ALE_USER_ID, FWPM_CONDITION_IP_REMOTE_ADDRESS,
    FWPM_CONDITION_IP_REMOTE_PORT, FWPM_DISPLAY_DATA0, FWPM_FILTER0, FWPM_FILTER0_0, FWPM_FILTER_CONDITION0, FWPM_FILTER_FLAG_CLEAR_ACTION_RIGHT, FWPM_FILTER_FLAG_PERSISTENT, FWPM_LAYER_ALE_AUTH_CONNECT_V4, FWPM_LAYER_ALE_AUTH_CONNECT_V6, FWPM_SUBLAYER0,
    FWPM_SUBLAYER_FLAG_PERSISTENT, FWP_ACTION_BLOCK, FWP_ACTION_PERMIT, FWP_BYTE_BLOB, FWP_CONDITION_VALUE0, FWP_CONDITION_VALUE0_0, FWP_EMPTY, FWP_MATCH_EQUAL, FWP_SECURITY_DESCRIPTOR_TYPE, FWP_UINT16, FWP_UINT32, FWP_UINT8, FWP_VALUE0, FWP_VALUE0_0,
};
use windows_sys::Win32::Security::Authorization::{ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1};
use windows_sys::Win32::System::Rpc::RPC_C_AUTHN_WINNT;

use crate::win::{last_error, status, wide};

const SUBLAYER: GUID = GUID::from_u128(0x7b3f1c2e_5a4d_4e8b_9c21_6f0a8d3e1b01);
const BLOCK_V4: GUID = GUID::from_u128(0x7b3f1c2e_5a4d_4e8b_9c21_6f0a8d3e1b02);
const PROXY_V4: GUID = GUID::from_u128(0x7b3f1c2e_5a4d_4e8b_9c21_6f0a8d3e1b03);
const BLOCK_V6: GUID = GUID::from_u128(0x7b3f1c2e_5a4d_4e8b_9c21_6f0a8d3e1b04);
const LOOPBACK: u32 = 0x7F00_0001;
const NOT_FOUND: [u32; 2] = [0x8032_0003, 0x8032_0007];

struct Engine(HANDLE);

impl Engine {
    fn open() -> Result<Engine, String> {
        let mut handle: HANDLE = std::ptr::null_mut();
        status("FwpmEngineOpen", unsafe { FwpmEngineOpen0(std::ptr::null(), RPC_C_AUTHN_WINNT, std::ptr::null(), std::ptr::null(), &mut handle) })?;
        Ok(Engine(handle))
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        unsafe { FwpmEngineClose0(self.0) };
    }
}

fn gone(code: u32) -> Result<(), String> {
    if code == 0 || NOT_FOUND.contains(&code) {
        Ok(())
    } else {
        Err(format!("WFP delete failed: {code:#x}"))
    }
}

fn clear(engine: &Engine) -> Result<(), String> {
    for key in [BLOCK_V4, PROXY_V4, BLOCK_V6] {
        gone(unsafe { FwpmFilterDeleteByKey0(engine.0, &key) })?;
    }
    gone(unsafe { FwpmSubLayerDeleteByKey0(engine.0, &SUBLAYER) })
}

pub fn remove() -> Result<(), String> {
    let engine = Engine::open()?;
    clear(&engine)
}

struct Descriptor {
    pointer: *mut c_void,
    blob: FWP_BYTE_BLOB,
}

impl Drop for Descriptor {
    fn drop(&mut self) {
        unsafe { LocalFree(self.pointer) };
    }
}

fn users_descriptor(sids: &[String]) -> Result<Descriptor, String> {
    let sddl: String = std::iter::once("D:".to_string()).chain(sids.iter().map(|s| format!("(A;;CC;;;{s})"))).collect();
    let mut pointer: *mut c_void = std::ptr::null_mut();
    let mut size = 0u32;
    if unsafe { ConvertStringSecurityDescriptorToSecurityDescriptorW(wide(&sddl).as_ptr(), SDDL_REVISION_1, &mut pointer, &mut size) } == 0 {
        return Err(last_error("ConvertStringSecurityDescriptorToSecurityDescriptor"));
    }
    Ok(Descriptor { pointer, blob: FWP_BYTE_BLOB { size, data: pointer as *mut u8 } })
}

fn condition(field: GUID, kind: i32, value: FWP_CONDITION_VALUE0_0) -> FWPM_FILTER_CONDITION0 {
    FWPM_FILTER_CONDITION0 { fieldKey: field, matchType: FWP_MATCH_EQUAL, conditionValue: FWP_CONDITION_VALUE0 { r#type: kind, Anonymous: value } }
}

fn add(engine: &Engine, key: GUID, layer: GUID, weight: u8, action: u32, conditions: &mut [FWPM_FILTER_CONDITION0], name: &mut [u16]) -> Result<(), String> {
    let filter = FWPM_FILTER0 {
        filterKey: key,
        displayData: FWPM_DISPLAY_DATA0 { name: name.as_mut_ptr(), description: std::ptr::null_mut() },
        flags: FWPM_FILTER_FLAG_PERSISTENT | FWPM_FILTER_FLAG_CLEAR_ACTION_RIGHT,
        providerKey: std::ptr::null_mut(),
        providerData: FWP_BYTE_BLOB { size: 0, data: std::ptr::null_mut() },
        layerKey: layer,
        subLayerKey: SUBLAYER,
        weight: FWP_VALUE0 { r#type: FWP_UINT8, Anonymous: FWP_VALUE0_0 { uint8: weight } },
        numFilterConditions: conditions.len() as u32,
        filterCondition: conditions.as_mut_ptr(),
        action: FWPM_ACTION0 { r#type: action, Anonymous: FWPM_ACTION0_0 { filterType: GUID::from_u128(0) } },
        Anonymous: FWPM_FILTER0_0 { rawContext: 0 },
        reserved: std::ptr::null_mut(),
        filterId: 0,
        effectiveWeight: FWP_VALUE0 { r#type: FWP_EMPTY, Anonymous: FWP_VALUE0_0 { uint8: 0 } },
    };
    let mut id = 0u64;
    status("FwpmFilterAdd", unsafe { FwpmFilterAdd0(engine.0, &filter, std::ptr::null_mut(), &mut id) })
}

pub fn install(sids: &[String], proxy_port: u16) -> Result<(), String> {
    let engine = Engine::open()?;
    status("FwpmTransactionBegin", unsafe { FwpmTransactionBegin0(engine.0, 0) })?;
    let result = (|| {
        clear(&engine)?;
        let mut name = wide("BlackShard Specter workspace");
        let layer = FWPM_SUBLAYER0 { subLayerKey: SUBLAYER, displayData: FWPM_DISPLAY_DATA0 { name: name.as_mut_ptr(), description: std::ptr::null_mut() }, flags: FWPM_SUBLAYER_FLAG_PERSISTENT, providerKey: std::ptr::null_mut(), providerData: FWP_BYTE_BLOB { size: 0, data: std::ptr::null_mut() }, weight: 0xFFFF };
        status("FwpmSubLayerAdd", unsafe { FwpmSubLayerAdd0(engine.0, &layer, std::ptr::null_mut()) })?;
        let mut users = users_descriptor(sids)?;
        let user = |users: &mut Descriptor| condition(FWPM_CONDITION_ALE_USER_ID, FWP_SECURITY_DESCRIPTOR_TYPE, FWP_CONDITION_VALUE0_0 { sd: &mut users.blob });
        add(&engine, BLOCK_V4, FWPM_LAYER_ALE_AUTH_CONNECT_V4, 1, FWP_ACTION_BLOCK, &mut [user(&mut users)], &mut name)?;
        add(&engine, BLOCK_V6, FWPM_LAYER_ALE_AUTH_CONNECT_V6, 1, FWP_ACTION_BLOCK, &mut [user(&mut users)], &mut name)?;
        add(
            &engine,
            PROXY_V4,
            FWPM_LAYER_ALE_AUTH_CONNECT_V4,
            10,
            FWP_ACTION_PERMIT,
            &mut [user(&mut users), condition(FWPM_CONDITION_IP_REMOTE_ADDRESS, FWP_UINT32, FWP_CONDITION_VALUE0_0 { uint32: LOOPBACK }), condition(FWPM_CONDITION_IP_REMOTE_PORT, FWP_UINT16, FWP_CONDITION_VALUE0_0 { uint16: proxy_port })],
            &mut name,
        )?;
        Ok(())
    })();
    match result {
        Ok(()) => status("FwpmTransactionCommit", unsafe { FwpmTransactionCommit0(engine.0) }),
        Err(e) => {
            unsafe { FwpmTransactionAbort0(engine.0) };
            Err(e)
        }
    }
}
