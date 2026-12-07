import { TAB_RECORDS_MESSAGE, useLocalTabRecords } from '../shared/tab-records.js';

// The worker is the only writer of favorite links, custom tab names and idle times: its own code
// changes them through the space store's writer, and the panels send it their changes.
export function registerTabRecords({ chromeApi = chrome, spaceStore }) {
    const writer = spaceStore.tabRecords;
    useLocalTabRecords(writer);
    chromeApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (message?.type !== TAB_RECORDS_MESSAGE || !Array.isArray(message.changes)) return;
        writer.change(...message.changes).then(
            () => sendResponse({ success: true }),
            error => sendResponse({ success: false, error: error.message })
        );
        return true;
    });
    return writer;
}
