// Reopens closed tabs from their records, in the order given, each in its space, and drops only
// the archive entries Clean All created, so an entry archived earlier stays restorable. The side
// panel's Undo of a close and the worker's Undo of Clean All both use it.
export async function reopenClosedTabs(records, windowId, { createTab, assignTab, removeArchivedTab }) {
    const reopened = [];
    for (const record of records) {
        const tab = await createTab({ url: record.url, active: false, windowId });
        await assignTab(tab.id, record.spaceId);
        if (record.addedToArchive) await removeArchivedTab(record.url, record.spaceId);
        reopened.push(tab.id);
    }
    return reopened;
}
