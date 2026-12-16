// Compare rows first: empty space after a short final row still belongs to that row.
// Keep the source in the grid so dropping on its own slot leaves the order unchanged.
export function pinDropTarget(container, { clientX, clientY }) {
    let target = null;
    let rowDistance = Infinity;
    let columnDistance = Infinity;
    for (const pin of container.querySelectorAll('.pinned-favicon')) {
        const { left, top, width, height } = pin.getBoundingClientRect();
        const dy = Math.abs(clientY - (top + height / 2));
        const dx = Math.abs(clientX - (left + width / 2));
        if (dy < rowDistance || (dy === rowDistance && dx < columnDistance)) {
            target = pin;
            rowDistance = dy;
            columnDistance = dx;
        }
    }
    return target ?? container.querySelector('.pinned-placeholder-container');
}
