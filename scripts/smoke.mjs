// Headless smoke test for the built app: serves dist/ and drives it with Playwright.
// Usage: npm run build && npm run smoke   (or just: npm run smoke)
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import http from 'http';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const { chromium } = require('playwright');

const DIST = path.join(ROOT, 'dist');
const PORT = 4173;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.txt': 'text/plain', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.eot': 'application/vnd.ms-fontobject', '.graffle': 'application/octet-stream', '.pdf': 'application/pdf' };

const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/') p = '/index.html';
    const file = path.join(DIST, p);
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('nf'); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, r));

const browser = await chromium.launch();
let failures = 0;
const check = (name, cond, extra = '') => {
    console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  (' + extra + ')' : ''}`);
    if (!cond) failures++;
};

async function newPage(url) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    return { page, errors };
}

// Rendered polyline of every edge + count of collinear overlaps (>4px) between
// distinct edges, plus the histogram of single-jog turn positions.
async function edgeGeometry(page) {
    return page.evaluate(() => {
        const g = window.app.view.graph;
        const lines = window.app.view.getLines().data;
        const routes = lines.map((l) => {
            const v = g.findView(l.cell);
            const p = v && v.container.querySelector('path');
            const d = p ? p.getAttribute('d') || '' : '';
            const nums = (d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
            const pts = [];
            for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i], y: nums[i + 1] });
            return pts;
        }).filter((r) => r.length >= 2);
        const ov = (p1, p2, p3, p4) => {
            const h1 = Math.abs(p1.y - p2.y) < 0.5, h2 = Math.abs(p3.y - p4.y) < 0.5;
            if (h1 !== h2) return 0;
            if (h1) {
                if (Math.abs(p1.y - p3.y) > 1) return 0;
                return Math.min(Math.max(p1.x, p2.x), Math.max(p3.x, p4.x)) - Math.max(Math.min(p1.x, p2.x), Math.min(p3.x, p4.x));
            }
            if (Math.abs(p1.x - p3.x) > 1) return 0;
            return Math.min(Math.max(p1.y, p2.y), Math.max(p3.y, p4.y)) - Math.max(Math.min(p1.y, p2.y), Math.min(p3.y, p4.y));
        };
        let overlaps = 0;
        for (let i = 0; i < routes.length; i++) {
            for (let j = i + 1; j < routes.length; j++) {
                for (let a = 0; a + 1 < routes[i].length; a++) {
                    for (let b = 0; b + 1 < routes[j].length; b++) {
                        if (ov(routes[i][a], routes[i][a + 1], routes[j][b], routes[j][b + 1]) > 4) overlaps++;
                    }
                }
            }
        }
        const jogs = {};
        for (const l of lines) {
            const v = l.cell.getVertices();
            if (v.length === 2 && Math.abs(v[0].x - v[1].x) < 0.5) jogs[v[0].x] = (jogs[v[0].x] || 0) + 1;
        }
        return { edges: routes.length, overlaps, jogs };
    });
}

// --- 1. plain load ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html');
    check('page loads without errors', errors.length === 0, errors.join(' | '));
    check('X6 svg canvas exists', await page.locator('#canvas svg').count() === 1);
    check('toolbar buttons rendered', await page.locator('#toolbar button').count() >= 5);
    check('palette elements present', await page.locator('.palette_node_element').count() === 6);

    // drag & drop an intel node from the palette
    const dropped = await page.evaluate(() => {
        const palette = document.querySelector('#intel-node');
        const wrap = document.getElementById('canvas-wrap');
        const dt = new DataTransfer();
        palette.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        const rect = wrap.getBoundingClientRect();
        wrap.dispatchEvent(new DragEvent('drop', {
            bubbles: true, cancelable: true, dataTransfer: dt,
            clientX: rect.left + 300, clientY: rect.top + 200,
        }));
        return window.app.view.figures.data.length;
    });
    await page.waitForTimeout(200);
    check('drag&drop creates a node', dropped === 1 && await page.locator('.x6-node.NodeShape').count() === 1);
    check('node has 16 channel ports and no config port', await page.evaluate(() => {
        const n = window.app.view.figures.data[0];
        const ports = [...window.app.view.portWrappers.values()];
        return n.getChannelPorts().length === 16 &&
            !ports.some((p) => p.name.includes('config_port'));
    }));
    check('no errors after drop', errors.length === 0, errors.join(' | '));

    // drag the node: its FPGAs and channels must follow (embedding)
    const dragFrom = await page.evaluate(() => {
        const g = window.app.view.graph;
        const node = window.app.view.figures.data[0].cell;
        const fpga = window.app.view.figures.data[0].fpgas[0].cell;
        return {
            tl: g.localToClient(node.position().x, node.position().y),
            nodeBefore: { ...node.position() },
            fpgaBefore: { ...fpga.position() },
        };
    });
    await page.mouse.move(dragFrom.tl.x + 53, dragFrom.tl.y + 12);
    await page.mouse.down();
    await page.mouse.move(dragFrom.tl.x + 113, dragFrom.tl.y + 52, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    const fpgaDelta = await page.evaluate((b) => {
        const fpga = window.app.view.figures.data[0].fpgas[0].cell;
        const p = fpga.position();
        return { dx: p.x - b.x, dy: p.y - b.y };
    }, dragFrom.fpgaBefore);
    const nodeDelta = await page.evaluate((b) => {
        const node = window.app.view.figures.data[0].cell;
        const p = node.position();
        return { dx: p.x - b.x, dy: p.y - b.y };
    }, dragFrom.nodeBefore);
    check('dragging a node moves its FPGAs along (embedding)',
        Math.abs(fpgaDelta.dx - nodeDelta.dx) < 1 && Math.abs(fpgaDelta.dy - nodeDelta.dy) < 1,
        `node=${JSON.stringify(nodeDelta)} fpga=${JSON.stringify(fpgaDelta)}`);
    await page.close();
}

