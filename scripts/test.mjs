// End-to-end tests of the built app: serves dist/ and drives it with Playwright.
// Usage: npm run build && npm test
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


const BASE = `http://localhost:${PORT}/index.html`;
const importUrl = (cmd, type = 'intel') => `${BASE}?import=${encodeURIComponent(cmd)}${type ? '&node-type=' + type : ''}`;
const lineCount = (page) => page.evaluate(() => window.app.view.getLines().data.length);
const srunExport = (page) => page.evaluate(() => document.getElementById('srunExportInput').value.trim());
const shareQuery = async (page) => {
    await page.waitForTimeout(250); // export update is debounced
    return page.evaluate(() => document.getElementById('urlExportInput').value.split('?')[1]);
};
const nodeTypes = (page) => page.evaluate(() => window.app.view.figures.data.map((n) => n.getType()).join());
const dropFromPalette = (page, selector, x, y) => page.evaluate(([selector, x, y]) => {
    const wrap = document.getElementById('canvas-wrap'), r = wrap.getBoundingClientRect(), dt = new DataTransfer();
    document.querySelector(selector).dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    wrap.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + x, clientY: r.top + y }));
}, [selector, x, y]);
const node = (i) => `window.app.view.figures.data.find((f) => f.NAME === 'NodeShape' && f.getIndex() === ${i})`;

