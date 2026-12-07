// Where someone who wants to say thanks can do so: the GitHub Sponsors page. When it is empty, no
// page shows the line. It is a plain outbound link: clicking it opens the page in a tab and the
// extension itself sends nothing.
export const SUPPORT_URL = 'https://github.com/sponsors/matthewmoorcroft';

// The address to link to, or null when there is none to show. Only an https page is linked.
export function supportUrl(url = SUPPORT_URL) {
    try {
        return url && new URL(url).protocol === 'https:' ? url : null;
    } catch {
        return null;
    }
}

// One quiet line, "☕ Enjoying Sidecove? You can say thanks with a coffee.", or null when there is no
// address. `doc` is the page's document; this module never touches one at import time.
export function supportLine(doc, className, url = SUPPORT_URL) {
    const href = supportUrl(url);
    if (!href) return null;
    const line = doc.createElement('p');
    line.id = 'support';
    line.className = className;
    const link = doc.createElement('a');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'say thanks';
    // The cup catches the eye; screen readers skip it, since the words already say coffee.
    const cup = doc.createElement('span');
    cup.className = 'support-cup';
    cup.ariaHidden = 'true';
    cup.textContent = '☕ ';
    line.append(cup, 'Enjoying Sidecove? You can ', link, ' with a coffee.');
    return line;
}