// --- 2. import pair topology via URL ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 2 --fpgalink=pair') + '&node-type=intel');
    await page.waitForTimeout(400);
    const nodeCount = await page.locator('.x6-node.NodeShape').count();
    const edgeCount = await page.evaluate(() => window.app.view.getLines().data.length);
    check('pair: 2 nodes created', nodeCount === 2, `nodes=${nodeCount}`);
    check('pair: 8 connections created', edgeCount === 8, `edges=${edgeCount}`);

    // every connection renders a path with the default router
    const rendered = await page.evaluate(() => window.app.view.getLines().data
        .filter((l) => { const v = window.app.view.graph.findView(l.cell); const p = v && v.container.querySelector('path'); return p && (p.getAttribute('d') || '').length > 4; }).length);
    check('pair: all 8 connections rendered as paths', rendered === 8, `rendered=${rendered}`);

    // edges attach at the box edge (no white gap)
    const gap = await page.evaluate(() => {
        const edge = window.app.view.graph.getEdges()[0];
        const b = edge.getSourceCell().getBBox();
        const p = edge.getSourcePoint();
        return Math.abs(p.x - (b.x + b.width));
    });
    check('pair: edge starts at the box edge (no gap)', gap < 1, `gap=${gap.toFixed(2)}`);

    const exportVal = await page.evaluate(() => document.getElementById('srunExportInput').value);
    check('pair: fpgalink export generated', exportVal.includes('--fpgalink=n00:acl0:ch0-n00:acl1:ch0'), exportVal.slice(0, 80));
    const urlVal = await page.evaluate(() => document.getElementById('urlExportInput').value);
    check('pair: URL export generated', urlVal.includes('?nodes=2x4,') && urlVal.includes('links=n00:acl0:ch0-n00:acl1:ch0'), urlVal.slice(0, 120));

    // undo / redo
    await page.click('text=Undo');
    await page.waitForTimeout(150);
    const afterUndo = await page.evaluate(() => window.app.view.getLines().data.length);
    check('undo removes the whole pair option in one step', afterUndo === 0, `edges=${afterUndo}`);
    await page.click('text=Redo');
    await page.waitForTimeout(150);
    const afterRedo = await page.evaluate(() => window.app.view.getLines().data.length);
    check('redo restores all pair connections', afterRedo === 8, `edges=${afterRedo}`);
    check('pair: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 3. custom link import (intel, 2 nodes) ---
{
    const cmd = '-N 2 --fpgalink=n00:acl0:ch0-n01:acl0:ch0 --fpgalink=n00:acl1:ch3-n00:acl1:ch2';
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent(cmd) + '&node-type=intel');
    await page.waitForTimeout(400);
    const edgeCount = await page.evaluate(() => window.app.view.getLines().data.length);
    check('custom links: 2 connections (incl. loopback-style ch3-ch2)', edgeCount === 2, `edges=${edgeCount}`);
    const exportVal = await page.evaluate(() => document.getElementById('srunExportInput').value);
    check('custom links: export round-trips', exportVal.includes('n00:acl0:ch0-n01:acl0:ch0') && exportVal.includes('n00:acl1:ch3-n00:acl1:ch2'), exportVal);
    check('custom links: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 4. ringO topology ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 3 --fpgalink=ringO') + '&node-type=intel');
    await page.waitForTimeout(400);
    const nodeCount = await page.locator('.x6-node.NodeShape').count();
    const edgeCount = await page.evaluate(() => window.app.view.getLines().data.length);
    check('ringO: 3 nodes', nodeCount === 3, `nodes=${nodeCount}`);
    check('ringO: 12 connections', edgeCount === 12, `edges=${edgeCount}`);
    const exportVal = await page.evaluate(() => document.getElementById('srunExportInput').value);
    check('ringO: export has 12 fpgalinks', (exportVal.match(/--fpgalink=/g) || []).length === 12, exportVal.slice(0, 100));
    check('ringO: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 5. torus2 normal view ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 4 --fpgalink=torus2') + '&node-type=intel');
    await page.waitForTimeout(400);
    const edgeCount = await page.evaluate(() => window.app.view.getLines().data.length);
    check('torus2: 16 connections', edgeCount === 16, `edges=${edgeCount}`);

    const geom = await edgeGeometry(page);
    check('torus2: all connections rendered', geom.edges === 16, `edges=${geom.edges}`);
    check('torus2: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 5b. default spline routing + router switching ---
{
    const cmd = '-N 2 --fpgalink=n00:acl0:ch0-n01:acl0:ch1 --fpgalink=n00:acl0:ch2-n01:acl0:ch3';
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent(cmd) + '&node-type=intel');
    await page.waitForTimeout(400);
    const pathSig = () => page.evaluate(() => window.app.view.getLines().data.map((l) => {
        const v = window.app.view.graph.findView(l.cell);
        const p = v && v.container.querySelector('path');
        return (p && p.getAttribute('d')) || '';
    }).join('|'));
    const routing = () => page.evaluate(() => {
        const c = window.app.view.getLines().data[0].cell;
        return c.getRouter().name + '+' + c.getConnector().name;
    });
    const select = async (value) => {
        await page.evaluate((v) => { const s = document.getElementById('connection_router'); s.value = v; s.dispatchEvent(new Event('change')); }, value);
        await page.waitForTimeout(300);
    };
    check('default routing is draw2d+spline', (await routing()) === 'draw2d+spline', await routing());
    const def = await pathSig();
    check('spline renders curves', def.includes('C'));
    // obstacle-free routing: at most 3 bends, i.e. at most 4 curve segments per link
    const maxCurves = Math.max(...def.split('|').map((d) => (d.match(/C/g) || []).length));
    check('spline has no detours', maxCurves <= 4, `curves=${maxCurves}`);
    await select('manhattan');
    const man = await pathSig();
    check('manhattan renders a different path', man !== def && (await routing()) === 'draw2d+rounded');
    await select('direct');
    const direct = await pathSig();
    check('direct renders straight lines', !direct.includes('C') && (await routing()) === 'normal+normal');
    await select('spline');
    check('back to spline restores default rendering', (await pathSig()) === def);
    check('router switch: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 6. torus2 FPGA view (sessionStorage flag) ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 4 --fpgalink=torus2') + '&node-type=intel&torus=1');
    await page.waitForTimeout(500);
    const squares = await page.locator('.x6-node.TorusSquare').count();
    const nodes = await page.locator('.x6-node.NodeShape').count();
    const edges = await page.evaluate(() => window.app.view.getLines().data.length);
    check('torus view: 8 FPGA squares, 0 nodes', squares === 8 && nodes === 0, `squares=${squares} nodes=${nodes}`);
    check('torus view: 16 connections redrawn', edges === 16, `edges=${edges}`);
    check('torus view: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 7. xilinx + switch (eth) import ---
{
    const cmd = '--fpgalink=n00:acl0:ch0-eth00 --fpgalink=n00:acl1:ch1-eth00';
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent(cmd) + '&node-type=xilinx');
    await page.waitForTimeout(400);
    const switches = await page.locator('.x6-node.SwitchShape').count();
    const nodes = await page.locator('.x6-node.NodeShape').count();
    const edges = await page.evaluate(() => window.app.view.getLines().data.length);
    check('switch import: 1 switch + 1 xilinx node (3 fpgas)', switches === 1 && nodes === 1, `sw=${switches} n=${nodes}`);
    check('switch import: 2 connections', edges === 2, `edges=${edges}`);
    const exportVal = await page.evaluate(() => document.getElementById('srunExportInput').value);
    check('switch import: eth export', exportVal.includes('n00:acl0:ch0-eth00'), exportVal);
    check('switch import: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 8. programmatic channel connect + port hiding + selection overlay ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 1 --fpgalink=pair') + '&node-type=intel');
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => {
        const app = window.app;
        const node = app.view.figures.data[0];
        // clear pair connections, then connect ch0<->ch1 manually
        const { } = {};
        const conns = node.getAllConnections();
        for (const c of conns) app.view.getCommandStack().execute({ execute: () => app.view.removeLine(c) });
        const channels = node.getFPGAs().data[0].getChannels().data;
        app.toolbar.connectChannels(channels[1], channels[3]);
        const port = channels[1].getHybridPort(0);
        return {
            edges: app.view.getLines().data.length,
            portHidden: !port.visible,
            siblingHidden: !channels[0].cell.isVisible(),
        };
    });
    check('manual connect: 1 edge, port hidden after connect', r.edges === 1 && r.portHidden, JSON.stringify(r));

    // click the node -> overlay menu appears
    const bb = await page.locator('.x6-node.NodeShape .node-body').boundingBox();
    await page.mouse.click(bb.x + 30, bb.y + 10);
    await page.waitForTimeout(150);
    check('selection overlay appears', await page.locator('.overlayMenu').isVisible());
    // delete via overlay
    await page.locator('.overlayMenuDeleteItem').click();
    await page.waitForTimeout(150);
    check('overlay delete removes node', await page.evaluate(() => window.app.view.figures.data.length) === 0);
    check('programmatic: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 9. SVG export ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 2 --fpgalink=clique') + '&node-type=intel');
    await page.waitForTimeout(400);
    const edges = await page.evaluate(() => window.app.view.getLines().data.length);
    check('clique: 8 connections', edges === 8, `edges=${edges}`);
    const svg = await page.evaluate(() => new Promise((resolve) => {
        const app = window.app;
        const bbox = app.view.graph.getCellsBBox(app.view.graph.getCells());
        app.view.graph.toSVG((s) => resolve(s), {
            preserveDimensions: { width: bbox.width + 100, height: bbox.height + 100 },
            viewBox: { x: bbox.x - 50, y: bbox.y - 50, width: bbox.width + 100, height: bbox.height + 100 },
            copyStyles: true,
        });
    }));
    check('SVG export produces svg with content', svg.startsWith('<svg') && svg.includes('</svg>') && svg.length > 2000, `len=${svg.length}`);
    check('clique/svg: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 10. tutorial page loads ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?tutorial=basic');
    await page.waitForTimeout(800);
    check('tutorial: driver popover appears', await page.locator('.driver-popover').count() >= 1, '');
    check('tutorial: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 11. default router, link click menu and keyboard delete ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 2 --fpgalink=pair') + '&node-type=intel');
    await page.waitForTimeout(400);

    const routeInfo = await page.evaluate(() => {
        const l = window.app.view.getLines().data[0];
        return { router: l.cell.getRouter().name, vertices: l.cell.getVertices().length };
    });
    check('default routing is draw2d without vertices',
        routeInfo.router === 'draw2d' && routeInfo.vertices === 0,
        JSON.stringify(routeInfo));

    // click on an edge selects it and opens the link menu
    const edgeClick = async () => {
        const clickPt = await page.evaluate(() => {
            const edge = window.app.view.graph.getEdges()[0];
            const view = window.app.view.graph.findView(edge);
            const path = view.container.querySelector('path');
            // midpoint of the rendered path (works for polylines and spline curves)
            const p = path.getPointAtLength(path.getTotalLength() / 2);
            return window.app.view.graph.localToClient(p.x, p.y);
        });
        await page.mouse.click(clickPt.x, clickPt.y);
        await page.waitForTimeout(150);
    };

    await edgeClick();
    check('edge click opens the link menu', await page.locator('.custom-menu.edge').isVisible() && !(await page.locator('.overlayMenu').isVisible()));

    // menu delete removes the connection; undo restores it
    await page.click('.custom-menu.edge li[data-action="delete"]');
    await page.waitForTimeout(150);
    let edges = await page.evaluate(() => window.app.view.getLines().data.length);
    check('menu delete removes connection', edges === 7, `edges=${edges}`);
    await page.click('text=Undo');
    await page.waitForTimeout(150);

    // Delete key removes the selected connection; undo restores it
    await edgeClick();
    await page.keyboard.press('Delete');
    await page.waitForTimeout(150);
    edges = await page.evaluate(() => window.app.view.getLines().data.length);
    check('Delete key removes selected connection', edges === 7, `edges=${edges}`);
    await page.click('text=Undo');
    await page.waitForTimeout(150);
    edges = await page.evaluate(() => window.app.view.getLines().data.length);
    check('undo restores deleted connection', edges === 8, `edges=${edges}`);
    check('router/delete: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 12. parallel edges are routed without vertices ---
{
    const cmd = '-N 2 --fpgalink=n00:acl0:ch0-n01:acl0:ch0 --fpgalink=n00:acl0:ch2-n01:acl0:ch2 --fpgalink=n00:acl1:ch1-n01:acl1:ch1';
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent(cmd) + '&node-type=intel');
    await page.waitForTimeout(400);
    const pinned = await page.evaluate(() => window.app.view.getLines().data
        .filter((l) => l.cell.getVertices().length > 0).length);
    check('parallel edges have no vertices', pinned === 0, `pinned=${pinned}`);
    check('parallel lines: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 13. node names: inline editing, validation, undo ---
const NAMES_CMD = '-N 3 --fpgalink=n00:acl0:ch0-n01:acl0:ch0 --fpgalink=n01:acl1:ch2-n01:acl1:ch2 --fpgalink=n02:acl0:ch1-n00:acl1:ch3';
let sharedUrl = '';
let sharedState = null;
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent(NAMES_CMD) + '&node-type=intel');
    // client center of the header (labelBg) of a node or FPGA cell
    const header = (sel) => page.evaluate((sel) => {
        const node = window.app.view.figures.data.find((f) => f.getIndex?.() === sel.node);
        const cell = sel.fpga === undefined ? node.cell : node.fpgas[sel.fpga].cell;
        const p = cell.position(), bg = cell.attr('labelBg');
        return window.app.view.graph.localToClient(p.x + bg.x + bg.width / 2, p.y + bg.y + bg.height / 2);
    }, sel);
    const editName = async (sel, text) => {
        const pt = await header(sel);
        await page.mouse.dblclick(pt.x, pt.y);
        await page.waitForSelector('input.label-editor');
        await page.fill('input.label-editor', text);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(50);
        return page.evaluate(() => {
            const input = document.querySelector('input.label-editor');
            return input ? input.className : null;
        });
    };
    const names = () => page.evaluate(() => window.app.view.figures.data
        .filter((f) => f.NAME === 'NodeShape').sort((a, b) => a.getIndex() - b.getIndex())
        .map((n) => ({ name: n.getName(), host: n.getHostname(), label: n.cell.attr('label/text'), bdfs: n.fpgas.map((f) => f.getBdf()), fpgaLabels: n.fpgas.map((f) => f.cell.attr('label/text')) })));

    check('names: default labels', JSON.stringify((await names())[0].fpgaLabels) === '["FPGA 0","FPGA 1"]' && (await names())[0].label === 'Node 00');
    check('names: hostname via double click', await editName({ node: 0 }, 'fpga-0001') === null && (await names())[0].label === 'fpga-0001');
    check('names: BDF is free text', await editName({ node: 0, fpga: 1 }, ':91') === null && (await names())[0].fpgaLabels[1] === ':91');
    await page.click('text=Undo');
    check('names: BDF via double click', await editName({ node: 0, fpga: 0 }, '0000:3b:00.0') === null && (await names())[0].fpgaLabels[0] === '0000:3b:00.0');
    check('names: duplicate hostname rejected', (await editName({ node: 1 }, 'fpga-0001')).includes('invalid'));
    await page.keyboard.press('Escape');
    check('names: duplicate BDF in a node rejected', (await editName({ node: 0, fpga: 1 }, '0000:3b:00.0')).includes('invalid'));
    await page.keyboard.press('Escape');
    await editName({ node: 1 }, 'fpga-0002');
    await editName({ node: 1, fpga: 1 }, '3b:00.1');

    await page.click('text=Undo');
    await page.waitForTimeout(50);
    check('names: undo reverts a BDF edit', (await names())[1].fpgaLabels[1] === 'FPGA 1' && (await names())[1].bdfs[1] === '');
    await page.click('text=Redo');
    await page.waitForTimeout(50);
    check('names: redo restores it', (await names())[1].bdfs[1] === '3b:00.1');
    check('names: physical name is hostname:BDF', await page.evaluate(() =>
        window.app.view.figures.data.find((f) => f.getIndex?.() === 0).fpgas[0].getPhysicalName()) === 'fpga-0001:0000:3b:00.0');

    // layout details that the share link must keep
    await page.evaluate(() => {
        const app = window.app;
        app.view.getLines().data[0].setColor('f3546a');
        const node2 = app.view.figures.data.find((f) => f.getIndex?.() === 2);
        node2.setPosition(900, 420);
        node2.setOrientation('north');
    });
    await page.evaluate(() => {
        const s = document.getElementById('connection_router');
        s.value = 'manhattan';
        s.dispatchEvent(new Event('change'));
    });
    const lbl = await page.evaluate(() => {
        const wrap = document.getElementById('canvas-wrap');
        const dt = new DataTransfer();
        document.querySelector('#label').dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        const rect = wrap.getBoundingClientRect();
        wrap.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: rect.left + 700, clientY: rect.top + 60 }));
        const label = window.app.view.figures.data.find((f) => f.NAME === 'Label');
        label.setText('rack 4');
        label.setBackgroundColor('red');
        return !!label;
    });
    check('names: label added', lbl);
    await page.waitForTimeout(300);

    const exportVal = await page.evaluate(() => document.getElementById('srunExportInput').value);
    check('names: --fpgalink export stays logical', exportVal.includes('n00:acl0:ch0-n01:acl0:ch0') && !exportVal.includes('fpga-0001'), exportVal);
    sharedUrl = await page.evaluate(() => document.getElementById('urlExportInput').value);
    check('names: share URL is readable', /nodes=2x4,\d+,\d+,east,fpga-0001,0000:3b:00.0;/.test(sharedUrl) && sharedUrl.includes('labels=') && sharedUrl.includes('rack%204'), sharedUrl);
    const embedVal = await page.evaluate(() => document.getElementById('embedExportInput').value);
    check('names: embed snippet', embedVal.startsWith('<iframe src="') && embedVal.includes('&amp;embed=1'), embedVal.slice(0, 80));
    sharedState = sharedUrl.split('?')[1];

    // keyboard delete renumbers, hostnames stay with their node
    const pt = await header({ node: 0 });
    await page.mouse.click(pt.x, pt.y);
    await page.keyboard.press('Delete');
    await page.waitForTimeout(100);
    let n = await names();
    check('delete key renumbers nodes', JSON.stringify(n.map((x) => x.name)) === '["n00","n01"]' && n[0].host === 'fpga-0002', JSON.stringify(n.map((x) => [x.name, x.host])));
    const added = await page.evaluate(() => {
        const wrap = document.getElementById('canvas-wrap');
        const dt = new DataTransfer();
        document.querySelector('#intel-node').dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        const rect = wrap.getBoundingClientRect();
        wrap.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: rect.left + 1200, clientY: rect.top + 100 }));
        return window.app.view.figures.data.filter((f) => f.NAME === 'NodeShape').map((f) => f.getName()).sort();
    });
    check('new node after delete gets a unique name', JSON.stringify(added) === '["n00","n01","n02"]', JSON.stringify(added));
    await page.click('text=Undo');
    await page.click('text=Undo');
    await page.waitForTimeout(100);
    n = await names();
    check('undo restores deleted node and numbering', JSON.stringify(n.map((x) => [x.name, x.host])) === '[["n00","fpga-0001"],["n01","fpga-0002"],["n02",""]]', JSON.stringify(n.map((x) => [x.name, x.host])));
    check('names: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 14. share link restores the full layout ---
{
    const url = sharedUrl.replace(/^https?:\/\/[^/]+/, 'http://localhost:' + PORT);
    const { page, errors } = await newPage(url);
    await page.waitForTimeout(300);
    const state = (await page.evaluate(() => document.getElementById('urlExportInput').value)).split('?')[1];
    check('config: state round-trips exactly', state === sharedState, state);
    check('config: names, links, routing, label kept', await page.evaluate(() => {
        const nodes = window.app.view.figures.data.filter((f) => f.NAME === 'NodeShape').sort((a, b) => a.getIndex() - b.getIndex());
        const label = window.app.view.figures.data.find((f) => f.NAME === 'Label');
        return nodes[0].getHostname() === 'fpga-0001' && nodes[0].fpgas[0].getBdf() === '0000:3b:00.0'
            && nodes[1].fpgas[1].getBdf() === '3b:00.1' && nodes[2].getOrientation() === 'north'
            && window.app.view.getLines().data.length === 3 && label.getText() === 'rack 4'
            && document.getElementById('connection_router').value === 'manhattan';
    }));
    check('config: loopback restored', await page.evaluate(() => document.getElementById('srunExportInput').value.includes('n01:acl1:ch2-n01:acl1:ch2')));
    check('config: load is not undoable', await page.evaluate(() => !window.app.view.getCommandStack().canUndo()));
    check('config: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 14b. hand-written share link: default layout, encoded separators ---
{
    const q = 'nodes=intel,,,,host1,:91,:92;xilinx&labels=10,500,' + encodeURIComponent('a,b;c&d')
        + '&links=n00:acl0:ch0-n01:acl2:ch1,blue;n00:acl1:ch3-n00:acl1:ch3,,direct';
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?' + q);
    const r = await page.evaluate(() => {
        const v = window.app.view;
        const nodes = v.figures.data.filter((f) => f.NAME === 'NodeShape').sort((a, b) => a.getIndex() - b.getIndex());
        const lines = v.getLines().data;
        return {
            types: nodes.map((n) => n.getType()), host: nodes[0].getHostname(), bdfs: nodes[0].fpgas.map((f) => f.getBdf()),
            label: v.figures.data.find((f) => f.NAME === 'Label').getText(),
            edges: lines.length, routers: lines.map((l) => l.cell.getRouter().name).sort(),
            colors: lines.map((l) => l.cell.attr('line/stroke').toLowerCase()).sort(),
        };
    });
    check('hand-written link builds the topology', JSON.stringify(r) === JSON.stringify({
        types: ['2x4', '3x2'], host: 'host1', bdfs: [':91', ':92'], label: 'a,b;c&d',
        edges: 2, routers: ['draw2d', 'normal'], colors: ['#00a8f0', '#b9dd69'],
    }), JSON.stringify(r));
    check('hand-written link: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 15. read-only embed view ---
{
    const url = sharedUrl.replace(/^https?:\/\/[^/]+/, 'http://localhost:' + PORT) + '&embed=1';
    const { page, errors } = await newPage(url);
    check('embed: sidebar and toolbar hidden', !(await page.locator('#navigation').isVisible()) && !(await page.locator('#toolbar').isVisible()));
    const href = await page.getAttribute('a.open-editor', 'href');
    check('embed: link to the editor without embed', href.includes('nodes=2x4,') && href.includes(';') && !href.includes('embed'), href.slice(0, 80));
    const fitted = await page.evaluate(() => {
        const g = window.app.view.graph;
        const b = g.getContentBBox();
        const tl = g.localToClient(b.x, b.y), br = g.localToClient(b.x + b.width, b.y + b.height);
        const wrap = document.getElementById('canvas-wrap').getBoundingClientRect();
        return wrap.width === window.innerWidth && tl.x >= 0 && tl.y >= 0 && br.x <= window.innerWidth && br.y <= window.innerHeight;
    });
    check('embed: topology fits the frame', fitted);
    const pt = await page.evaluate(() => {
        const n = window.app.view.figures.data.find((f) => f.NAME === 'NodeShape');
        const p = n.cell.position();
        return window.app.view.graph.localToClient(p.x + 20, p.y + 10);
    });
    await page.mouse.click(pt.x, pt.y);
    await page.mouse.dblclick(pt.x, pt.y);
    check('embed: no selection or editing', await page.evaluate(() => window.app.view.selected.length === 0 && !document.querySelector('input.label-editor')));
    check('embed: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 16. legacy import: index gaps and real hostnames ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('--fpgalink=n00:acl0:ch0-n03:acl0:ch0') + '&node-type=intel');
    const r = await page.evaluate(() => ({ nodes: window.app.view.figures.data.length, edges: window.app.view.getLines().data.length }));
    check('import with index gap keeps node numbering', r.nodes === 4 && r.edges === 1, JSON.stringify(r));
    check('index gap: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}
{
    const cmd = 'FPGALINK0=n2fpga03:acl1:ch0-n2fpga07:acl1:ch1 FPGALINK1=n2fpga07:acl0:ch0-n2fpga07:acl0:ch1';
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent(cmd) + '&node-type=intel');
    const hosts = await page.evaluate(() => window.app.view.figures.data.map((n) => n.getName() + '=' + n.getHostname()));
    check('import of real hostnames sets node hostnames', JSON.stringify(hosts) === '["n00=n2fpga03","n01=n2fpga07"]', JSON.stringify(hosts));
    const exported = await page.evaluate(() => document.getElementById('srunExportInput').value.trim());
    check('FPGALINK<n>= form imports its links', exported === '--fpgalink=n00:acl1:ch0-n01:acl1:ch1 --fpgalink=n01:acl0:ch0-n01:acl0:ch1', exported);
    check('hostname import: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 17. node templates: cards x ports ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html');
    const types = await page.evaluate(() => {
        const wrap = document.getElementById('canvas-wrap');
        const rect = wrap.getBoundingClientRect();
        [...document.querySelectorAll('.palette_node_element')].filter((el) => el.dataset.type.startsWith('node-') && el.id !== 'ethernet-switch')
            .forEach((el, i) => {
                const dt = new DataTransfer();
                el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
                wrap.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: rect.left + 50 + i * 250, clientY: rect.top + 50 }));
            });
        return window.app.view.figures.data.map((n) => [n.getType(), n.getChannelPorts().length / 2]);
    });
    check('templates: palette creates 2x4, 3x2, 1x4, 1x3', JSON.stringify(types) === '[["2x4",8],["3x2",6],["1x4",4],["1x3",3]]', JSON.stringify(types));

    // any node can connect to a switch (Stratix 10 included)
    const switchOk = await page.evaluate(() => {
        const v = window.app.view;
        const dt = new DataTransfer();
        const wrap = document.getElementById('canvas-wrap');
        const rect = wrap.getBoundingClientRect();
        document.querySelector('#ethernet-switch').dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        wrap.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: rect.left + 400, clientY: rect.top + 500 }));
        const sw = v.figures.data.find((f) => f.NAME === 'SwitchShape');
        const stratix = v.figures.data[0];
        const ch = stratix.fpgas[0].channels[1];
        return window.app.hooks.validateConnection(ch.hybridPorts.data[0], sw.hybridPorts.data[0]);
    });
    check('templates: Stratix 10 node may connect to a switch', switchOk === true);

    // node menu on the Agilex node: no Pair, channel i to i+1 leaves port 2 free
    const header = await page.evaluate(() => {
        const node = window.app.view.figures.data[3];
        const p = node.cell.position();
        return window.app.view.graph.localToClient(p.x + 20, p.y + 10);
    });
    await page.mouse.click(header.x, header.y);
    await page.click('.overlayMenu .options');
    check('templates: Pair hidden for 1-card nodes', !(await page.locator('.custom-menu.single li[data-action="pair"]').isVisible()));
    await page.click('.custom-menu.single li[data-action="channel"]');
    await page.waitForTimeout(250);
    const chLinks = await page.evaluate(() => document.getElementById('srunExportInput').value.trim());
    check('templates: channel i to i+1 on 3 ports', chLinks === '--fpgalink=n03:acl0:ch0-n03:acl0:ch1', chLinks);
    check('templates: no errors', errors.length === 0, errors.join(' | '));

    // share link round-trip of all templates
    await page.waitForTimeout(300);
    const url = await page.evaluate(() => document.getElementById('urlExportInput').value);
    check('templates: share link lists node types', url.includes('nodes=2x4,') && url.includes(';3x2,') && url.includes(';1x4,') && url.includes(';1x3,'), url);
    await page.close();
}

// --- 18. import picks the node template ---
{
    // only 2x4 holds acl1 + ch3
    let { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('--fpgalink=n00:acl1:ch3-n01:acl1:ch3'));
    check('import: unique template chosen automatically', await page.evaluate(() => window.app.view.figures.data.map((n) => n.getType()).join()) === '2x4,2x4');
    await page.close();

    // old links without node-type keep choosing between Stratix 10 and U280 only
    ({ page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('--fpgalink=n00:acl0:ch2-n01:acl0:ch2')));
    check('import: legacy link with ch2 stays Stratix 10', await page.evaluate(() => window.app.view.figures.data.map((n) => n.getType()).join()) === '2x4,2x4');
    await page.close();

    // the IMPORT button considers all templates: acl0 + ch2 fits 2x4, 1x4 and 1x3
    ({ page, errors } = await newPage('http://localhost:' + PORT + '/index.html'));
    page.once('dialog', (d) => d.accept('--fpgalink=n00:acl0:ch2-n01:acl0:ch2'));
    await page.click('text=IMPORT');
    check('import: ambiguous command opens the picker', await page.locator('#prompt-node-type[open] .choices button').count() === 4);
    await page.click('#prompt-node-type button:has-text("Agilex")');
    await page.waitForTimeout(100);
    const r = await page.evaluate(() => ({ types: window.app.view.figures.data.map((n) => n.getType()).join(), edges: window.app.view.getLines().data.length }));
    check('import: picked template used', r.types === '1x3,1x3' && r.edges === 1, JSON.stringify(r));
    check('import picker: no errors', errors.length === 0, errors.join(' | '));
    await page.close();

    ({ page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 2 --fpgalink=n00:acl0:ch0-n01:acl0:ch3') + '&node-type=1x4'));
    check('import: node-type=1x4', await page.evaluate(() => window.app.view.figures.data.map((n) => n.getType()).join()) === '1x4,1x4');
    check('import node-type: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 19. box selection, group move, group rotate ---
{
    const { page, errors } = await newPage('http://localhost:' + PORT + '/index.html?import=' + encodeURIComponent('-N 3 --fpgalink=n00:acl0:ch0-n01:acl0:ch0') + '&node-type=intel');
    const toClient = (x, y) => page.evaluate(([x, y]) => window.app.view.graph.localToClient(x, y), [x, y]);
    const state = () => page.evaluate(() => window.app.view.figures.data.map((n) => ({
        name: n.getName(), pos: n.cell.position(), fpga: n.fpgas[1].cell.position(),
        orient: n.getOrientation(), drawn: n.cell.getSize().width > n.cell.getSize().height ? 'h' : 'v',
    })));
    const rubberband = async (from, to, mods = []) => {
        const a = await toClient(...from), b = await toClient(...to);
        for (const m of mods) await page.keyboard.down(m);
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        await page.mouse.move(b.x, b.y, { steps: 6 });
        await page.mouse.up();
        for (const m of mods) await page.keyboard.up(m);
    };
    const selected = () => page.evaluate(() => window.app.view.selected.map((w) => w.getName()).sort().join());

    const before = await state();
    await rubberband([5, 5], [750, 60]);
    check('box selects the nodes it touches', await selected() === 'n00,n01', await selected());

    // drag n00 by its header: n01 follows, n02 stays
    const h = await toClient(before[0].pos.x + 50, before[0].pos.y + 10);
    await page.mouse.move(h.x, h.y);
    await page.mouse.down();
    await page.mouse.move(h.x + 100, h.y + 50, { steps: 8 });
    await page.mouse.up();
    let after = await state();
    const d = (i, k = 'pos') => ({ dx: after[i][k].x - before[i][k].x, dy: after[i][k].y - before[i][k].y });
    check('group move: selected nodes and their FPGAs move together',
        d(0).dx === 100 && d(0).dy === 50 && d(1).dx === 100 && d(1).dy === 50 && d(1, 'fpga').dx === 100 && d(1, 'fpga').dy === 50,
        JSON.stringify([d(0), d(1), d(1, 'fpga')]));
    check('group move: unselected node stays', d(2).dx === 0 && d(2).dy === 0);
    check('group move keeps the selection', await selected() === 'n00,n01');
    await page.click('text=Undo');
    after = await state();
    check('group move is one undo step', d(0).dx === 0 && d(1).dx === 0 && d(1, 'fpga').dx === 0, JSON.stringify([d(0), d(1)]));

    // rotate both in place, undo restores orientation state
    await rubberband([5, 5], [750, 60]);
    await page.click('.overlayMenu .overlayMenuRotateLeft');
    after = await state();
    check('group rotate turns all selected nodes', after[0].orient === 'south' && after[1].orient === 'north' && after[2].orient === 'east' && after[0].drawn === 'h' && after[1].drawn === 'h',
        JSON.stringify(after.map((n) => n.orient + n.drawn)));
    const boxes = await page.evaluate(() => window.app.view.figures.data.slice(0, 2).map((n) => n.cell.getBBox()));
    const overlap = boxes[0].x < boxes[1].x + boxes[1].width && boxes[1].x < boxes[0].x + boxes[0].width
        && boxes[0].y < boxes[1].y + boxes[1].height && boxes[1].y < boxes[0].y + boxes[0].height;
    // n00 was left of n01; turning counterclockwise puts it below
    const corner = { x: Math.min(boxes[0].x, boxes[1].x), y: Math.min(boxes[0].y, boxes[1].y) };
    check('group rotate keeps the arrangement without overlap', !overlap && boxes[0].y > boxes[1].y, JSON.stringify(boxes));
    check('group rotate keeps the top-left corner', corner.x === before[0].pos.x && corner.y === before[0].pos.y, JSON.stringify(corner));
    await page.click('text=Undo');
    after = await state();
    check('undo of group rotate restores orientation and position', after[0].orient === 'east' && after[1].orient === 'west' && after[0].drawn === 'v' && after[1].drawn === 'v'
        && d(0).dx === 0 && d(0).dy === 0 && d(1).dx === 0 && d(1).dy === 0,
        JSON.stringify(after.map((n) => n.orient + n.drawn)));

    // shift adds to the selection, overlay delete removes all selected
    await rubberband([5, 5], [750, 60]);
    await rubberband([5, before[2].pos.y + 20], [60, before[2].pos.y + 40], ['Shift']);
    check('shift+box adds to the selection', await selected() === 'n00,n01,n02', await selected());
    await page.click('.overlayMenu .overlayMenuDeleteItem');
    check('overlay delete removes the whole selection', await page.evaluate(() => window.app.view.figures.data.length) === 0);
    check('box selection: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 20. every edit is one undo step and undo/redo restore the full state ---
{
    const base = `http://localhost:${PORT}/index.html?nodes=2x4,20,20,east;2x4,620,20,west;3x2,20,420,east&switches=900,400,west&labels=400,600,hello&links=n00:acl0:ch0-n01:acl0:ch0`;
    // share link, routing select and the drawn state of every port and channel box
    const snap = (page) => page.waitForTimeout(250).then(() => page.evaluate(() => {
        const v = window.app.view;
        const figs = [...v.figures.data].sort((a, b) => (a.cell.id < b.cell.id ? -1 : 1));
        const ports = figs.flatMap((f) => f.allPorts()).map((pw) => {
            const drawn = pw.owner.cell.getPortProp(pw.id, 'attrs/portBody/display') !== 'none';
            return pw.visible === drawn ? (drawn ? 'V' : 'h') : '!';
        }).join('');
        const boxes = figs.filter((f) => f.NAME === 'NodeShape')
            .flatMap((n) => n.fpgas.flatMap((f) => f.channels.map((c) => (c.cell.isVisible() ? 1 : 0)))).join('');
        return {
            url: document.getElementById('urlExportInput').value.split('?')[1],
            sel: document.getElementById('connection_router').value,
            ports, boxes, steps: v.getCommandStack().undostack.length,
        };
    }));
    const node = (i) => `window.app.view.figures.data.find((f) => f.NAME === 'NodeShape' && f.getIndex() === ${i})`;
    const portClient = (page, expr) => page.evaluate((expr) => {
        const pw = eval(expr);
        const c = pw.owner.cell, a = c.getPortProp(pw.id, 'args'), p = c.position();
        return window.app.view.graph.localToClient(p.x + a.x, p.y + a.y);
    }, expr);
    const dragLine = async (page, a, z) => {
        const A = await portClient(page, a), Z = await portClient(page, z);
        await page.mouse.move(A.x, A.y);
        await page.mouse.down();
        await page.mouse.move(Z.x, Z.y, { steps: 10 });
        await page.mouse.up();
    };
    const ops = {
        'add node': (page) => page.evaluate(() => {
            const wrap = document.getElementById('canvas-wrap'), r = wrap.getBoundingClientRect(), dt = new DataTransfer();
            document.querySelector('#v80-node').dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
            wrap.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 1100, clientY: r.top + 100 }));
        }),
        'delete connected node': async (page) => { await page.evaluate(`${node(0)}.select()`); await page.keyboard.press('Delete'); },
        'draw connection': (page) => dragLine(page, `${node(0)}.fpgas[0].channels[3].port`, `${node(1)}.fpgas[0].channels[3].port`),
        'draw link to switch': (page) => dragLine(page, `${node(2)}.fpgas[0].channels[1].port`,
            `window.app.view.figures.data.find((f) => f.NAME === 'SwitchShape').hybridPorts.data[0]`),
        'delete connection': async (page) => { await page.evaluate(() => window.app.view.getLines().data[0].select()); await page.keyboard.press('Delete'); },
        'node option loopback': async (page) => {
            await page.evaluate(`${node(2)}.select()`);
            await page.click('.overlayMenu .options');
            await page.click('.custom-menu.single li[data-action="loopback"]');
        },
        'label color': async (page) => {
            await page.evaluate(() => window.app.view.figures.data.find((f) => f.NAME === 'Label').select());
            await page.click('.overlayMenu .options');
            await page.click('.custom-menu.label li[data-action="bg-red"]');
        },
        'routing select': (page) => page.evaluate(() => {
            const sel = document.getElementById('connection_router');
            sel.value = 'manhattan';
            sel.dispatchEvent(new Event('change'));
        }),
        'import': (page) => page.evaluate(() => window.app.toolbar.srunApply('-N 2 --fpgalink=pair', { cards: 2, ports: 4 })),
    };
    for (const [name, op] of Object.entries(ops)) {
        const { page, errors } = await newPage(base);
        page.on('dialog', (d) => d.accept());
        const s0 = await snap(page);
        await op(page);
        const s1 = await snap(page);
        await page.mouse.click(5, 5); // focus the page, not the select
        await page.keyboard.press('ControlOrMeta+z');
        const s2 = await snap(page);
        await page.keyboard.press('ControlOrMeta+Shift+z');
        const s3 = await snap(page);
        const same = (a, b) => ['url', 'sel', 'ports', 'boxes'].filter((k) => a[k] !== b[k]);
        check(`undo: ${name} is one step`, s1.steps - s0.steps === 1 && s1.url !== s0.url, `steps=${s1.steps - s0.steps}`);
        check(`undo: ${name} restores the state`, same(s0, s2).length === 0, same(s0, s2).join());
        check(`redo: ${name} restores the state`, same(s1, s3).length === 0 && !s3.ports.includes('!'), same(s1, s3).join());
        check(`undo: ${name} no errors`, errors.length === 0, errors.join(' | '));
        await page.close();
    }

    // Ctrl+Y redoes; shortcuts are ignored while typing
    const { page, errors } = await newPage(base);
    await page.evaluate(() => window.app.view.getLines().data[0].select());
    await page.keyboard.press('Delete');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+y');
    const edges = () => page.evaluate(() => window.app.view.getLines().data.length);
    check('Ctrl+Y redoes', await edges() === 0, `edges=${await edges()}`);
    const header = await page.evaluate(`(() => { const p = ${node(1)}.cell.position(); return window.app.view.graph.localToClient(p.x + 50, p.y + 10); })()`);
    await page.mouse.dblclick(header.x, header.y);
    const focused = await page.evaluate(() => document.activeElement?.className);
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('Escape');
    check('Ctrl/Cmd+Z in a text field does not undo the canvas', focused === 'label-editor' && await edges() === 0, `focus=${focused}`);

    // removing a loopback brings the channel box back
    await page.evaluate(`${node(2)}.select()`);
    await page.click('.overlayMenu .options');
    await page.click('.custom-menu.single li[data-action="loopback"]');
    const shown = () => page.evaluate(`${node(2)}.fpgas[0].channels[1].cell.isVisible()`);
    await page.evaluate(`window.app.view.getLines().data.filter((l) => l.sourcePort.owner.parentFPGA === ${node(2)}.fpgas[0]).forEach((l) => l.remove())`);
    check('deleting a loopback shows the channel again', await shown() === true);
    check('shortcuts: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- 21. hover highlight, custom colors ---
{
    const url = `http://localhost:${PORT}/index.html?nodes=1x4,20,20,east;1x4,400,20,west&labels=200,400,hello&links=n00:acl0:ch0-n01:acl0:ch0;n00:acl0:ch1-n01:acl0:ch1`;
    for (const embed of [false, true]) {
        const { page, errors } = await newPage(url + (embed ? '&embed=1' : ''));
        const tag = embed ? 'embed: ' : '';
        const hovered = () => page.evaluate(() => window.app.view.getLines().data
            .map((l, i) => (window.app.view.graph.findView(l.cell).container.classList.contains('hovered') ? i : null))
            .filter((i) => i !== null).join());
        const width = (i) => page.evaluate((i) => getComputedStyle(window.app.view.graph.findView(window.app.view.getLines().data[i].cell)
            .container.querySelector('path:last-of-type')).strokeWidth, i);
        const toClient = (x, y) => page.evaluate(([x, y]) => window.app.view.graph.localToClient(x, y), [x, y]);
        const channelPoint = (n, ch) => page.evaluate(([n, ch]) => {
            const b = window.app.view.figures.data[n].fpgas[0].channels[ch * 2 + 1].cell.getBBox();
            return window.app.view.graph.localToClient(b.x + 20, b.y + b.height / 2);
        }, [n, ch]);

        let pt = await channelPoint(0, 1);
        await page.mouse.move(pt.x, pt.y);
        check(`${tag}hovering a channel highlights its link`, await hovered() === '1', await hovered());
        check(`${tag}hover uses the selection width`, await width(1) === '5px', await width(1));
        pt = await toClient(60, 30);
        await page.mouse.move(pt.x, pt.y);
        check(`${tag}hovering a node highlights all its links`, await hovered() === '0,1', await hovered());
        const mid = await page.evaluate(() => { const v = window.app.view.graph.findView(window.app.view.getLines().data[0].cell); const p = v.getPointAtRatio(0.5); return window.app.view.graph.localToClient(p.x, p.y); });
        const order = () => page.evaluate(() => [...window.app.view.graph.view.stage.children].map((c) => c.getAttribute('data-cell-id')).join());
        await page.mouse.move(5, 900);
        const order0 = await order();
        pt = await channelPoint(0, 0);
        await page.mouse.move(pt.x, pt.y);
        const onTop = await page.evaluate(() => window.app.view.graph.view.stage.lastElementChild.getAttribute('data-cell-id') === window.app.view.getLines().data[0].cell.id);
        check(`${tag}hovered link is drawn on top`, onTop);
        await page.mouse.move(mid.x, mid.y);
        check(`${tag}hovering a link highlights it`, await hovered() === '0', await hovered());
        await page.mouse.move(5, 900);
        check(`${tag}leaving clears the highlight`, await hovered() === '', await hovered());
        check(`${tag}leaving restores the drawing order`, await order() === order0);
        check(`${tag}hover: no errors`, errors.length === 0, errors.join(' | '));
        if (embed) { await page.close(); continue; }

        // left and right click open the same link menu on the clicked link
        const menuOpen = () => page.locator('.custom-menu.edge').isVisible();
        const selectedLinks = () => page.evaluate(() => window.app.view.selected.filter((w) => w.isConnection).length);
        await page.mouse.click(mid.x, mid.y);
        check('left click on a link opens the link menu', await menuOpen() && await selectedLinks() === 1);
        check('link menu shows Color, Router and Delete', (await page.locator('.custom-menu.edge > ul > li:visible').allInnerTexts()).map((t) => t.trim().split('\n')[0]).join() === 'Color,Router,Delete');
        check('submenus start closed', !(await page.locator('.custom-menu.edge li[data-action="blue"]').isVisible()));
        await page.click('.custom-menu.edge li[data-submenu="color"]');
        const sub = await page.evaluate(() => {
            const parent = document.querySelector('.custom-menu.edge li[data-submenu="color"]').getBoundingClientRect();
            const menu = document.querySelector('.custom-menu.edge li[data-submenu="color"] .submenu').getBoundingClientRect();
            return { right: menu.left >= parent.right - 2, top: Math.abs(menu.top - parent.top) < 3 };
        });
        check('Color opens its submenu to the right', sub.right && sub.top, JSON.stringify(sub));
        await page.click('.custom-menu.edge li[data-submenu="router"]');
        check('Router replaces the Color submenu', await page.locator('.custom-menu.edge li[data-action="manhattan"]').isVisible()
            && !(await page.locator('.custom-menu.edge li[data-action="blue"]').isVisible()));
        await page.click('.custom-menu.edge li[data-action="manhattan"]');
        check('Router submenu sets the link routing', await page.evaluate(() => window.app.view.getLines().data[0].cell.getConnector().name) === 'rounded');
        await page.click('text=Undo');
        await page.mouse.click(mid.x, mid.y);
        await page.click('.custom-menu.edge li[data-submenu="color"]');
        await page.click('.custom-menu.edge li[data-action="blue"]');
        check('left click menu sets the color', (await page.evaluate(() => window.app.view.getLines().data[0].cell.attr('line/stroke'))).toLowerCase() === '#00a8f0');
        await page.mouse.click(5, 900);
        await page.mouse.click(mid.x, mid.y, { button: 'right' });
        check('right click on a link selects it and opens the link menu', await menuOpen() && await selectedLinks() === 1);
        await page.click('.custom-menu.edge li[data-action="delete"]');
        check('right click menu deletes', await page.evaluate(() => window.app.view.getLines().data.length) === 1);
        await page.click('text=Undo');
        await page.mouse.click(5, 900);

        // custom link color: right-click, Custom color, choose in the native picker
        const choose = (hex) => page.evaluate((hex) => {
            const input = document.querySelector('input.color-picker');
            input.value = hex;
            input.dispatchEvent(new Event('change'));
        }, hex);
        await page.mouse.click(mid.x, mid.y, { button: 'right' });
        await page.click('.custom-menu.edge li[data-submenu="color"]');
        await page.click('.custom-menu.edge li[data-action="custom"]');
        await choose('#123abc');
        const linkUrl = async () => { await page.waitForTimeout(250); return page.evaluate(() => document.getElementById('urlExportInput').value); };
        check('custom link color is applied and shared', (await linkUrl()).includes('n00:acl0:ch0-n01:acl0:ch0,123abc'), await linkUrl());
        await page.click('text=Undo');
        check('custom link color undoes', !(await linkUrl()).includes('123abc'));

        await page.evaluate(() => window.app.view.figures.data.find((f) => f.NAME === 'Label').select());
        await page.click('.overlayMenu .options');
        await page.click('.custom-menu.label li[data-action="t-custom"]');
        await choose('#abcdef');
        check('custom label text color is shared', (await linkUrl()).includes('labels=200,400,hello,,abcdef'), await linkUrl());
        check('custom colors: no errors', errors.length === 0, errors.join(' | '));
        await page.close();
    }
}

await browser.close();
server.close();
console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