// --- load and create nodes from the palette ---
{
    const { page, errors } = await newPage(BASE);
    for (const [i, id] of ['#intel-node', '#xilinx-node', '#v80-node', '#agilex-node'].entries()) {
        await dropFromPalette(page, id, 50 + i * 250, 50);
    }
    const types = await page.evaluate(() => window.app.view.figures.data.map((n) => [n.getType(), n.getChannelPorts().length / 2]));
    check('palette creates 2x4, 3x2, 1x4 and 1x3 nodes', JSON.stringify(types) === '[["2x4",8],["3x2",6],["1x4",4],["1x3",3]]', JSON.stringify(types));
    check('load: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- preset topologies: links and --fpgalink export ---
for (const [cmd, links, extra] of [
    ['-N 2 --fpgalink=pair', 8, '--fpgalink=n00:acl0:ch0-n00:acl1:ch0'],
    ['-N 3 --fpgalink=ringO', 12],
    ['-N 4 --fpgalink=torus2', 16],
    ['-N 2 --fpgalink=clique', 8],
]) {
    const { page, errors } = await newPage(importUrl(cmd));
    const exported = await srunExport(page);
    const count = (exported.match(/--fpgalink=/g) || []).length;
    check(`${cmd}: ${links} links, all exported`, await lineCount(page) === links && count === links && (!extra || exported.includes(extra)), `export=${count}`);
    check(`${cmd}: no errors`, errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- torus FPGA view ---
{
    const { page, errors } = await newPage(importUrl('-N 4 --fpgalink=torus2') + '&torus=1');
    const r = { squares: await page.locator('.x6-node.TorusSquare').count(), links: await lineCount(page) };
    check('torus view: 8 FPGA squares with 16 links', r.squares === 8 && r.links === 16, JSON.stringify(r));
    check('torus view: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- --fpgalink import/export round trip, switches, legacy forms ---
for (const [name, cmd, type, expected] of [
    ['custom links incl. loopback', '-N 2 --fpgalink=n00:acl0:ch0-n01:acl0:ch0 --fpgalink=n00:acl1:ch3-n00:acl1:ch2', 'intel',
        '--fpgalink=n00:acl0:ch0-n01:acl0:ch0 --fpgalink=n00:acl1:ch3-n00:acl1:ch2'],
    ['switch links', '--fpgalink=n00:acl0:ch0-eth00 --fpgalink=n00:acl1:ch1-eth00', 'xilinx',
        '--fpgalink=n00:acl0:ch0-eth00 --fpgalink=n00:acl1:ch1-eth00'],
    ['node index gaps', '--fpgalink=n00:acl0:ch0-n03:acl0:ch0', 'intel', '--fpgalink=n00:acl0:ch0-n03:acl0:ch0'],
    ['FPGALINK<n>= with hostnames', 'FPGALINK0=n2fpga03:acl1:ch0-n2fpga07:acl1:ch1 FPGALINK1=n2fpga07:acl0:ch0-n2fpga07:acl0:ch1', 'intel',
        '--fpgalink=n00:acl1:ch0-n01:acl1:ch1 --fpgalink=n01:acl0:ch0-n01:acl0:ch1'],
]) {
    const { page, errors } = await newPage(importUrl(cmd, type));
    const exported = await srunExport(page);
    const sorted = (s) => s.split(' ').sort().join(' ');
    check(`import ${name}: export matches`, sorted(exported) === sorted(expected), exported);
    if (name.startsWith('FPGALINK')) {
        const hosts = await page.evaluate(() => window.app.view.figures.data.map((n) => n.getHostname()).join());
        check('import keeps real hostnames', hosts === 'n2fpga03,n2fpga07', hosts);
    }
    check(`import ${name}: no errors`, errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- node type of imports ---
for (const [name, url, expected] of [
    ['unique template chosen automatically', importUrl('--fpgalink=n00:acl1:ch3-n01:acl1:ch3', null), '2x4,2x4'],
    ['old link without node-type stays Stratix 10', importUrl('--fpgalink=n00:acl0:ch2-n01:acl0:ch2', null), '2x4,2x4'],
    ['node-type=1x4', importUrl('-N 2 --fpgalink=n00:acl0:ch0-n01:acl0:ch3', '1x4'), '1x4,1x4'],
]) {
    const { page, errors } = await newPage(url);
    check(`node type: ${name}`, await nodeTypes(page) === expected && errors.length === 0, await nodeTypes(page));
    await page.close();
}

// --- connection rules ---
{
    const { page, errors } = await newPage(`${BASE}?nodes=2x4;1x3&switches=600,400;900,400`);
    const r = await page.evaluate(() => {
        const v = window.app.view, valid = window.app.hooks.validateConnection;
        const [stratix, agilex] = v.figures.data.filter((f) => f.NAME === 'NodeShape').sort((a, b) => a.getIndex() - b.getIndex());
        const [sw1, sw2] = v.figures.data.filter((f) => f.NAME === 'SwitchShape');
        const port = (n, f, ch) => n.fpgas[f].channels[ch * 2 + 1].port;
        return {
            nodeToNode: valid(port(stratix, 0, 0), port(agilex, 0, 0)),
            anyNodeToSwitch: valid(port(stratix, 1, 3), sw1.hybridPorts.data[0]) && valid(port(agilex, 0, 2), sw1.hybridPorts.data[1]),
            switchToSwitch: valid(sw1.hybridPorts.data[0], sw2.hybridPorts.data[0]),
        };
    });
    check('links: node to node and any node to a switch allowed', r.nodeToNode && r.anyNodeToSwitch, JSON.stringify(r));
    check('links: switch to switch rejected', r.switchToSwitch === false);
    check('links: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- naming: hostname and BDF editing ---
{
    const { page, errors } = await newPage(importUrl('-N 2 --fpgalink=n00:acl0:ch0-n01:acl0:ch0'));
    const editName = async (n, fpga, text) => {
        const pt = await page.evaluate(([n, fpga]) => {
            const nodeShape = window.app.view.figures.data.find((f) => f.getIndex?.() === n);
            const cell = fpga === null ? nodeShape.cell : nodeShape.fpgas[fpga].cell;
            const p = cell.position(), bg = cell.attr('labelBg');
            return window.app.view.graph.localToClient(p.x + bg.x + bg.width / 2, p.y + bg.y + bg.height / 2);
        }, [n, fpga]);
        await page.mouse.dblclick(pt.x, pt.y);
        await page.fill('input.label-editor', text);
        await page.keyboard.press('Enter');
        const rejected = await page.evaluate(() => !!document.querySelector('input.label-editor.invalid'));
        if (rejected) await page.keyboard.press('Escape');
        return rejected;
    };
    await editName(0, null, 'fpga-0001');
    await editName(0, 1, ':91');
    const physical = await page.evaluate(() => window.app.view.figures.data.find((f) => f.getIndex?.() === 0).fpgas[1].getPhysicalName());
    check('naming: hostname and free-text BDF give hostname:BDF', physical === 'fpga-0001::91', physical);
    check('naming: duplicate hostname rejected', await editName(1, null, 'fpga-0001'));
    check('naming: --fpgalink export stays logical', await srunExport(page) === '--fpgalink=n00:acl0:ch0-n01:acl0:ch0');
    check('naming: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- share link: full layout round trip, hand-written link, embed ---
let shared = '';
{
    const { page, errors } = await newPage(importUrl('-N 3 --fpgalink=n00:acl0:ch0-n01:acl0:ch0 --fpgalink=n01:acl1:ch2-n01:acl1:ch2'));
    await page.evaluate(() => {
        const nodes = window.app.view.figures.data;
        nodes[0].setHostname('fpga-0001');
        nodes[0].fpgas[0].setBdf('0000:3b:00.0');
        nodes[2].setPosition(900, 420);
        nodes[2].setOrientation('north');
        window.app.view.getLines().data[0].setColor('#123abc');
        const s = document.getElementById('connection_router');
        s.value = 'manhattan';
        s.dispatchEvent(new Event('change'));
    });
    await dropFromPalette(page, '#label', 700, 60);
    await page.evaluate(() => window.app.view.figures.data.find((f) => f.NAME === 'Label').setText('rack 4, row 2'));
    shared = await shareQuery(page);
    await page.close();

    const reopened = await newPage(`${BASE}?${shared}`);
    check('share link restores the layout exactly', await shareQuery(reopened.page) === shared, shared);
    check('share link: load is not undoable', await reopened.page.evaluate(() => !window.app.view.getCommandStack().canUndo()));
    check('share link: no errors', errors.length === 0 && reopened.errors.length === 0, [...errors, ...reopened.errors].join(' | '));
    await reopened.page.close();
}
{
    const q = 'nodes=intel,,,,host1,:91,:92;xilinx&labels=10,500,' + encodeURIComponent('a,b;c&d')
        + '&links=n00:acl0:ch0-n01:acl2:ch1,blue;n00:acl1:ch3-n00:acl1:ch3,,direct';
    const { page, errors } = await newPage(`${BASE}?${q}`);
    const r = await page.evaluate(() => {
        const v = window.app.view;
        const nodes = v.figures.data.filter((f) => f.NAME === 'NodeShape').sort((a, b) => a.getIndex() - b.getIndex());
        const lines = v.getLines().data;
        return {
            types: nodes.map((n) => n.getType()), host: nodes[0].getHostname(), bdfs: nodes[0].fpgas.map((f) => f.getBdf()),
            label: v.figures.data.find((f) => f.NAME === 'Label').getText(),
            routers: lines.map((l) => l.cell.getRouter().name).sort(),
            colors: lines.map((l) => l.cell.attr('line/stroke').toLowerCase()).sort(),
        };
    });
    check('hand-written share link builds the topology', JSON.stringify(r) === JSON.stringify({
        types: ['2x4', '3x2'], host: 'host1', bdfs: [':91', ':92'], label: 'a,b;c&d',
        routers: ['draw2d', 'normal'], colors: ['#00a8f0', '#b9dd69'],
    }), JSON.stringify(r));
    check('hand-written share link: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}
{
    const { page, errors } = await newPage(`${BASE}?${shared}&embed=1`);
    const pt = await page.evaluate(() => {
        const p = window.app.view.figures.data[0].cell.position();
        return window.app.view.graph.localToClient(p.x + 20, p.y + 10);
    });
    await page.mouse.click(pt.x, pt.y);
    await page.mouse.dblclick(pt.x, pt.y);
    check('embed: read-only', await page.evaluate(() => window.app.view.selected.length === 0 && !document.querySelector('input.label-editor')));
    const href = await page.getAttribute('a.open-editor', 'href');
    check('embed: links to the editable view', href.endsWith('?' + shared), href);
    check('embed: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- SVG export ---
{
    const { page, errors } = await newPage(importUrl('-N 2 --fpgalink=pair'));
    const svg = await page.evaluate(() => new Promise((resolve) => window.app.view.graph.toSVG(resolve)));
    check('SVG export', svg.startsWith('<svg') && svg.includes('</svg>') && svg.length > 2000, `len=${svg.length}`);
    check('SVG export: no errors', errors.length === 0, errors.join(' | '));
    await page.close();
}

// --- undo/redo: every edit is one step and restores the full state ---
{
    const base = `${BASE}?nodes=2x4,20,20,east;2x4,620,20,west;3x2,20,420,east&switches=900,400,west&links=n00:acl0:ch0-n01:acl0:ch0`;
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
    const portClient = (page, expr) => page.evaluate((expr) => {
        const pw = eval(expr);
        const c = pw.owner.cell, a = c.getPortProp(pw.id, 'args'), p = c.position();
        return window.app.view.graph.localToClient(p.x + a.x, p.y + a.y);
    }, expr);
    const ops = {
        'draw a link': async (page) => {
            const a = await portClient(page, `${node(0)}.fpgas[0].channels[3].port`);
            const z = await portClient(page, `${node(1)}.fpgas[0].channels[3].port`);
            await page.mouse.move(a.x, a.y);
            await page.mouse.down();
            await page.mouse.move(z.x, z.y, { steps: 10 });
            await page.mouse.up();
        },
        'delete a link': async (page) => {
            await page.evaluate(() => window.app.view.getLines().data[0].select());
            await page.keyboard.press('Delete');
        },
        'delete a linked node': async (page) => {
            await page.evaluate(`${node(0)}.select()`);
            await page.keyboard.press('Delete');
        },
        'node option loopback': async (page) => {
            await page.evaluate(`${node(2)}.select()`);
            await page.click('.overlayMenu .options');
            await page.click('.custom-menu.single li[data-action="loopback"]');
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
        await page.mouse.click(5, 5);
        await page.keyboard.press('ControlOrMeta+z');
        const s2 = await snap(page);
        await page.keyboard.press('ControlOrMeta+Shift+z');
        const s3 = await snap(page);
        const diff = (a, b) => ['url', 'sel', 'ports', 'boxes'].filter((k) => a[k] !== b[k]);
        check(`undo: ${name} is one step, undo and redo restore the state`,
            s1.steps - s0.steps === 1 && s1.url !== s0.url && !diff(s0, s2).length && !diff(s1, s3).length && !s3.ports.includes('!'),
            `steps=${s1.steps - s0.steps} undo=${diff(s0, s2)} redo=${diff(s1, s3)}`);
        check(`undo: ${name}: no errors`, errors.length === 0, errors.join(' | '));
        await page.close();
    }
}

await browser.close();
server.close();
console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
