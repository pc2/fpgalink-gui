// A node type is only its number of FPGA cards and ports (channels) per card,
// written as "<cards>x<ports>". The templates are the node models offered in
// the palette.
export const NODE_TEMPLATES = [
    { cards: 2, ports: 4, label: 'Intel Stratix 10 Node', elementId: 'intel-node', alias: 'intel' },
    { cards: 3, ports: 2, label: 'Xilinx Alveo U280 Node', elementId: 'xilinx-node', alias: 'xilinx' },
    { cards: 1, ports: 4, label: 'V80 Node', elementId: 'v80-node' },
    { cards: 1, ports: 3, label: 'Agilex Node', elementId: 'agilex-node' },
];

// The ring/torus/clique presets are wired for Stratix 10 nodes.
export const PRESET_NODE_TYPE = NODE_TEMPLATES[0];

// The node types that existed when ?import= links carried no node type.
export const LEGACY_NODE_TEMPLATES = NODE_TEMPLATES.filter((t) => t.alias);

export function nodeTypeId({ cards, ports }) {
    return `${cards}x${ports}`;
}

// "2x4", or a template alias such as "intel"; null if invalid.
export function parseNodeType(text) {
    const template = NODE_TEMPLATES.find((t) => t.alias === text);
    if (template) return template;
    const m = /^(\d+)x(\d+)$/.exec(text || '');
    if (!m) return null;
    const cards = parseInt(m[1]), ports = parseInt(m[2]);
    if (cards < 1 || ports < 1) return null;
    return NODE_TEMPLATES.find((t) => t.cards === cards && t.ports === ports) || { cards, ports };
}

// The only template that can hold the cards and ports an srun command uses,
// or null when that is ambiguous.
export function guessNodeType(cmd, templates = NODE_TEMPLATES) {
    if (/--fpgalink="?(clique|ring[ONZ]|torus\d)/.test(cmd)) return PRESET_NODE_TYPE;
    const maxIndex = (re) => Math.max(-1, ...[...cmd.matchAll(re)].map((m) => parseInt(m[1])));
    const cards = maxIndex(/acl(\d+)/g) + 1;
    const ports = maxIndex(/ch(\d+)/g) + 1;
    const fits = templates.filter((t) => t.cards >= cards && t.ports >= ports);
    return fits.length === 1 ? fits[0] : null;
}

// Lets the user choose a template; resolves to null when the dialog is dismissed.
export function pickNodeType() {
    const dialog = document.getElementById('prompt-node-type');
    const choices = dialog.querySelector('.choices');
    choices.replaceChildren();
    return new Promise((resolve) => {
        let chosen = null;
        for (const template of NODE_TEMPLATES) {
            const button = document.createElement('button');
            button.textContent = `${template.label} (${template.cards} × ${template.ports})`;
            button.addEventListener('click', () => {
                chosen = template;
                dialog.close();
            });
            choices.appendChild(button);
        }
        dialog.addEventListener('close', () => resolve(chosen), { once: true });
        dialog.showModal();
    });
}
