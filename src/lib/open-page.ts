export const OPEN_PAGE_EVENT = "blackshard:open-page";
export const OPEN_PAGE_KEY = "blackshard.openPage";
export const OPEN_MOBILE_EVENT = "blackshard:open-mobile";
export const PHONE_SIGNED_OUT_EVENT = "blackshard:phone-signed-out";
export const PHONE_SWITCH_EVENT = "blackshard:phone-switch";
export const PHONE_NOTIFY_EVENT = "blackshard:phone-notify";

export type PhoneNotifyDetail = { done: (registered: boolean) => void };
export const PAGE_SHOWN_EVENT = "blackshard:page-shown";
