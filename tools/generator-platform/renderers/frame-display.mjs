export const colors = [
    ['system', 'socle.color-scheme.system'],
    ['light', 'socle.color-scheme.light'],
    ['dark', 'socle.color-scheme.dark'],
];
export const spacing = [
    ['comfortable', 'socle.spacing.comfortable'],
    ['compact', 'socle.spacing.compact'],
];

// Firefox 120 ne connaît pas encore popover. Le panneau suit le bouton dans
// l’ordre de tabulation. Échap lui rend le focus avant le menu de navigation.
export const dismissDisplay = `function dismissDisplay(button: HTMLButtonElement, close: () => void) {
    const outside = (event: MouseEvent) => {
        if (event.target instanceof Node && !button.parentElement?.contains(event.target)) close();
    };
    const escape = (event: KeyboardEvent) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        close();
        button.focus();
    };
    document.addEventListener('click', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
        document.removeEventListener('click', outside, true);
        document.removeEventListener('keydown', escape, true);
    };
}`;
