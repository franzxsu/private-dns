import packed from './generated/lists.bin';
import { openLists } from './lists.js';

export const lists = openLists(packed);
