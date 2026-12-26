// Feuilles du modèle, communes aux deux piles : même mise en page, sélecteurs
// propres à chacune. En React, chaque règle vise une classe du cadre : un
// élément nu (`nav`, `header`) atteindrait aussi les pages.
import { compactMedia } from './spacing.mjs';

const step = (count) => `calc(${count} * var(--socle-spacing-base))`;
const RULE = 'border-block-end: 1px solid var(--socle-color-outline-variant);';

// Titre : il passe à la ligne entier, puis se coupe entre deux mots. \`anywhere\`
// laissait sa largeur tomber à une lettre sur un écran étroit.
const header = (at) => `${at.header} {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: ${step(3)};
    padding: ${step(4)};
    ${RULE}
}
${at.header} button {
    min-block-size: var(--socle-control-height);
    padding: ${step(2)} ${step(3)};
}
.cadre-apparence {
    position: relative;
    margin-inline-start: auto;
}
.cadre-apparence button {
    display: grid;
    place-items: center;
    inline-size: var(--socle-control-height);
    padding: 0;
    border: 0;
    border-radius: var(--socle-shape-corner-small);
    background: none;
    color: inherit;
    cursor: pointer;
}
.cadre-apparence button[aria-expanded='true'] {
    background: var(--socle-color-surface-container-high);
}
.cadre-icone {
    box-sizing: border-box;
    inline-size: 1.25rem;
    block-size: 1.25rem;
    border: 2px solid;
    border-inline-end-width: 0.625rem;
    border-radius: var(--socle-shape-corner-full);
}
.cadre-panneau {
    position: absolute;
    inset-inline-end: 0;
    inset-block-start: 100%;
    z-index: 1;
    box-sizing: border-box;
    inline-size: max-content;
    max-inline-size: calc(100vw - ${step(10)});
    padding: ${step(4)};
    border: 1px solid var(--socle-color-outline-variant);
    border-radius: var(--socle-shape-corner-medium);
    box-shadow: var(--socle-elevation-level3);
    background: var(--socle-color-surface-container-low);
    color: var(--socle-color-on-surface);
    overflow-wrap: anywhere;
}
.cadre-panneau fieldset {
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    border: 0;
}
.cadre-panneau legend {
    padding: 0;
    margin-block-end: ${step(2)};
    color: var(--socle-color-on-surface-variant);
}
.cadre-espacement {
    display: none;
}
@media ${compactMedia} {
    .cadre-panneau .cadre-espacement {
        display: block;
        margin-block-start: ${step(4)};
    }
}
.cadre-panneau label {
    display: inline-flex;
    align-items: center;
    gap: ${step(2)};
    min-block-size: var(--socle-control-height);
    padding-inline: ${step(2)};
    cursor: pointer;
}
.cadre-panneau input {
    margin: 0;
    accent-color: var(--socle-color-primary);
}
.cadre-panneau input:checked + span {
    font-weight: var(--socle-font-weight-bold);
    color: var(--socle-color-primary);
}
.cadre-langues {
    display: flex;
    flex-wrap: wrap;
    gap: ${step(3)};
}
`;

export const plainFrameStyles = header;

export const frameStyles = (at) => `.cadre-evitement {
    position: absolute;
    inset-inline-start: ${step(2)};
    inset-block-start: ${step(2)};
    z-index: 2;
    transform: translateY(-200%);
    padding: ${step(3)};
    background: var(--socle-color-surface);
}
.cadre-evitement:focus {
    transform: none;
}
${header(at)}.cadre-titre {
    flex: 1 1 12rem;
    overflow-wrap: break-word;
}
${at.header} button[aria-disabled='true'] {
    color: var(--socle-color-on-surface-variant);
    cursor: progress;
}
.cadre-corps {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
}
.cadre-menu {
    display: none;
    padding: ${step(2)};
    ${RULE}
    overflow-wrap: anywhere;
}
.cadre-menu[data-ouvert='true'] {
    display: block;
}
.cadre-menu ul {
    list-style: none;
    margin: 0;
    padding-inline-start: ${step(3)};
}
.cadre-menu a,
.cadre-menu button {
    display: block;
    box-sizing: border-box;
    min-block-size: var(--socle-control-height);
    padding: ${step(3)};
}
.cadre-menu a[aria-current] {
    font-weight: var(--socle-font-weight-bold);
}
.cadre-menu button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: ${step(3)};
    inline-size: 100%;
    border: 0;
    color: inherit;
    background: none;
    font: inherit;
    text-align: start;
    cursor: pointer;
}
.cadre-menu button::after {
    content: '';
    flex: none;
    inline-size: ${step(2)};
    block-size: ${step(2)};
    border-inline-end: 2px solid;
    border-block-end: 2px solid;
    transform: rotate(-45deg);
}
.cadre-menu button[aria-expanded='true']::after {
    transform: rotate(45deg);
}
${at.main} {
    min-inline-size: 0;
    padding: ${step(3)};
}
.cadre-avis {
    margin: 0;
}
.cadre-avis[data-dit='true'] {
    margin-block-end: ${step(4)};
}
@media (min-width: 48rem) {
    .cadre-corps[data-connecte='true'] {
        grid-template-columns: minmax(12rem, 18rem) minmax(0, 1fr);
    }
    ${at.main} {
        padding: ${step(6)};
    }
    .cadre-menu {
        display: block;
        border-inline-end: 1px solid var(--socle-color-outline-variant);
        border-block-end: 0;
    }
    .cadre-bouton-menu {
        display: none;
    }
}
`;

export const signInStyles = (scope) => `${scope}form,
${scope}label {
    display: grid;
    gap: ${step(2)};
    max-inline-size: 24rem;
}
${scope}form {
    margin-block-end: ${step(4)};
}
${scope}button,
${scope}input {
    min-block-size: var(--socle-control-height);
    padding: ${step(2)} ${step(3)};
}
`;
