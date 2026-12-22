import { app } from './state.js';
import { View } from './view.js';
import { Toolbar } from './toolbar.js';
import { OverlayMenu } from './selection.js';
import { setDefaultRouting as applyDefaultRouting } from './connections.js';
import { NODE_TEMPLATES, nodeTypeId } from './nodetypes.js';

export class Application {
    constructor() {
        app.view = new View(document.getElementById('canvas'));
        app.toolbar = new Toolbar('toolbar', app, app.view);
        app.overlay = new OverlayMenu();

        const switchElement = document.getElementById('ethernet-switch');
        for (const template of NODE_TEMPLATES) {
            const el = document.createElement('div');
            el.className = 'palette_node_element';
            el.id = template.elementId;
            el.dataset.type = 'node-' + nodeTypeId(template);
            el.dataset.shape = 'east';
            el.textContent = template.label;
            el.title = `${template.cards} FPGA${template.cards > 1 ? 's' : ''} with ${template.ports} ports each`;
            switchElement.before(el);
        }

        // Sidebar collapsible menus
        document.querySelectorAll('.menu .menu-header').forEach((header) => {
            header.addEventListener('click', () => {
                const sibling = header.nextElementSibling;
                const icon = header.querySelector('i');
                if (!sibling) return;
                const hidden = sibling.style.display == 'none';
                sibling.style.display = hidden ? '' : 'none';
                if (icon) {
                    icon.classList.toggle('fa-chevron-right', !hidden);
                    icon.classList.toggle('fa-chevron-down', hidden);
                }
            });
        });

        // Resizable sidebar divider (replaces jquery.layout west pane)
        const container = document.getElementById('container');
        const divider = document.getElementById('divider');
        if (divider) {
            divider.addEventListener('pointerdown', (ev) => {
                ev.preventDefault();
                const onMove = (e) => {
                    const w = Math.min(600, Math.max(120, e.clientX));
                    container.style.gridTemplateColumns = `${w}px 6px 1fr`;
                };
                const onUp = () => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                };
                window.addEventListener('pointermove', onMove);
                window.addEventListener('pointerup', onUp);
            });
        }
    }

    setDefaultRouting(router, connector) {
        applyDefaultRouting(router, connector);
    }
}
