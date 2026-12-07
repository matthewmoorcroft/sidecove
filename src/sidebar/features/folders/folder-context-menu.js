import { deleteFolder, showFolderMenu } from '../context-menu/folder-menu.js';
import { liveFolder } from '../context-menu/live-target.js';
import { followFolderMove } from '../folder-move/follow-folder.js';
import { menus } from '../popups/panel-popups.js';

// A folder's right-click menu; rows and folders inside it answer their own right-clicks.
// `d` is what the panel gives it to work with; `spaces()` is read at each right-click.
export function setupFolderContextMenu(folderElement, space, d) {
    menus.register(folderElement, (event, isCurrent) =>
        showFolderMenu(folderElement, event.clientX, event.clientY, isCurrent, {
            chrome,
            spaces: d.spaces(),
            space,
            getSpaceBookmarkFolder: d.getSpaceBookmarkFolder,
            canCreateFolder: d.canCreateFolder,
            createNewFolder: d.createNewFolder,
            showFolderIconPicker: d.showFolderIconPicker,
            moveToSpace: followFolderMove({
                move: spaceId =>
                    d.moveItemsToSpace([d.describeItem(liveFolder(folderElement) ?? folderElement)], spaceId),
                switchTo: d.openSpace
            }),
            deleteFolder: (element, folderId) =>
                deleteFolder(element, folderId, {
                    chrome,
                    confirm: message => confirm(message),
                    removeFolderIcons: d.removeFolderIcons,
                    editorSessions: d.editorSessions,
                    disposeEditorsInElement: d.disposeEditorsInElement,
                    updateFolderPlaceholder: d.updateFolderPlaceholder,
                    updatePinnedSectionPlaceholders: d.updatePinnedSectionPlaceholders,
                    showUndoToast: d.showUndoToast,
                    getLinks: d.getLinks,
                    setLink: d.setLink,
                    alert: message => alert(message)
                })
        })
    );
}
