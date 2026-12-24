const {chromium}=require('playwright');const fs=require('fs');
(async()=>{fs.mkdirSync('reports/screenshots',{recursive:true});const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>console.error('PAGE',e));try{
 await page.goto('http://127.0.0.1:3000');await page.click('#demo');await page.waitForFunction(()=>document.querySelector('#account').textContent.includes('MEMBER'));
 await page.click('#submitBtn');await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('Заявку підтверджено'),{},{timeout:30000});
 await page.screenshot({path:'reports/screenshots/01-submitted.png',fullPage:true});
 await page.click('[data-page=decision]');await page.waitForFunction(()=>document.querySelector('#decisionOutput').textContent.includes('Упевненість'),{},{timeout:45000});
 await page.screenshot({path:'reports/screenshots/02-model.png',fullPage:true});
 await page.selectOption('#demoRole','admin');await page.click('#demo');await page.waitForFunction(()=>document.querySelector('#account').textContent.includes('ADMIN'));
 await page.click('[data-action=approve]');await page.waitForFunction(()=>document.querySelector('#decisionOutput').textContent.includes('Схвалено'));
 await page.click('[data-action=execute]');await page.waitForFunction(()=>document.querySelector('#decisionOutput').textContent.includes('Виконано'));
 await page.screenshot({path:'reports/screenshots/03-executed.png',fullPage:true});
 await page.click('[data-page=audit]');await page.waitForFunction(()=>document.querySelector('#auditList').textContent.includes('Виконано'));
 await page.screenshot({path:'reports/screenshots/04-audit.png',fullPage:true});
 const hash=await page.inputValue('#expected');const raw=JSON.stringify({completeness:85,feasibility:80,risk:20,experience:12,budget:12000,category:'education'},null,2);
 await page.click('[data-page=integrity]');await page.setInputFiles('#file',{name:'original.json',mimeType:'application/json',buffer:Buffer.from(raw)});await page.click('#verify');await page.waitForFunction(()=>document.querySelector('#verifyResult').textContent.includes('ПІДТВЕРДЖЕНО'));
 await page.screenshot({path:'reports/screenshots/05-integrity.png',fullPage:true});await page.setInputFiles('#file',{name:'tampered.json',mimeType:'application/json',buffer:Buffer.from(raw+' ')});await page.click('#verify');await page.waitForFunction(()=>document.querySelector('#verifyResult').textContent.includes('НЕ ПРОЙШЛА'));await page.screenshot({path:'reports/screenshots/06-tampered.png',fullPage:true});
 await page.click('[data-page=metrics]');await page.waitForSelector('#graphs img');await page.screenshot({path:'reports/screenshots/07-analytics.png',fullPage:true});
 console.log('Browser E2E passed: submit, model, approval, execute, audit, original and tampered file, analytics. Evidence '+hash);
 }finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
