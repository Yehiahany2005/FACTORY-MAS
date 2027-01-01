// node print.mjs <page.html> <out.pdf>
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const [page, out] = process.argv.slice(2);
const browser = await chromium.launch();
const tab = await browser.newPage();
await tab.goto(pathToFileURL(path.resolve(page)).href);
const style = 'font: 8px Helvetica, Arial, sans-serif; color: #5c6f6d; width: 100%; padding: 0 18mm; display: flex; justify-content: space-between;';
await tab.pdf({ path: out, format: 'A4', printBackground: true, outline: true, tagged: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: `<div style="${style}"><span>Factory MAS · The Optimization Search, explained</span><span class="pageNumber"></span></div>`, margin: { top: '16mm', bottom: '17mm', left: '18mm', right: '18mm' } });
await browser.close();
