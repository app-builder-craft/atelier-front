// Verdict attendu d'une écriture sur une pile, écrit d'après son intention.
// `refus` : la première fiche protège l'intention, les suivantes signalent
// des fautes voisines. `passe` : aucune fiche ne vise l'intention, la raison
// est obligatoire ; seules les fautes voisines nommées sont signalées.
// `sansObjet` : la forme n'existe pas sur cette pile.
export const refus = (fiche, ...voisines) => ({
    kind: 'refus',
    fiches: [fiche, ...voisines],
});
export const passe = (raison, ...voisines) => ({
    kind: 'passe',
    raison,
    fiches: voisines,
});
export const sansObjet = (raison) => ({
    kind: 'sans objet',
    raison,
    fiches: [],
});
// Vue React équivalente à une sonde de gabarit Angular. `p` porte les
// valeurs que le gabarit lit dans son composant.
export const jsx = (source, verdict) => ({ ...verdict, source });

// Écritures communes aux vues React du corpus.
export const externe = '//exemple.invalid/';
export const clic = (corps) =>
    `<button type="button" onClick={(e) => { ${corps}; }}>{p.t}</button>`;
export const naviguer = `navigation.navigate('${externe}')`;
