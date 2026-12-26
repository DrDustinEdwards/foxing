// A book file another app handed over: "Open with Foxing" on a downloaded book. Its address is kept here and never put in a link, so
// a link cannot name a file on the phone.
let address: string | null = null;

export const openedBook = () => address;
export const setOpenedBook = (to: string | null) => void (address = to);

/** Android names the file by a content: address; the iPhone puts a copy in the app's own inbox. Anything else is no handed-over file. */
export const isHandedOver = (path: string) => /^(content:|file:.*Inbox\/)/.test(path);
