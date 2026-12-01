// Liste BLANCHE des commandes d'un script `run:` de job de suivi (job qui écrit
// des issues avec `issues: write`). Une liste noire de motifs (`| bash`,
// `node `, `git`...) se contourne par `curl … | sh` en milieu de ligne,
// `gh api … | base64 -d | sh`, `. <(curl …)`, `BASH_ENV`... : ici, la
// commande de CHAQUE position de commande doit figurer dans la liste donnée,
// sinon le script est refusé.
//
// Analyse lexicale du sous-ensemble de bash que ces scripts utilisent :
// séparateurs (`;` `&&` `||` `|` `&` fin de ligne), `$( … )` imbriqués (aussi
// dans les guillemets et les documents ici), `if/then/elif/else/fi`,
// `for … in … ; do … done`, affectations en minuscules, redirections et
// `<<EOF`. Tout le reste est REFUSÉ, sans essayer de le comprendre : accent
// grave, `$((`, `$'`, `<(`, `>(`, sous-shell `( … )`, `{ … }`, `case`,
// `function`, affectation d'une variable en majuscules (`BASH_ENV=…`),
// commande dont le nom n'est pas littéral (`$x`, `"gh"`, `g\h`).
//
// Définitions de variables, liste FERMÉE : `nom=…` et la variable d'un `for`
// sont les seules façons de définir une variable, avec les mêmes règles (une
// cible de redirection ne vient que de la forme admise de `body=`). `printf`
// n'admet aucune option (`-v` définit une variable) et son format est
// littéral. `${…}` n'admet que `${nom}` et `${nom:-texte littéral}` : `@P`
// (expansion d'invite, qui exécute une substitution de commande), `!`
// (indirection), `/`, `#`, `%`, `:=`, `[…]`… sont refusés.
// Dans `[[ … ]]`, seul l'opérateur `=~` est admis (`-eq`, `==`, `-v`… sont
// refusés : l'arithmétique de `[[` exécute `a[$(cmd)]`).
//
// FERMÉ AU NIVEAU LEXICAL (tout ce qui n'est pas listé est refusé, sans
// essayer de le comprendre) :
// - mot non cité : seulement `[A-Za-z0-9_./:=@%+,-]`, des segments cités et
//   les expansions admises ; `{ } * ? [ ] ~ ! # ^ \` et le reste sont refusés
//   (expansion d'accolades `printf {-v,body}`, globs). Exceptions nommées :
//   `[[`, `]]`, `=~` et l'unique expression régulière de nx-migrations ;
// - `$`, partout (hors guillemets, entre guillemets, document ici non cité) :
//   `$nom`, `${nom}`, `${nom:-littéral}` et `$(` seulement ; `$[x]`, `$((`,
//   `$'`, `$"`, `$0`, `$@`, `$?`… sont refusés ;
// - `test` : trois mots, opérateur `=`, `-eq` ou `-le` (`-v` et `-R` évaluent
//   un indice de tableau en bash >= 4.3) ; `[[` : `[[ mot =~ expression ]]` ;
// - `jq` : `-r`, `--arg nom valeur` et UN argument (jamais un fichier) ;
//   `gh issue …` : dix options, `--body-file` ne reçoit que `"$body"` ; `cat`
//   sans argument ; pas d'affectation en préfixe de commande.
// Formes admises NOMMÉMENT parce que le suivi R-B de l'autre dépôt, porté dans
// af avant #52, les emploie : `gh issue close` (avec `--repo`, `--comment`),
// `exit N` (un seul code numérique littéral), `if ! [[ … ]]` (le `!` seul en
// position de commande), `--author` de `gh issue list`, et `jq --argjson nom
// "$variable"` (un JSON passé en donnée, jamais un fichier).
// Non analysés : le texte du programme `jq` et les valeurs des options de
// `gh` ; les variables en minuscules déjà exportées par le runner.
//
// Retourne `{ errors, commands }`. Une commande est son premier mot ; pour
// `gh`, ses trois premiers mots (`gh issue create`).

