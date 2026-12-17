use proc_macro::TokenStream;
use quote::quote;
use syn::{parse_macro_input, parse_quote, FnArg, ItemFn};

#[proc_macro_attribute]
pub fn command(attr: TokenStream, item: TokenStream) -> TokenStream {
    let mut function = parse_macro_input!(item as ItemFn);
    let attr = proc_macro2::TokenStream::from(attr);
    let caller: FnArg = parse_quote!(__caller: crate::caller::Caller);
    function.sig.inputs.insert(0, caller);
    let body = &function.block;
    let wrapped = if function.sig.asyncness.is_some() {
        quote!({ crate::caller::scope(__caller, async move #body).await })
    } else {
        quote!({ crate::caller::sync_scope(__caller, move || #body) })
    };
    function.block = Box::new(syn::parse2(wrapped).expect("a block"));
    let tauri_attr = if attr.is_empty() { quote!(#[tauri::command]) } else { quote!(#[tauri::command(#attr)]) };
    let allow = if function.sig.inputs.len() == 8 { quote!(#[allow(clippy::too_many_arguments)]) } else { quote!() };
    quote!(#tauri_attr #allow #function).into()
}
