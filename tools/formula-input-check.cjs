'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const WORKSPACE = fs.existsSync(path.resolve(ROOT, '../../项目')) ? path.resolve(ROOT, '../..') : path.resolve(ROOT, '..');
const F = require('../shared/formula-input'), bridge = require('../l-os-workbench/practice-bridge');
const playwright = require(process.env.LOS_NODE_MODULES ? path.join(process.env.LOS_NODE_MODULES, 'playwright') : 'playwright');
const out = path.join(WORKSPACE, 'workbench-checks/formula-input'); fs.mkdirSync(out, {recursive: true});
const tokens = {'--os-paper': '#FBFBFD', '--os-soft': '#F2F2F7', '--os-ink': '#1C1C1E', '--os-line': '#B4B4BB', '--os-accent': '#0062CC', '--os-muted': '#68686D', '--os-danger': '#B42318', '--sans': 'system-ui'};
const fixture = `<!doctype html><html><head><style>body{font:16px system-ui;margin:32px}input,textarea{display:block;margin:12px 0;width:220px}label{display:block}</style></head><body>
<label>Number 原生数字<input id="num" type="number"></label><label>Number() 判题的旧文字框<input id="old" data-field="force" inputmode="decimal"></label>
<label>公式字符串<input id="expr" data-math-input="expression"></label><label>文字中插入 LaTeX<textarea id="latex" data-math-input="latex">前面 后面</textarea></label>
<input id="search" type="search" placeholder="搜索"><input id="text" placeholder="普通文字"><input id="off" type="number" data-math-input="off"><input id="ro" type="number" readonly>
<div id="dynamic"></div><script>window.events=[];for(const id of ['num','old']){const e=document.getElementById(id);for(const type of ['input','change'])e.addEventListener(type,()=>{events.push([id,type,e.value]);if(type==='change')localStorage.setItem('fixture',JSON.stringify({[id]:Number(e.value)}));});}</script></body></html>`;
(async () => {
  const browser = await playwright.chromium.launch({channel: 'msedge', headless: true});
  const errors = [], checks = [];
  try {
    for (const height of [720, 752]) {
      const page = await browser.newPage({viewport: {width: 1415, height}});
      page.on('pageerror', e => errors.push(String(e)));
      await page.setContent('<script>window.messages=[];addEventListener("message",e=>messages.push(e.data));</script><iframe sandbox="allow-scripts allow-modals allow-forms" style="border:0;width:100%;height:660px"></iframe>');
      await page.addScriptTag({content: `window.LOSFormulaInput=(${F.createFormulaInput.toString()})(window);LOSFormulaInput.install({auto:true});`});
      await page.locator('iframe').evaluate((e, s) => {e.srcdoc = s;}, bridge.injectHtml(fixture, bridge.injection({tokens})));
      const frame = page.frames()[1], pad = frame.locator('.los-formula-pad'), fab = frame.locator('.los-fi-fab');
      const key = async (...keys) => {for (const k of keys) await frame.locator(`[data-math-key="${k}"]`).click();};
      for (const id of ['search', 'text', 'off', 'ro']) {await frame.locator('#'+id).focus(); assert.equal(await fab.isVisible(), false, id+' 不自动绑定');}
      await frame.locator('#num').focus(); assert.equal(await fab.isVisible(), true); await fab.click();
      await key('5', 'pi', '/', '6');
      assert.equal(await frame.locator('#num').inputValue(), '', '数值框不接收未完成的表达式');
      assert.equal(await frame.evaluate(() => events.length), 0);
      await page.screenshot({path: path.join(out, `numeric-${height}.png`)});
      await key('apply'); assert.ok(Math.abs(Number(await frame.locator('#num').inputValue()) - 5*Math.PI/6)<1e-12);
      assert.deepEqual(await frame.evaluate(() => events.map(e=>e[1])), ['input', 'change']);
      await fab.click(); assert.equal(await frame.locator('.los-fi-source').inputValue(), '5*pi/6', '重开保留输入式');
      await frame.locator('.los-fi-source').fill('1/0'); assert.equal(await frame.locator('[data-math-key="apply"]').isDisabled(), true);
      await frame.locator('.los-fi-source').press('Escape'); assert.equal(await pad.isVisible(), false);
      await page.waitForTimeout(80);
      assert.equal(await page.evaluate(()=>messages.filter(x=>x.type==='key').length), 0, '关闭键盘的 Esc 不退出练习铺满');
      await frame.locator('#num').press('Escape'); await page.waitForTimeout(80);
      assert.equal(await page.evaluate(()=>messages.filter(x=>x.type==='key').length), 1);
      await frame.locator('#old').focus(); await fab.click(); await key('sqrt','3','apply');
      assert.ok(Math.abs(Number(await frame.locator('#old').inputValue())-Math.sqrt(3))<1e-12);
      await frame.locator('#expr').focus(); await fab.click(); await key('7','pi','/','4');
      assert.equal(await frame.locator('#expr').inputValue(), '7*pi/4');
      await frame.locator('#expr').fill('');
      await key('o(x)'); assert.equal(await frame.locator('#expr').inputValue(), 'o(x)');
      await frame.locator('#expr').fill('3'); await frame.locator('#expr').evaluate(e=>e.select());
      await key('little-o','x^3'); assert.equal(await frame.locator('#expr').inputValue(), 'o(x^3)');
      await frame.locator('#expr').fill('');
      await key('x','-','1','/','6','*','x^3','+','little-o','x^3');
      assert.equal(await frame.locator('#expr').inputValue(), 'x-1/6*x^3+o(x^3)');
      assert.equal(await frame.locator('.los-fi-preview.los-fi-error').count(),0);
      await page.screenshot({path:path.join(out,`little-o-${height}.png`)});
      await frame.locator('#expr').press('Escape');
      await frame.locator('#latex').focus(); await frame.locator('#latex').evaluate(e=>e.setSelectionRange(3,3)); await fab.click();
      await frame.locator('.los-fi-source').fill('sqrt(x)/(1+x^2)'); await key('apply');
      assert.equal(await frame.locator('#latex').inputValue(), '前面 \\frac{\\sqrt{x}}{1+{x}^{2}}后面');
      await frame.evaluate(()=>{document.querySelector('#dynamic').innerHTML='<input id="new" type="number">';});
      await frame.locator('#new').focus(); await fab.click(); await key('2','e');
      await frame.locator('#new').evaluate(e=>e.remove()); await page.waitForTimeout(30); assert.equal(await pad.isVisible(), false);
      await frame.locator('#text').focus();
      assert.equal(await page.evaluate(()=>LOSFormulaInput.install().openLast()),true,'主界面命令能转交给沙箱里刚聚焦的框');
      await frame.locator('.los-fi-source').waitFor(); assert.equal(await pad.isVisible(),true);
      await frame.locator('.los-fi-source').fill('pi'); await key('apply'); assert.ok(Math.abs(Number(await frame.locator('#text').inputValue())-Math.PI)<1e-12);
      await frame.evaluate(()=>{LOSFormulaInput.install().openEditor({mode:'latex',value:'x^2',apply:v=>window.customFormula=v});});
      await key('apply'); assert.equal(await frame.evaluate(()=>customFormula), '{x}^{2}');
      await frame.evaluate(()=>LOSFormulaInput.install({auto:true})); assert.equal(await frame.locator('.los-formula-pad').count(),1);
      await frame.evaluate(()=>LOSFormulaInput.install().dispose()); assert.equal(await frame.locator('.los-formula-pad').count(),0);
      await frame.evaluate(()=>LOSFormulaInput.install({auto:true})); await frame.locator('#num').focus(); await frame.locator('.los-fi-fab').click(); assert.equal(await pad.isVisible(),true);
      checks.push({height, ok:true, kind:'旧数字框、表达式、LaTeX、动态字段、单例、清理、桥接Esc'});
      await page.close();
    }
    // 不改原 HTML：给现役电工、静力页注入同一桥接后，从动态生成的动手题输入框调用。
    for (const project of ['086552 电工学互动题组', '057274 静力学互动题组']) {
      const dir = path.join(WORKSPACE, '互动题组', project, '成品');
      const name = fs.readdirSync(dir).filter(n=>n.endsWith('.html')).sort()[0];
      const html = fs.readFileSync(path.join(dir,name),'utf8');
      const page = await browser.newPage({viewport:{width:1415,height:720}}); page.on('pageerror',e=>errors.push(String(e)));
      await page.setContent('<iframe sandbox="allow-scripts allow-modals allow-forms" style="border:0;width:100%;height:680px"></iframe>');
      await page.locator('iframe').evaluate((e,s)=>{e.srcdoc=s;},bridge.injectHtml(html,bridge.injection({tokens})));
      const frame=page.frames()[1], nav=frame.locator('.ec-tab,.st-tab'); await nav.first().waitFor();
      const tabs=await nav.count();
      let found=false;
      for(let i=0;i<tabs;i++) { if(await nav.nth(i).isDisabled())continue; await nav.nth(i).click(); await page.waitForTimeout(100); const fields=frame.locator('input[inputmode="decimal"]:visible:not(:disabled)'); if(await fields.count()) {await fields.first().focus();found=true;break;} }
      assert.ok(found,project+' 有真实动手题数字框');
      await frame.locator('.los-fi-fab').click();
      const k=async v=>frame.locator(`[data-math-key="${v}"]`).click(); await k('5');await k('pi');await k('/');await k('6');
      await page.screenshot({path:path.join(out,project.slice(0,6)+'-实际题组.png')});
      await k('apply'); const v=await frame.locator('input[inputmode="decimal"]:visible').first().inputValue(); assert.ok(Math.abs(Number(v)-5*Math.PI/6)<1e-12);
      checks.push({project,name,ok:true}); await page.close();
    }
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({ok:true,checks,errors,componentSHA256:require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(ROOT,'shared/formula-input.js'))).digest('hex')},null,2));
    console.log(JSON.stringify(checks));
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