const CONTINUE = new Set(['if', 'then', 'elif', 'else', 'do', '!']);
const ENDERS = new Set(['fi', 'done']);
const SEPARATOR_END = /[ \t\n;&|()<>]/;
// Seules formes de `${…}` admises : `${nom}` et `${nom:-texte}`, le texte
// n'ayant ni `$`, ni accent grave, ni `\`, ni guillemet, ni parenthèse, ni
// accolade (utilisé : `${SINCE:-plus de 36}`).
const BRACED = /^\$\{[A-Za-z_][A-Za-z0-9_]*(?::-[^$`\\{}()'"\n]*)?\}/;

// Mot non cité : SEULS ces caractères sont admis (lettres, chiffres, `_ . / :
// = @ % + , -`), plus les segments cités et les expansions admises. `{ }`
// (expansion d'accolades), `* ? [ ]` (globs), `~`, `!`, `#`, `\`, `^`, `$`
// isolé et tout autre caractère sont refusés. Employés par nos scripts de
// suivi : lettres, chiffres, `-`, `,`, `=`, `.`, `:` (`couloir:entretien`).
const WORD_CHAR = /^[A-Za-z0-9_./:=@%+,-]$/;
// Mots spéciaux admis nommément, avec leurs propres formes : `[[` et `]]` (le
// test), et l'unique expression régulière employée après `=~`.
const NAMED_REGEXES = ['^[0-9]+\\.[0-9]+\\.[0-9]+$'];
// `test mot OPÉRATEUR mot` : seuls ces opérateurs (`-v`, `-R`, `-n`… refusés).
const TEST_OPERATORS = new Set(['=', '-eq', '-le']);
// Options de `jq` admises (`-f`, `--rawfile`, `--slurpfile`, `-L`… refusées ; `--argjson` a sa propre forme) :
// `-r` et `--arg nom valeur`, puis UN seul argument, le programme (jamais un
// fichier à lire).
const JQ_OPTIONS = new Set(['-r', '--arg']);
// Options de `gh issue …` admises ; `--body-file` ne reçoit que `"$body"`
// (`-F` ou `--body-file /proc/self/environ` publieraient un fichier du
// runner dans une issue). `cat` n'admet aucun argument (lit l'entrée).
const GH_OPTIONS = new Set([
    '--repo',
    '--state',
    '--search',
    '--limit',
    '--json',
    '--title',
    '--body-file',
    '--author',
    '--assignee',
    '--label',
    '--comment',
]);

class Scanner {
    constructor(source) {
        this.source = source;
        this.errors = [];
        this.commands = [];
        this.redirects = [];
        this.assignments = [];
    }

    fail(message) {
        if (!this.errors.includes(message)) this.errors.push(message);
    }

    // Définition de variable (`nom=…` ou variable d'un `for`).
    defined(assignment) {
        if (!/^[a-z_][a-z0-9_]*=/.test(assignment))
            this.fail(
                `affectation d'une variable en majuscules (${assignment.split('=')[0]})`
            );
        this.assignments.push(assignment);
    }

    // Arguments de `test`, `[[` et `jq`, forme FERMÉE (le nom de la commande
    // est vérifié par la liste blanche, ses arguments ici).
    checkArguments(name, args) {
        const plain = (word) => word.replace(/['"]/g, '');
        if (name === 'test') {
            if (args.length === 3 && TEST_OPERATORS.has(args[1])) return;
            this.fail(
                args.length === 3
                    ? `test : opérateur hors liste blanche (${args[1]})`
                    : `test : forme hors liste blanche (${args.join(' ')})`
            );
        } else if (name === '[[') {
            const operator = args.some((word) =>
                /^(-[A-Za-z]+|==?|!=)$/.test(word)
            );
            if (
                !operator &&
                !(
                    args.length === 4 &&
                    args[1] === '=~' &&
                    NAMED_REGEXES.includes(args[2]) &&
                    args[3] === ']]'
                )
            )
                this.fail(`[[ : forme hors liste blanche (${args.join(' ')})`);
        } else if (name === 'jq') {
            let positional = 0;
            for (let k = 0; k < args.length; k++) {
                if (args[k] === '--arg') k += 2;
                else if (args[k] === '--argjson') {
                    // Le JSON vient d'une variable (`"$nom"`), jamais d'un fichier.
                    if (
                        !/^[A-Za-z_][A-Za-z0-9_]*$/.test(args[k + 1] ?? '') ||
                        !/^"\$[A-Za-z_][A-Za-z0-9_]*"$/.test(args[k + 2] ?? '')
                    )
                        this.fail(
                            `jq : --argjson n'admet que nom "$variable" (${args.slice(k, k + 3).join(' ')})`
                        );
                    k += 2;
                } else if (plain(args[k]).startsWith('-')) {
                    if (!JQ_OPTIONS.has(args[k]))
                        this.fail(
                            `jq : option hors liste blanche (${args[k]})`
                        );
                } else positional++;
            }
            if (positional !== 1)
                this.fail(
                    `jq : un seul argument (le programme) est admis (${args.join(' ')})`
                );
        } else if (name === 'gh') {
            args.slice(2).forEach((word, k, rest) => {
                if (word === '--body-file' && rest[k + 1] !== '"$body"')
                    this.fail(
                        `gh : --body-file n'admet que "$body" (${rest[k + 1] ?? ''})`
                    );
                else if (plain(word).startsWith('-') && !GH_OPTIONS.has(word))
                    this.fail(`gh : option hors liste blanche (${word})`);
            });
        } else if (name === 'exit') {
            if (args.length !== 1 || !/^[0-9]+$/.test(args[0]))
                this.fail(
                    `exit : un seul code numérique littéral est admis (${args.join(' ')})`
                );
        } else if (name === 'cat' && args.length > 0) {
            this.fail(`cat : aucun argument admis (${args.join(' ')})`);
        }
    }

    // `$` qui n'est ni `$nom`, ni `${`, ni `$(` : `$[x]`, `$'…'`, `$"…"`,
    // `$0`, `$@`, `$?`… sont refusés.
    dollar(source, start) {
        this.fail(
            `expansion $ hors liste blanche (${source.slice(start, start + 2).replace(/\n/g, '\\n')})`
        );
    }

    // `${…}` en `start` : accepté seulement s'il a une forme de BRACED.
    // Retourne l'index de l'accolade fermante (ou de la fin du texte).
    braced(source, start) {
        const match = BRACED.exec(source.slice(start));
        if (match) return start + match[0].length - 1;
        const close = source.indexOf('}', start + 2);
        const end = close === -1 ? source.length - 1 : close;
        this.fail(
            `expansion \${…} hors forme (${source.slice(start, Math.min(end + 1, start + 40))})`
        );
        return end;
    }

    // Contenu d'une chaîne entre guillemets, d'un `${…}` ou d'un document ici
    // non cité : seules les expansions comptent. Retourne l'index du
    // terminateur (ou de la fin quand `end` est null).
    text(source, start, end) {
        let i = start;
        while (i < source.length) {
            const char = source[i];
            if (end !== null && char === end) return i;
            if (char === '\\') {
                i += 2;
            } else if (char === '`') {
                this.fail('accent grave (substitution de commande)');
                i++;
            } else if (char === '$' && source[i + 1] === '(') {
                if (source[i + 2] === '(') {
                    this.fail('arithmétique $(( ))');
                    return source.length;
                }
                i = this.list(source, i + 2, true);
            } else if (char === '$' && source[i + 1] === '{') {
                i = this.braced(source, i) + 1;
            } else if (char === '$' && !/[A-Za-z_]/.test(source[i + 1] ?? '')) {
                this.dollar(source, i);
                i += 2;
            } else {
                i++;
            }
        }
        if (end !== null) this.fail(`« ${end} » non fermé`);
        return source.length;
    }

    // Liste de commandes à partir de `start`. `inSub` : arrêt à la `)` qui
    // ferme un `$(`. Retourne l'index qui suit ce `)` (ou la fin du texte).
    list(source, start, inSub) {
        let i = start;
        let expect = true;
        let prefixed = false; // `nom=… commande` : environnement de la commande
        let header = 0; // 1 : variable du `for` attendue, 2 : liste du `for`
        let redirect = false; // sinon l'opérateur de redirection en attente
        let word = null;
        let current = null;
        const heredocs = [];

        const flush = () => {
            if (current === null) return;
            const [name, ...args] = current;
            this.commands.push(
                name === 'gh' ? current.slice(0, 3).join(' ') : name
            );
            this.checkArguments(name, args);
            current = null;
        };
        const endWord = () => {
            if (word === null) return;
            const done = word;
            word = null;
            if (redirect !== false) {
                if (!(redirect.endsWith('&') && /^[0-9-]+$/.test(done.raw)))
                    this.redirects.push(`${redirect} ${done.raw}`);
                redirect = false;
                return;
            }
            if (header === 1) {
                header = 2;
                if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(done.raw) || !done.plain)
                    this.fail(`variable de boucle for invalide (${done.raw})`);
                else this.defined(`${done.raw}=(variable de boucle for)`);
                return;
            }
            if (header) return;
            if (expect) {
                if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(done.raw)) {
                    this.defined(done.raw);
                    prefixed = true;
                    return;
                }
                if (done.plain && CONTINUE.has(done.raw)) return;
                if (done.plain && ENDERS.has(done.raw)) {
                    expect = false;
                    return;
                }
                if (done.plain && done.raw === 'for') {
                    header = 1;
                    expect = false;
                    return;
                }
                expect = false;
                if (!done.plain) {
                    this.fail(`nom de commande non littéral (${done.raw})`);
                    return;
                }
                if (prefixed)
                    this.fail(
                        `affectation en préfixe de commande (${done.raw})`
                    );
                current = [done.raw];
                return;
            }
            if (current?.[0] === 'printf' && current.length === 1) {
                // Le premier argument de `printf` est son format : un `-…`
                // (`-v nom` définit une variable) ou un `$…` (qui peut valoir
                // `-v`) y est refusé, après retrait des guillemets.
                const value = done.raw.replace(/['"\\]/g, '');
                if (value.startsWith('-'))
                    this.fail(`printf : aucune option admise (${done.raw})`);
                else if (value.startsWith('$') || value === '')
                    this.fail(`printf : format non littéral (${done.raw})`);
            } else if (current?.[0] === '[[' && done.plain) {
                // Dans `[[ … ]]`, `-eq`, `-lt`… évaluent leurs opérandes comme
                // des expressions arithmétiques, où `a[$(cmd)]` s'exécute
                // (`test` ne le fait pas) : seul `=~` est admis.
                if (/^(-[A-Za-z]+|==?|!=)$/.test(done.raw))
                    this.fail(
                        `[[ : opérateur hors liste blanche (${done.raw})`
                    );
            }
            current?.push(done.raw);
        };
        const separator = () => {
            endWord();
            flush();
            redirect = false;
            header = 0;
            prefixed = false;
            expect = true;
        };
        const append = (text, plain) => {
            word ??= { raw: '', plain: true };
            word.raw += text;
            if (!plain) word.plain = false;
        };

        while (i < source.length) {
            const char = source[i];
            if (char === ' ' || char === '\t') {
                endWord();
                i++;
            } else if (char === '\n') {
                separator();
                i++;
                for (const heredoc of heredocs.splice(0)) {
                    const body = [];
                    let closed = false;
                    while (i <= source.length && i < source.length) {
                        let end = source.indexOf('\n', i);
                        if (end === -1) end = source.length;
                        let line = source.slice(i, end);
                        i = Math.min(end + 1, source.length);
                        if (heredoc.strip) line = line.replace(/^\t+/, '');
                        if (line === heredoc.delimiter) {
                            closed = true;
                            break;
                        }
                        body.push(line);
                    }
                    if (!closed)
                        this.fail(
                            `document ici « ${heredoc.delimiter} » non fermé`
                        );
                    else if (!heredoc.quoted)
                        this.text(body.join('\n'), 0, null);
                }
            } else if (char === '#' && word === null) {
                while (i < source.length && source[i] !== '\n') i++;
            } else if (char === ';') {
                separator();
                i++;
            } else if (char === '&' || char === '|') {
                separator();
                i += source[i + 1] === char ? 2 : 1;
            } else if (char === '(') {
                this.fail('sous-shell ou fonction ( … )');
                i++;
            } else if (char === ')') {
                if (inSub) {
                    endWord();
                    flush();
                    return i + 1;
                }
                this.fail('parenthèse fermante isolée');
                i++;
            } else if (char === '<' || char === '>') {
                if (word !== null && /^[0-9]+$/.test(word.raw)) word = null;
                else endWord();
                if (source[i + 1] === '(') {
                    this.fail('substitution de processus <( ) ou >( )');
                    i += 2;
                    continue;
                }
                if (
                    char === '<' &&
                    source[i + 1] === '<' &&
                    source[i + 2] !== '<'
                ) {
                    i += 2;
                    const strip = source[i] === '-';
                    if (strip) i++;
                    while (source[i] === ' ' || source[i] === '\t') i++;
                    let delimiter = '';
                    let quoted = false;
                    while (
                        i < source.length &&
                        !SEPARATOR_END.test(source[i])
                    ) {
                        if (/['"\\]/.test(source[i])) quoted = true;
                        else delimiter += source[i];
                        i++;
                    }
                    if (delimiter === '')
                        this.fail('document ici sans délimiteur');
                    else heredocs.push({ delimiter, quoted, strip });
                    continue;
                }
                const operator = source.slice(
                    i,
                    i + 1 + /^[<>&|]*/.exec(source.slice(i + 1))[0].length
                );
                i += operator.length;
                redirect = operator;
            } else if (char === "'") {
                const end = source.indexOf("'", i + 1);
                if (end === -1) {
                    this.fail("« ' » non fermé");
                    return source.length;
                }
                append(source.slice(i, end + 1), false);
                i = end + 1;
            } else if (char === '"') {
                const end = this.text(source, i + 1, '"');
                append(source.slice(i, end + 1), false);
                i = end + 1;
            } else if (char === '`') {
                this.fail('accent grave (substitution de commande)');
                i++;
            } else if (char === '\\') {
                if (source[i + 1] === '\n') {
                    i += 2;
                } else {
                    this.fail(
                        `caractère non cité hors liste blanche (${source.slice(i, i + 2)})`
                    );
                    append(source.slice(i, i + 2), false);
                    i += 2;
                }
            } else if (char === '$') {
                const next = source[i + 1];
                if (next === "'" || next === '"') {
                    this.fail(`citation $${next}…${next}`);
                    i += 2;
                } else if (next === '(') {
                    if (source[i + 2] === '(') {
                        this.fail('arithmétique $(( ))');
                        return source.length;
                    }
                    const end = this.list(source, i + 2, true);
                    append(source.slice(i, end), false);
                    i = end;
                } else if (next === '{') {
                    const end = this.braced(source, i);
                    append(source.slice(i, end + 1), false);
                    i = end + 1;
                } else if (/[A-Za-z_]/.test(next ?? '')) {
                    append('$', false);
                    i++;
                } else {
                    this.dollar(source, i);
                    i += 2;
                }
            } else {
                // Mot non cité : `[[`, `]]` et l'expression régulière nommée
                // après `=~` sont admis tels quels, le reste caractère par
                // caractère (WORD_CHAR).
                const special =
                    word === null
                        ? [
                              ...(current?.[0] === '[[' ? [']]', '=~'] : []),
                              ...(expect ? ['[[', '!'] : []),
                              ...(current?.[0] === '[[' &&
                              current.at(-1) === '=~'
                                  ? NAMED_REGEXES
                                  : []),
                          ].find(
                              (token) =>
                                  source.startsWith(token, i) &&
                                  (i + token.length >= source.length ||
                                      SEPARATOR_END.test(
                                          source[i + token.length]
                                      ))
                          )
                        : undefined;
                if (special !== undefined) {
                    append(special, true);
                    i += special.length;
                } else {
                    if (!WORD_CHAR.test(char))
                        this.fail(
                            `caractère non cité hors liste blanche (${char === '\r' ? '\\r' : char})`
                        );
                    append(char, true);
                    i++;
                }
            }
        }
        if (inSub) this.fail('« $( » non fermé');
        separator();
        if (heredocs.length > 0)
            this.fail(`document ici « ${heredocs[0].delimiter} » non fermé`);
        return source.length;
    }
}

export function shellCommands(script) {
    const scanner = new Scanner(String(script ?? ''));
    scanner.list(scanner.source, 0, false);
    return {
        errors: scanner.errors,
        commands: scanner.commands,
        redirects: scanner.redirects,
        assignments: scanner.assignments,
    };
}

// `allowed` : ensemble des commandes admises (`jq`, `gh issue list`...).
// `redirects` : redirections admises, écrites `> "$body"` ; toute autre
// écriture (`>> "$GITHUB_ENV"`, `>> "$GITHUB_PATH"`...) est refusée.
// `assignments` : forme admise des affectations de `body=`, seule variable
// dont la valeur désigne un fichier.
export function shellAllowlistErrors(
    script,
    allowed,
    { redirects = new Set(), body = /^body="\$RUNNER_TEMP\/[a-z-]+\.md"$/ } = {}
) {
    const found = shellCommands(script);
    const errors = [...found.errors];
    for (const command of new Set(found.commands))
        if (!allowed.has(command))
            errors.push(`commande hors liste blanche (${command})`);
    for (const redirect of new Set(found.redirects))
        if (!redirects.has(redirect))
            errors.push(`redirection hors liste blanche (${redirect})`);
    for (const assignment of found.assignments)
        if (assignment.startsWith('body=') && !body.test(assignment))
            errors.push(`affectation de body hors forme (${assignment})`);
    return errors;
}

export function shellCommandSet(script) {
    return new Set(shellCommands(script).commands);
}

const sameKeys = (value, keys) =>
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).sort().join() === [...keys].sort().join();

// Clés EXACTES d'un objet YAML (liste blanche) : ni `container`, ni
// `services`, ni `defaults`, ni `continue-on-error`, ni `uses` en plus.
export const hasExactKeys = sameKeys;

// Suivi de nx-migrations.yml (un job, une étape) : clés EXACTES du job et de
// l'étape, `env` exact, `shell: bash`, commandes en liste blanche, trois
// formes d'issue (lister, créer, actualiser). Une liste noire de motifs
// laissait passer `curl … | sh`, `BASH_ENV`, `container:`, `shell: node {0}`.
const ISSUE_FOLLOWUP_COMMANDS = new Set([
    'gh issue close',
    'exit',
    'gh issue list',
    'gh issue create',
    'gh issue edit',
    'gh issue reopen',
    'jq',
    'test',
    'printf',
    'cat',
    '[[',
]);
export const issueFollowupShellErrors = (run) =>
    shellAllowlistErrors(run, ISSUE_FOLLOWUP_COMMANDS, {
        redirects: new Set(['> "$body"']),
    });
export function issueFollowupAllowed(followup) {
    const step = followup?.steps?.[0];
    if (
        !hasExactKeys(followup, [
            'name',
            'needs',
            'if',
            'runs-on',
            'timeout-minutes',
            'permissions',
            'env',
            'steps',
        ]) ||
        !hasExactKeys(step, ['name', 'id', 'shell', 'env', 'run']) ||
        !hasExactKeys(followup.env, ['TARGET']) ||
        !hasExactKeys(step.env, ['GH_TOKEN']) ||
        step.shell !== 'bash' ||
        followup['runs-on'] !== 'ubuntu-24.04' ||
        typeof step.run !== 'string'
    )
        return false;
    const found = shellCommandSet(step.run);
    return (
        issueFollowupShellErrors(step.run).length === 0 &&
        ['list', 'create', 'edit'].every((verb) =>
            found.has(`gh issue ${verb}`)
        )
    );
}
