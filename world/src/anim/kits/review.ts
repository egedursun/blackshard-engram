import { BOARD_KIT } from "./review/board";
import { EDIT_KIT, READER_KIT } from "./review/desk";
import { MAIL_KIT } from "./review/mail";
import type { Kit } from "./types";

export const KITS: Kit[] = [MAIL_KIT, BOARD_KIT, READER_KIT, EDIT_KIT];
