// A click on a folder's header opens or closes the folder. While the folder is being renamed its
// name box sits in the header too, and a click there only places the cursor, as in any text box.
export function toggleOnHeaderClick(header, nameBox, toggle) {
    header.addEventListener('click', event => {
        if (!nameBox.contains(event.target)) toggle();
    });
}
